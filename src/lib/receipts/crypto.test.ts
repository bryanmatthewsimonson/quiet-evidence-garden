import { describe, expect, it } from "vitest";
import { aesDecrypt, aesEncrypt, deriveKey, newFileKey, sha256Hex } from "./crypto";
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
