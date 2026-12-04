import { describe, expect, it } from "vitest";
import { decryptFileFromBlob, encryptFileInChunks, newFileKey } from "./crypto";
import { kindFromMime } from "./types";

describe("arbitrary evidence files", () => {
  it.each([
    ["mail.eml", "message/rfc822", "email"],
    ["mail.msg", "application/vnd.ms-outlook", "file"],
    ["document.docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "file"],
    ["report.pdf", "application/pdf", "file"],
    ["unknown.custom", "application/octet-stream", "file"],
  ])("preserves %s byte-for-byte", async (name, type, kind) => {
    const bytes = new Uint8Array([0, 255, 13, 10, 65, 128, 1]);
    const source = new Blob([bytes], { type });
    const { key } = await newFileKey();
    const chunks: Blob[] = [];
    const layout = await encryptFileInChunks(key, source, async (_index, chunk) => {
      chunks.push(chunk);
    });
    const restored = await decryptFileFromBlob(key, new Blob(chunks), { ...layout, type });
    expect(kindFromMime(type, name)).toBe(kind);
    expect(restored.size).toBe(7);
    expect(new Uint8Array(await restored.arrayBuffer())).toEqual(bytes);
  });
});