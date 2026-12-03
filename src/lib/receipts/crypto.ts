// Browser-safe crypto helpers (WebCrypto). Nothing here runs at module scope.
import { createSHA256 } from "hash-wasm";
import { CHUNKED_FILE_FORMAT } from "./types";

export const FILE_CHUNK_SIZE = 8 * 1024 * 1024;

export function toB64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(s);
}

export function fromB64(b64: string): Uint8Array {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

export function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function fromHex(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes as BufferSource);
  return toHex(new Uint8Array(digest));
}

/** Hash a Blob incrementally so multi-GB files never need one giant ArrayBuffer. */
export async function sha256Blob(
  blob: Blob,
  onProgress?: (complete: number, total: number) => void,
): Promise<string> {
  const hash = await createSHA256();
  for (let offset = 0; offset < blob.size; offset += FILE_CHUNK_SIZE) {
    const end = Math.min(blob.size, offset + FILE_CHUNK_SIZE);
    hash.update(new Uint8Array(await blob.slice(offset, end).arrayBuffer()));
    onProgress?.(end, blob.size);
  }
  if (blob.size === 0) onProgress?.(0, 0);
  return hash.digest("hex");
}

export async function deriveKey(passcode: string, salt: Uint8Array): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(passcode),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt: salt as BufferSource, iterations: 310_000, hash: "SHA-256" },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

export async function newFileKey(): Promise<{ key: CryptoKey; raw: Uint8Array }> {
  const raw = crypto.getRandomValues(new Uint8Array(32));
  return { key: await importFileKey(raw), raw };
}

export function importFileKey(raw: Uint8Array): Promise<CryptoKey> {
  return crypto.subtle.importKey("raw", raw as BufferSource, "AES-GCM", false, [
    "encrypt",
    "decrypt",
  ]);
}

/** Legacy output layout: 12-byte IV followed by AES-GCM ciphertext+tag. */
export async function aesEncrypt(key: CryptoKey, data: Uint8Array): Promise<Uint8Array> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(
    await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, data as BufferSource),
  );
  const out = new Uint8Array(12 + ct.length);
  out.set(iv);
  out.set(ct, 12);
  return out;
}

export async function aesDecrypt(key: CryptoKey, blob: Uint8Array): Promise<Uint8Array> {
  const iv = blob.subarray(0, 12);
  const ct = blob.subarray(12);
  return new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: iv as BufferSource }, key, ct as BufferSource));
}

export async function encryptJson(key: CryptoKey, value: unknown): Promise<Uint8Array> {
  return aesEncrypt(key, new TextEncoder().encode(JSON.stringify(value)));
}

export async function decryptJson<T>(key: CryptoKey, blob: Uint8Array): Promise<T> {
  return JSON.parse(new TextDecoder().decode(await aesDecrypt(key, blob))) as T;
}

export interface ChunkedEncryption {
  sha256: string;
  encSha256: string;
  size: number;
  format: typeof CHUNKED_FILE_FORMAT;
  chunkSize: number;
  chunkCount: number;
}

/**
 * Encrypt and fingerprint bounded chunks, persisting each before reading the next.
 * Each stored chunk is IV || ciphertext || tag; their concatenation is the Blossom blob.
 */
export async function encryptFileInChunks(
  key: CryptoKey,
  source: Blob,
  storeChunk: (index: number, chunk: Blob) => Promise<void>,
  onProgress?: (complete: number, total: number) => void,
  chunkSize = FILE_CHUNK_SIZE,
): Promise<ChunkedEncryption> {
  if (!Number.isSafeInteger(chunkSize) || chunkSize < 1) throw new Error("Invalid chunk size");
  const originalHash = await createSHA256();
  const encryptedHash = await createSHA256();
  const chunkCount = Math.max(1, Math.ceil(source.size / chunkSize));
  for (let index = 0; index < chunkCount; index++) {
    const offset = index * chunkSize;
    const end = Math.min(source.size, offset + chunkSize);
    const plain = new Uint8Array(await source.slice(offset, end).arrayBuffer());
    originalHash.update(plain);
    const encrypted = await aesEncrypt(key, plain);
    encryptedHash.update(encrypted);
    await storeChunk(index, new Blob([encrypted as BlobPart], { type: "application/octet-stream" }));
    onProgress?.(end, source.size);
  }
  return {
    sha256: originalHash.digest("hex"),
    encSha256: encryptedHash.digest("hex"),
    size: source.size,
    format: CHUNKED_FILE_FORMAT,
    chunkSize,
    chunkCount,
  };
}

export interface EncryptedFileLayout {
  type: string;
  size: number;
  format?: typeof CHUNKED_FILE_FORMAT;
  chunkSize?: number;
  chunkCount?: number;
}

/** Decrypt either the new chunked layout or a legacy whole-file encrypted Blob. */
export async function decryptFileFromBlob(
  key: CryptoKey,
  encrypted: Blob,
  file: EncryptedFileLayout,
): Promise<Blob> {
  if (file.format !== CHUNKED_FILE_FORMAT) {
    const bytes = new Uint8Array(await encrypted.arrayBuffer());
    const plain = await aesDecrypt(key, bytes);
    return new Blob([plain as BlobPart], { type: file.type });
  }
  const chunkSize = file.chunkSize ?? FILE_CHUNK_SIZE;
  const chunkCount = file.chunkCount ?? Math.max(1, Math.ceil(file.size / chunkSize));
  if (!Number.isSafeInteger(chunkSize) || chunkSize < 1 || chunkCount !== Math.max(1, Math.ceil(file.size / chunkSize))) {
    throw new Error("Invalid encrypted file layout");
  }
  const parts: Blob[] = [];
  let encryptedOffset = 0;
  for (let index = 0; index < chunkCount; index++) {
    const plainOffset = index * chunkSize;
    const plainLength = Math.min(chunkSize, file.size - plainOffset);
    const recordLength = 12 + plainLength + 16;
    const record = new Uint8Array(await encrypted.slice(encryptedOffset, encryptedOffset + recordLength).arrayBuffer());
    if (record.length !== recordLength) throw new Error("Encrypted file is incomplete");
    const plain = await aesDecrypt(key, record);
    if (plain.length !== plainLength) throw new Error("Encrypted chunk has the wrong size");
    parts.push(new Blob([plain as BlobPart], { type: file.type }));
    encryptedOffset += recordLength;
  }
  if (encryptedOffset !== encrypted.size) throw new Error("Encrypted file has unexpected trailing data");
  return new Blob(parts, { type: file.type });
}
