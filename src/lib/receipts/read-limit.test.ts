import { describe, expect, it } from "vitest";
import { assertInMemoryRead, MAX_IN_MEMORY_READ_BYTES } from "./read-limit";

describe("whole-memory reading guard", () => {
  it("allows OCR/transcription at exactly 256 MiB", () => {
    expect(MAX_IN_MEMORY_READ_BYTES).toBe(268_435_456);
    expect(() => assertInMemoryRead(268_435_456)).not.toThrow();
  });

  it("rejects files above 256 MiB before reading or decrypting them", () => {
    expect(() => assertInMemoryRead(268_435_457)).toThrow("up to 256 MB");
  });
});
