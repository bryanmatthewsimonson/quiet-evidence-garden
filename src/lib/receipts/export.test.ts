import { describe, expect, it, vi } from "vitest";
import { unzipSync, strFromU8 } from "fflate";
import { buildDossier } from "./export";
import { sha256Hex, toB64 } from "./crypto";
import type { Receipt } from "./types";

async function receipt(id: string, bytes: Uint8Array, ots?: Uint8Array): Promise<Receipt> {
  return {
    id, createdAt: 1700000000000, incidentAt: 1690000000000, title: "Meeting " + id, category: "workplace",
    people: ["J. Smith"], notes: "n", kind: "audio", sha256: await sha256Hex(bytes),
    file: { name: "rec.webm", type: "audio/webm", size: bytes.length, encSha256: "x", keyB64: "k", servers: [] },
    ...(ots ? { otsB64: toB64(ots) } : {}),
  } as Receipt;
}

async function unzip(zip: Blob) {
  return unzipSync(new Uint8Array(await zip.arrayBuffer()));
}

describe("evidence dossier zip", () => {
  it("includes the verified Bitcoin block and date in the manifest", async () => {
    const bytes = new Uint8Array([1]);
    const proof = new Uint8Array([4]);
    const r = await receipt("verified", bytes, proof);
    r.otsVerification = { height: 358391, blockHash: "ab".repeat(32), blockTime: 1432827678000, verifiedAt: 1700000000000, sources: ["https://blockstream.info/api", "https://mempool.space/api"], proofSha256: await sha256Hex(proof) };
    const { zip } = await buildDossier([r], "npub1x", async () => new Blob([bytes]));
    const manifest = (await unzip(zip))["manifest.json"];
    if (!manifest) throw new Error("No manifest");
    const m = JSON.parse(strFromU8(manifest));
    expect(m.items[0].timestampStatus).toBe("confirmed");
    expect(m.items[0].bitcoinVerification.height).toBe(358391);
    expect(m.items[0].bitcoinVerification.blockTime).toBe(1432827678000);
  });
  it("drops a confirmation claim if its saved proof bytes changed", async () => {
    const bytes = new Uint8Array([1]);
    const r = await receipt("changed-proof", bytes, new Uint8Array([4]));
    r.otsVerification = { height: 358391, blockHash: "ab".repeat(32), blockTime: 1432827678000, verifiedAt: 1, sources: [], proofSha256: await sha256Hex(new Uint8Array([5])) };
    const { zip } = await buildDossier([r], "npub1x", async () => new Blob([bytes]));
    const manifest = (await unzip(zip))["manifest.json"];
    if (!manifest) throw new Error("No manifest");
    const m = JSON.parse(strFromU8(manifest));
    expect(m.items[0].timestampStatus).toBe("waiting");
    expect(m.items[0].bitcoinVerification).toBeNull();
  });
  it("packs originals byte-for-byte with manifest, checksums and proofs in one archive", async () => {
    const a = new Uint8Array([1, 2, 3, 4]);
    const r = await receipt("aaaaaaaa1", a, new Uint8Array([9, 9]));
    const { zip, missing } = await buildDossier([r], "npub1x", async () => new Blob([a]));
    const files = await unzip(zip);
    const ev = Object.keys(files).find((k) => k.startsWith("evidence/"))!;
    expect(files[ev]).toEqual(a);
    expect(Object.keys(files)).toEqual(expect.arrayContaining(["report.html", "manifest.json", "SHA256SUMS.txt", `proofs/${ev.slice(9)}.ots`]));
    const m = JSON.parse(strFromU8(files["manifest.json"]!));
    expect(m.items[0].fingerprintVerified).toBe(true);
    expect(strFromU8(files["SHA256SUMS.txt"]!)).toContain(`${r.sha256}  ${ev}`);
    expect(missing).toHaveLength(0);
  });

  it("streams an original without calling its whole-Blob arrayBuffer", async () => {
    const sourceBytes = new Uint8Array(1024).fill(7);
    const source = new Blob([sourceBytes]);
    const wholeRead = vi.spyOn(source, "arrayBuffer");
    const r = await receipt("streaming1", sourceBytes);
    const { zip } = await buildDossier([r], "npub1x", async () => source);
    expect(wholeRead).not.toHaveBeenCalled();
    const files = await unzip(zip);
    const evidence = Object.keys(files).find((name) => name.startsWith("evidence/"));
    expect(files[evidence!]).toEqual(sourceBytes);
  });

  it("flags files whose bytes no longer match their fingerprint, and reports missing originals", async () => {
    const r1 = await receipt("bbbbbbbb1", new Uint8Array([1]));
    const r2 = await receipt("cccccccc1", new Uint8Array([2]));
    const { zip, missing } = await buildDossier([r1, r2], "npub1x", async (r) => (r.id === r1.id ? new Blob([new Uint8Array([7])]) : null));
    const m = JSON.parse(strFromU8((await unzip(zip))["manifest.json"]!));
    expect(m.items.find((i: { id: string }) => i.id === r1.id).fingerprintVerified).toBe(false);
    expect(missing.map((x) => x.id)).toEqual([r2.id]);
  });
});
