/**
 * On-device speech-to-text. Audio is decoded and transcribed inside this
 * browser (Whisper in a Web Worker); recordings and transcripts never leave it.
 */
export interface Segment {
  start: number;
  end: number | null;
  text: string;
}

export type TranscribeProgress = { stage: "loading"; pct: number } | { stage: "transcribing"; part?: number; parts?: number };

/** Long recordings are sent to the model in 10-minute windows so memory stays bounded. */
export const WINDOW_SECONDS = 600;
const RATE = 16000;

export function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${String(m).padStart(2, "0")}:${ss}`;
}

/** One "[mm:ss] words" line per spoken segment; empty when nothing was said. */
export function formatTranscript(segments: Segment[]): string {
  return segments
    .map((s) => ({ ...s, text: s.text.replace(/\s+/g, " ").trim() }))
    .filter((s) => s.text && !/^[[(](blank_audio|silence|music|inaudible)[\])]$/i.test(s.text))
    .map((s) => `[${clock(s.start)}] ${s.text}`)
    .join("\n");
}

/** Mix every channel to mono so no speaker is dropped. */
export function toMono(channels: Float32Array[]): Float32Array {
  const first = channels[0];
  if (!first) return new Float32Array(0);
  if (channels.length === 1) return first;
  const out = new Float32Array(first.length);
  for (const ch of channels) for (let i = 0; i < out.length; i++) out[i]! += (ch[i] ?? 0) / channels.length;
  return out;
}

/** Linear resample of one mono block to 16 kHz. */
export function resampleTo16k(input: Float32Array, rate: number): Float32Array {
  if (rate === RATE) return input;
  const ratio = rate / RATE;
  const out = new Float32Array(Math.floor(input.length / ratio));
  for (let i = 0; i < out.length; i++) {
    const x = i * ratio;
    const j = Math.floor(x);
    const f = x - j;
    out[i] = (input[j] ?? 0) * (1 - f) + (input[j + 1] ?? input[j] ?? 0) * f;
  }
  return out;
}

function concat(parts: Float32Array[]): Float32Array {
  const out = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

async function decodeWithAudioContext(bytes: Uint8Array): Promise<Float32Array> {
  const ctx = new AudioContext({ sampleRate: RATE });
  try {
    const buf = await ctx.decodeAudioData(bytes.slice().buffer as ArrayBuffer);
    return toMono(Array.from({ length: buf.numberOfChannels }, (_, i) => buf.getChannelData(i)));
  } finally {
    void ctx.close();
  }
}

/** Fallback for MP4/M4A/MOV audio that decodeAudioData rejects: demux with mp4box and decode with WebCodecs, block by block. */
export async function decodeMp4WithWebCodecs(bytes: Uint8Array): Promise<Float32Array> {
  if (typeof AudioDecoder === "undefined") throw new Error("This browser can't decode this recording's audio format");
  const { createFile } = await import("mp4box");
  const file = createFile();
  const parts: Float32Array[] = [];
  let failure: Error | null = null;
  const decoder = new AudioDecoder({
    output: (data) => {
      try {
        const channels = Array.from({ length: data.numberOfChannels }, (_, c) => {
          const ch = new Float32Array(data.numberOfFrames);
          data.copyTo(ch, { planeIndex: c, format: "f32-planar" });
          return ch;
        });
        parts.push(resampleTo16k(toMono(channels), data.sampleRate));
      } finally {
        data.close();
      }
    },
    error: (e) => { failure = e instanceof Error ? e : new Error(String(e)); },
  });
  const ready = new Promise<void>((resolve, reject) => {
    file.onError = (_m: string, msg: string) => reject(new Error(msg || "Couldn't read this recording's container"));
    file.onReady = (info) => {
      const track = info.audioTracks[0];
      if (!track) return reject(new Error("No audio track was found in this recording"));
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const trak = file.getTrackById(track.id) as any;
      const entry = trak?.mdia?.minf?.stbl?.stsd?.entries?.[0];
      const dsi = entry?.esds?.esd?.descs?.[0]?.descs?.[0]?.data as Uint8Array | undefined;
      const config: AudioDecoderConfig = {
        codec: track.codec.startsWith("mp4a") && track.codec.split(".").length < 3 ? "mp4a.40.2" : track.codec,
        sampleRate: track.audio?.sample_rate ?? 44100,
        numberOfChannels: track.audio?.channel_count ?? 2,
        ...(dsi ? { description: dsi } : {}),
      };
      try { decoder.configure(config); } catch (e) { return reject(e); }
      file.onSamples = (_id, _user, samples) => {
        for (const s of samples) {
          if (!s.data) continue;
          decoder.decode(new EncodedAudioChunk({ type: "key", timestamp: (s.cts * 1e6) / s.timescale, duration: (s.duration * 1e6) / s.timescale, data: s.data }));
        }
      };
      file.setExtractionOptions(track.id, null, { nbSamples: 500 });
      file.start();
      resolve();
    };
  });
  const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer & { fileStart: number };
  buf.fileStart = 0;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  file.appendBuffer(buf as any);
  file.flush();
  await ready;
  await decoder.flush();
  decoder.close();
  if (failure) throw failure;
  return concat(parts);
}

export async function decode16k(bytes: Uint8Array): Promise<Float32Array> {
  try {
    return await decodeWithAudioContext(bytes);
  } catch (first) {
    try {
      return await decodeMp4WithWebCodecs(bytes);
    } catch (second) {
      throw new Error(`Unable to decode audio (${second instanceof Error ? second.message : String(second)})`, { cause: first });
    }
  }
}

let worker: Worker | null = null;
let seq = 0;
const jobs = new Map<number, { resolve: (s: Segment[]) => void; reject: (e: Error) => void; onProgress?: (p: TranscribeProgress) => void }>();

function getWorker(): Worker {
  if (worker) return worker;
  worker = new Worker(new URL("./transcribe.worker.ts", import.meta.url), { type: "module" });
  worker.onmessage = (e: MessageEvent<{ id: number; type: string; segments?: Segment[]; error?: string; pct?: number }>) => {
    const job = jobs.get(e.data.id);
    if (!job) return;
    if (e.data.type === "progress") job.onProgress?.({ stage: "loading", pct: e.data.pct ?? 0 });
    else if (e.data.type === "transcribing") job.onProgress?.({ stage: "transcribing" });
    else {
      jobs.delete(e.data.id);
      if (e.data.type === "done") job.resolve(e.data.segments ?? []);
      else job.reject(new Error(e.data.error ?? "Transcription failed"));
    }
  };
  return worker;
}

export async function transcribe(bytes: Uint8Array, onProgress?: (p: TranscribeProgress) => void): Promise<string> {
  const audio = await decode16k(bytes);
  if (!audio.length) return "";
  const win = WINDOW_SECONDS * RATE;
  const parts = Math.ceil(audio.length / win);
  const all: Segment[] = [];
  for (let i = 0; i < parts; i++) {
    const slice = audio.slice(i * win, Math.min(audio.length, (i + 1) * win));
    const id = ++seq;
    const segs = await new Promise<Segment[]>((resolve, reject) => {
      jobs.set(id, {
        resolve,
        reject,
        onProgress: (p) => onProgress?.(p.stage === "transcribing" ? { stage: "transcribing", part: i + 1, parts } : p),
      });
      getWorker().postMessage({ id, audio: slice }, [slice.buffer]);
    });
    const offset = i * WINDOW_SECONDS;
    for (const s of segs) all.push({ start: s.start + offset, end: s.end === null ? null : s.end + offset, text: s.text });
  }
  return formatTranscript(all);
}

/** End the worker and drop any audio in it when the vault locks. */
export function stopTranscriber() {
  worker?.terminate();
  worker = null;
  for (const j of jobs.values()) j.reject(new Error("Stopped"));
  jobs.clear();
}
