import type { Worker } from "tesseract.js";

/**
 * On-device OCR. Images are read inside a browser Web Worker; only the OCR
 * engine and language model are downloaded — evidence pixels never leave the device.
 */
let workerP: Promise<Worker> | null = null;

export function cleanOcrText(raw: string): string {
  return raw
    .split("\n")
    .map((line) => line.replace(/[ \t]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export async function ocrImage(bytes: Uint8Array, type: string): Promise<string> {
  workerP ??= import("tesseract.js").then(({ createWorker, OEM }) => createWorker("eng", OEM.LSTM_ONLY, {
    workerPath: "/ocr/worker.min.js",
    corePath: "/ocr",
    langPath: "/ocr",
    workerBlobURL: false,
    gzip: true,
  }));
  const worker = await workerP;
  const { data } = await worker.recognize(new Blob([bytes as BlobPart], { type }));
  return cleanOcrText(data.text);
}

/** Free the worker (and any decoded image in it) when the vault locks. */
export async function stopOcr() {
  const p = workerP;
  workerP = null;
  if (p) await (await p.catch(() => null))?.terminate();
}

/** A short excerpt of `text` around the first query word it contains. */
export function snippet(text: string, query: string, radius = 50): string | null {
  const lower = text.toLowerCase();
  const words = query.toLowerCase().split(/\s+/).filter((w) => w.length > 1);
  for (const w of words) {
    const i = lower.indexOf(w);
    if (i < 0) continue;
    const start = Math.max(0, i - radius);
    const end = Math.min(text.length, i + w.length + radius);
    return `${start > 0 ? "…" : ""}${text.slice(start, end).replace(/\s+/g, " ")}${end < text.length ? "…" : ""}`;
  }
  return null;
}
