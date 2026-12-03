/// <reference lib="webworker" />
import { env, pipeline, type AutomaticSpeechRecognitionPipeline } from "@huggingface/transformers";

// Engine files are served by this app; only the public model weights are fetched once and cached.
const wasm = env.backends.onnx.wasm;
if (wasm) wasm.wasmPaths = { mjs: "/asr/ort-wasm-simd-threaded.asyncify.mjs", wasm: "/asr/ort-wasm-simd-threaded.asyncify.wasm" };
env.allowLocalModels = false;
env.useBrowserCache = true;

let asr: Promise<AutomaticSpeechRecognitionPipeline> | null = null;

self.onmessage = async (e: MessageEvent<{ id: number; audio: Float32Array }>) => {
  const { id, audio } = e.data;
  try {
    const sizes = new Map<string, [number, number]>();
    asr ??= pipeline("automatic-speech-recognition", "onnx-community/whisper-tiny.en", {
      dtype: "q8",
      device: "wasm",
      progress_callback: (p: { status: string; file?: string; loaded?: number; total?: number }) => {
        if (p.status !== "progress" || !p.file) return;
        sizes.set(p.file, [p.loaded ?? 0, p.total ?? 0]);
        let l = 0, t = 0;
        for (const [a, b] of sizes.values()) { l += a; t += b; }
        self.postMessage({ id, type: "progress", pct: t ? Math.round((l / t) * 100) : 0 });
      },
    }) as Promise<AutomaticSpeechRecognitionPipeline>;
    const run = await asr;
    self.postMessage({ id, type: "transcribing" });
    const out = (await run(audio, { chunk_length_s: 30, stride_length_s: 5, return_timestamps: true })) as {
      text: string;
      chunks?: { timestamp: [number, number | null]; text: string }[];
    };
    const segments = out.chunks?.length
      ? out.chunks.map((c) => ({ start: c.timestamp[0], end: c.timestamp[1], text: c.text }))
      : [{ start: 0, end: null, text: out.text }];
    self.postMessage({ id, type: "done", segments });
  } catch (err) {
    asr = null;
    self.postMessage({ id, type: "error", error: err instanceof Error ? err.message : String(err) });
  }
};
