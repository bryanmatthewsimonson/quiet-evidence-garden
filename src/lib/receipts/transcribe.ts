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

async function decode16k(bytes: Uint8Array): Promise<Float32Array> {
  const ctx = new AudioContext({ sampleRate: 16000 });
  try {
    const buf = await ctx.decodeAudioData(bytes.slice().buffer as ArrayBuffer);
    return toMono(Array.from({ length: buf.numberOfChannels }, (_, i) => buf.getChannelData(i)));
  } finally {
    void ctx.close();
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
