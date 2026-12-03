export const MAX_IN_MEMORY_READ_BYTES = 256 * 1024 * 1024;

/** OCR/audio decoding require contiguous memory; saving, playback and ZIP export do not. */
export function assertInMemoryRead(size: number) {
  if (size > MAX_IN_MEMORY_READ_BYTES) {
    throw new Error("On-device OCR and transcription support files up to 256 MB. Your original remains saved and can be downloaded or exported.");
  }
}
