import { describe, expect, it, vi } from "vitest";
import { generateSecretKey, getPublicKey } from "nostr-tools";
import { wrapEvent } from "nostr-tools/nip59";
import { backupStatus } from "./backup";
import { fetchAttestations, RECEIPT_KIND, signAttestation } from "./nostr";
import type { Receipt } from "./types";

const mock = vi.hoisted(() => ({ query: vi.fn(), seenOn: new Map(), tracked: false }));
vi.mock("nostr-tools", async (original) => ({
  ...await original<typeof import("nostr-tools")>(),
  SimplePool: class {
    set trackRelays(value: boolean) { mock.tracked = value; }
    seenOn = mock.seenOn;
    querySync = mock.query;
    close() {}
  },
}));

const receipt: Receipt = {
  id: "restored", title: "Restored evidence", createdAt: 1, incidentAt: 1,
  category: "workplace", kind: "text", people: [], notes: "", sha256: "ab".repeat(32),
  file: { name: "message.txt", type: "text/plain", size: 3, encSha256: "cd".repeat(32), keyB64: "key", servers: ["https://files.example"] },
};

describe("backup confirmations", () => {
  it("never restores a remote confirmation claim without on-device verification", async () => {
    const sk = generateSecretKey();
    const signed = signAttestation(sk, { ...receipt, otsB64: "proof", otsVerification: { height: 358391, blockHash: "ab".repeat(32), blockTime: 1432827678000, verifiedAt: 1, proofSha256: "claimed", sources: [] } });
    const wrap = wrapEvent({ kind: RECEIPT_KIND, content: JSON.stringify(signed), tags: [] }, sk, getPublicKey(sk));
    mock.query.mockResolvedValue([wrap]);
    const restored = await fetchAttestations(sk, []);
    expect(restored[0]?.otsB64).toBe("proof");
    expect(restored[0]?.otsVerification).toBeUndefined();
  });
  it("marks restored receipts complete using only relays that returned the event", async () => {
    const sk = generateSecretKey();
    const signed = signAttestation(sk, receipt);
    const wrap = wrapEvent({ kind: RECEIPT_KIND, content: JSON.stringify(signed), tags: [] }, sk, getPublicKey(sk));
    mock.seenOn.set(wrap.id, new Set([{ url: "wss://returned.example/" }]));
    mock.query.mockResolvedValue([wrap]);
    const restored = await fetchAttestations(sk, ["wss://returned.example", "wss://offline.example"]);
    const first = restored[0];
    expect(first).toBeDefined();
    if (!first) throw new Error("Receipt not restored");
    expect(mock.tracked).toBe(true);
    expect(first.relays).toEqual(["wss://returned.example/"]);
    expect(backupStatus(first)).toBe("complete");
  });
  it("does not classify a confirmed file backup as local-only", () => {
    expect(backupStatus(receipt)).toBe("file");
  });
  it("does not claim a file backup when only metadata was restored", () => {
    expect(backupStatus({ ...receipt, file: { ...receipt.file, servers: [] }, relays: ["wss://relay.example"] })).toBe("record");
  });
  it("uses local-only only when neither backup is confirmed", () => {
    expect(backupStatus({ ...receipt, file: { ...receipt.file, servers: [] } })).toBe("local");
  });
});