import { describe, expect, it } from "vitest";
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

describe("evidence dossier zip", () => {
  it("packs originals byte-for-byte with manifest, checksums and proofs in one archive", async () => {
    const a = new Uint8Array([1, 2, 3, 4]);
    const r = await receipt("aaaaaaaa1", a, new Uint8Array([9, 9]));
    const { zip, missing } = await buildDossier([r], "npub1x", async () => a);
    const files = unzipSync(zip);
    const ev = Object.keys(files).find((k) => k.startsWith("evidence/"))!;
    expect(files[ev]).toEqual(a);
    expect(Object.keys(files)).toEqual(expect.arrayContaining(["report.html", "manifest.json", "SHA256SUMS.txt", `proofs/${ev.slice(9)}.ots`]));
    const m = JSON.parse(strFromU8(files["manifest.json"]!));
    expect(m.items[0].fingerprintVerified).toBe(true);
    expect(strFromU8(files["SHA256SUMS.txt"]!)).toContain(`${r.sha256}  ${ev}`);
    expect(missing).toHaveLength(0);
  });

  it("flags files whose bytes no longer match their fingerprint, and reports missing originals", async () => {
    const r1 = await receipt("bbbbbbbb1", new Uint8Array([1]));
    const r2 = await receipt("cccccccc1", new Uint8Array([2]));
    const { zip, missing } = await buildDossier([r1, r2], "npub1x", async (r) => (r.id === r1.id ? new Uint8Array([7]) : null));
    const m = JSON.parse(strFromU8(unzipSync(zip)["manifest.json"]!));
    expect(m.items.find((i: { id: string }) => i.id === r1.id).fingerprintVerified).toBe(false);
    expect(missing.map((x) => x.id)).toEqual([r2.id]);
  });
});
