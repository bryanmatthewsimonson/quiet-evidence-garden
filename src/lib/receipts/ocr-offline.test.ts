import { afterEach, expect, it, vi } from "vitest";
import { ocrImage, stopOcr } from "./ocr";

const mocks = vi.hoisted(() => ({ recognize: vi.fn(), terminate: vi.fn(), createWorker: vi.fn() }));
vi.mock("tesseract.js", () => ({ OEM: { LSTM_ONLY: 1 }, createWorker: mocks.createWorker }));
afterEach(async () => { await stopOcr(); vi.clearAllMocks(); });

it("recognizes images using exclusively local worker, engine, and English model URLs", async () => {
  mocks.recognize.mockResolvedValue({ data: { text: " Keep this message " } });
  mocks.createWorker.mockResolvedValue({ recognize: mocks.recognize, terminate: mocks.terminate });
  expect(await ocrImage(new Uint8Array([1, 2]), "image/png")).toBe("Keep this message");
  expect(mocks.createWorker).toHaveBeenCalledWith("eng", 1, {
    workerPath: "/ocr/worker.min.js", corePath: "/ocr", langPath: "/ocr", workerBlobURL: false, gzip: true,
  });
});