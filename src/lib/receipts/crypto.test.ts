import { describe, expect, it } from "vitest";
import { vi } from "vitest";
import { aesDecrypt, aesEncrypt, decryptFileFromBlob, deriveKey, encryptFileInChunks, newFileKey, sha256Blob, sha256Hex } from "./crypto";
import { CHUNKED_FILE_FORMAT } from "./types";
import { buildOtsFile } from "./ots";

describe("receipts crypto", () => {
  it("round-trips a file through per-file encryption unchanged", async () => {
    const data = new Uint8Array([1, 2, 3, 250, 0, 9]);
    const { key } = await newFileKey();
    const enc = await aesEncrypt(key, data);
    expect(await aesDecrypt(key, enc)).toEqual(data);
  });

  it("rejects the wrong passcode", async () => {
    const salt = new Uint8Array(16);
    const enc = await aesEncrypt(await deriveKey("correct horse", salt), new Uint8Array([7]));
    await expect(aesDecrypt(await deriveKey("wrong horse", salt), enc)).rejects.toBeTruthy();
  });

  it("fingerprints with standard SHA-256", async () => {
    expect(await sha256Hex(new TextEncoder().encode("abc"))).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });

  it("encrypts and decrypts multiple chunks without reading the source Blob all at once", async () => {
    const data = new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    const source = new Blob([data]);
    const wholeRead = vi.spyOn(source, "arrayBuffer");
    const chunks: Blob[] = [];
    const { key } = await newFileKey();
    const encrypted = await encryptFileInChunks(key, source, async (index, chunk) => {
      chunks[index] = chunk;
    }, undefined, 4);
    expect(chunks).toHaveLength(3);
    expect(wholeRead).not.toHaveBeenCalled();
    expect(encrypted.format).toBe(CHUNKED_FILE_FORMAT);
    expect(encrypted.sha256).toBe(await sha256Hex(data));
    const joined = new Blob(chunks);
    expect(encrypted.encSha256).toBe(await sha256Blob(joined));
    const decrypted = await decryptFileFromBlob(key, joined, {
      type: "application/octet-stream", size: data.length, format: encrypted.format,
      chunkSize: encrypted.chunkSize, chunkCount: encrypted.chunkCount,
    });
    expect(new Uint8Array(await decrypted.arrayBuffer())).toEqual(data);
  });

  it("keeps legacy whole-file encrypted receipts readable", async () => {
    const data = new Uint8Array([9, 8, 7]);
    const { key } = await newFileKey();
    const encrypted = await aesEncrypt(key, data);
    const decrypted = await decryptFileFromBlob(key, new Blob([encrypted as BlobPart]), {
      type: "application/octet-stream", size: data.length,
    });
    expect(new Uint8Array(await decrypted.arrayBuffer())).toEqual(data);
  });

  it("rejects tampering in any encrypted chunk", async () => {
    const { key } = await newFileKey();
    const chunks: Blob[] = [];
    const encrypted = await encryptFileInChunks(key, new Blob([new Uint8Array([1, 2, 3, 4, 5])]), async (index, chunk) => {
      chunks[index] = chunk;
    }, undefined, 3);
    const tampered = new Uint8Array(await chunks[0]!.arrayBuffer());
    tampered[tampered.length - 1]! ^= 1;
    const joined = new Blob([new Blob([tampered]), ...chunks.slice(1)]);
    await expect(decryptFileFromBlob(key, joined, {
      type: "application/octet-stream", size: 5, format: encrypted.format,
      chunkSize: encrypted.chunkSize, chunkCount: encrypted.chunkCount,
    })).rejects.toBeTruthy();
  });

  it("builds an .ots file with the OpenTimestamps header and sha256 op", () => {
    const sha = "ab".repeat(32);
    const out = buildOtsFile(sha, new Uint8Array([0xf0]));
    expect(new TextDecoder().decode(out.subarray(1, 15))).toBe("OpenTimestamps");
    expect(out[31]).toBe(0x01);
    expect(out[32]).toBe(0x08);
    expect(out[33]).toBe(0xab);
    expect(out.at(-1)).toBe(0xf0);
  });
});
