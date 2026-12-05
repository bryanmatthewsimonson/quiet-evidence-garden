import { act, cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { generateSecretKey, getPublicKey, type Event } from "nostr-tools";
import * as nip44 from "nostr-tools/nip44";
import { acknowledgeTranscript, mergeTranscript, transcriptNeedsBackup, withTranscript } from "./transcript-sync";
import { createReceiptWrap, createReceiptWraps, fetchAttestations, MAX_WRAP_BYTES, publishAttestation, signAttestation } from "./nostr";
import { parseTranscript } from "./transcript-import";
import { VaultProvider, useVault } from "./vault";
import type { Receipt } from "./types";

const network = vi.hoisted(() => ({ events: [] as Event[], sent: [] as Event[], reject: false, drop: false }));
const storage = vi.hoisted(() => new Map<string, Map<string, Map<string, unknown>>>());
vi.mock("idb", () => ({ openDB: async (name: string) => {
  let stores = storage.get(name);
  if (!stores) { stores = new Map(); storage.set(name, stores); }
  const tables = stores;
  const table = (name: string) => { let t = tables.get(name); if (!t) { t = new Map(); tables.set(name, t); } return t; };
  return { get: async (s: string, k: string) => table(s).get(k), put: async (s: string, v: unknown, k: string) => { table(s).set(k, v); },
    getAll: async (s: string) => [...table(s).values()], delete: async (s: string, k: string) => table(s).delete(k), clear: async (s: string) => table(s).clear() };
} }));
vi.mock("nostr-tools", async (original) => ({
  ...await original<typeof import("nostr-tools")>(),
  SimplePool: class {
    trackRelays = false;
    seenOn = new Map();
    async querySync() { return network.events; }
    publish(relays: string[], event: Event) {
      network.sent.push(event);
      if (!network.reject && !network.drop) network.events.push(event);
      return relays.map(() => network.reject ? Promise.reject(new Error("rejected")) : Promise.resolve());
    }
    close() {}
  },
}));
vi.mock("./transcribe", () => ({ transcribe: async () => "[00:02] App-created spoken evidence", stopTranscriber: vi.fn(), clock: (s: number) => `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}` }));
vi.mock("./ocr", () => ({ ocrImage: vi.fn(), stopOcr: vi.fn() }));

const receipt: Receipt = { id: "meeting", title: "Meeting", createdAt: 1, incidentAt: 1, category: "workplace", kind: "audio", people: [], notes: "local note", sha256: "ab".repeat(32), file: { name: "meeting.m4a", type: "audio/mp4", size: 3, encSha256: "cd".repeat(32), keyB64: "key", servers: [] } };
let vault: ReturnType<typeof useVault> | undefined;
function Harness() { vault = useVault(); return null; }
function getVault() { if (!vault) throw new Error("Vault not mounted"); return vault; }
function current(id: string) { const r = getVault().receipts.find((r) => r.id === id); if (!r) throw new Error("Missing receipt"); return r; }
async function mountVault() {
  render(<VaultProvider><Harness /></VaultProvider>);
  await waitFor(() => expect(getVault().status).toBe("new"));
  await act(async () => { await getVault().create("test-only-passcode"); });
  await act(async () => { await getVault().saveSettings({ relays: ["wss://test.example"], blossom: [], automaticTimestamps: false }); });
}
async function addAudio() {
  let id = "";
  await act(async () => { const r = await getVault().addReceipt({ title: "Meeting", category: "workplace", people: [], notes: "", incidentAt: 1, file: new Blob(["audio"], { type: "audio/mp4" }), fileName: "meeting.m4a" }); id = r.id; });
  await waitFor(() => expect(getVault().syncing.size).toBe(0));
  return id;
}
beforeEach(() => { network.events = []; network.sent = []; network.reject = false; network.drop = false; vault = undefined; for (const tables of storage.values()) for (const t of tables.values()) t.clear(); });
afterEach(() => { cleanup(); });

describe("transcript revisions", () => {
  it("keeps imported timestamps and speakers and does not depend on the 3 GiB original", () => {
    const text = parseTranscript("[00:12] Alice: imported evidence");
    const r = withTranscript({ ...receipt, file: { ...receipt.file, size: 3 * 1024 ** 3 } }, text, 100);
    expect(r.transcript).toBe("[00:12] Alice: imported evidence");
    expect(r.file.size).toBe(3221225472);
    expect(transcriptNeedsBackup(r)).toBe(true);
    expect(withTranscript(r, "replacement", 100).transcriptUpdatedAt).toBe(101);
  });
  it("retries legacy transcripts and never acknowledges failed relays or an older edit", () => {
    const legacy = { ...receipt, transcript: "legacy" };
    expect(transcriptNeedsBackup(legacy)).toBe(true);
    expect(transcriptNeedsBackup(acknowledgeTranscript(legacy, legacy, ["relay"]))).toBe(false);
    expect(transcriptNeedsBackup(acknowledgeTranscript(legacy, legacy, []))).toBe(true);
    const newer = withTranscript(legacy, "newer", 200);
    expect(transcriptNeedsBackup(acknowledgeTranscript(newer, legacy, ["relay"]))).toBe(true);
  });
  it("merges newer remote transcripts into existing receipts without changing originals or notes", () => {
    const local = withTranscript(receipt, "old", 100);
    const remote = withTranscript(receipt, "[00:12] Alice: new", 200);
    const merged = mergeTranscript(local, remote, true);
    expect(merged.transcript).toBe("[00:12] Alice: new");
    expect(merged.file).toBe(local.file);
    expect(merged.notes).toBe("local note");
    expect(transcriptNeedsBackup(merged)).toBe(false);
    expect(mergeTranscript(remote, local, true).transcript).toBe("[00:12] Alice: new");
    expect(mergeTranscript(remote, receipt, true).transcript).toBe("[00:12] Alice: new");
  });
  it("restores imported transcripts from encrypted wraps even when a newer date edit arrives separately", async () => {
    const sk = generateSecretKey();
    const imported = withTranscript(receipt, parseTranscript("[00:12] Alice: imported evidence"), 200);
    const dated = { ...receipt, incidentAt: Date.UTC(2024, 0, 2), incidentUpdatedAt: 300 };
    for (const order of [[imported, dated], [dated, imported]]) {
      network.events = await Promise.all(order.map((r) => createReceiptWrap(sk, signAttestation(sk, r))));
      const restored = (await fetchAttestations(sk, []))[0];
      expect(restored?.transcript).toBe("[00:12] Alice: imported evidence");
      expect(restored?.incidentAt).toBe(Date.UTC(2024, 0, 2));
    }
    const signed = signAttestation(sk, { ...imported, transcriptSyncedAt: 200 });
    const payload = JSON.parse(nip44.decrypt(signed.content, nip44.getConversationKey(sk, getPublicKey(sk))));
    expect(payload.transcript).toBe("[00:12] Alice: imported evidence");
    expect(payload.transcriptSyncedAt).toBeUndefined();
    expect(signed.content).not.toContain("imported evidence");
  });
});

describe("vault transcript backup", () => {
  it("publishes imports and app-created transcripts through the same encrypted record-only path", async () => {
    await mountVault();
    const id = await addAudio();
    const file = current(id).file;
    await act(async () => { expect(await getVault().setTranscript(id, "[00:12] Alice: imported evidence")).toBe(true); });
    expect(current(id).transcript).toBe("[00:12] Alice: imported evidence");
    expect(transcriptNeedsBackup(current(id))).toBe(false);
    await act(async () => { await getVault().readText(id); });
    await waitFor(() => expect(transcriptNeedsBackup(current(id))).toBe(false));
    expect(current(id).transcript).toBe("[00:02] App-created spoken evidence");
    expect(current(id).file).toEqual(file);
    const npub = getVault().npub;
    expect(npub).toMatch(/^npub/);
    expect(network.sent.every((event) => event.kind === 1059 && !event.content.includes("evidence"))).toBe(true);
  });
  it("keeps failed imports pending, retries automatically after unlock, and merges into an existing restored receipt", async () => {
    await mountVault();
    const id = await addAudio();
    const originalEvents = [...network.events];
    network.reject = true;
    await act(async () => { expect(await getVault().setTranscript(id, "[00:12] Alice: retry evidence")).toBe(false); });
    expect(transcriptNeedsBackup(current(id))).toBe(true);
    await act(async () => { getVault().lock(); });
    network.reject = false;
    await act(async () => { await getVault().unlock("test-only-passcode"); });
    await waitFor(() => expect(transcriptNeedsBackup(current(id))).toBe(false), { timeout: 5000 });
    const updatedEvents = [...network.events];
    // The other device first has only the old record, then repeats restore after the transcript arrives.
    await act(async () => { await getVault().deleteReceipt(id); });
    network.events = originalEvents;
    await act(async () => { await getVault().restore(); });
    expect(current(id).transcript).toBeUndefined();
    network.events = updatedEvents;
    await act(async () => { await getVault().restore(); });
    expect(current(id).transcript).toBe("[00:12] Alice: retry evidence");
    expect(transcriptNeedsBackup(current(id))).toBe(false);
  });
});
describe("long transcripts on size-limited relays", () => {
  const longTranscript = Array.from({ length: 1800 }, (_, i) => `[${Math.floor(i / 10)}:${String((i * 6) % 60).padStart(2, "0")}] Speaker ${i % 3}: what was said in this part of the three-hour meeting`).join("\n");
  it("splits a three-hour transcript into parts every relay accepts and restores it intact", async () => {
    const sk = generateSecretKey();
    const signed = signAttestation(sk, withTranscript(receipt, longTranscript, 5));
    const wraps = await createReceiptWraps(sk, signed);
    expect(wraps.length).toBeGreaterThan(1);
    for (const w of wraps) expect(JSON.stringify(w).length).toBeLessThanOrEqual(MAX_WRAP_BYTES);
    network.events = [...wraps].reverse();
    const restored = (await fetchAttestations(sk, []))[0];
    expect(restored?.transcript).toBe(longTranscript);
    expect(transcriptNeedsBackup(restored!)).toBe(false);
  });
  it("does not restore a split record with a missing part", async () => {
    const sk = generateSecretKey();
    const wraps = await createReceiptWraps(sk, signAttestation(sk, withTranscript(receipt, longTranscript, 5)));
    network.events = wraps.slice(1);
    expect(await fetchAttestations(sk, [])).toEqual([]);
  });
  it("does not count a relay that answers OK but never returns the backup", async () => {
    const sk = generateSecretKey();
    network.drop = true;
    expect(await publishAttestation(sk, signAttestation(sk, receipt), ["wss://silent.example"])).toEqual([]);
    network.drop = false;
    expect(await publishAttestation(sk, signAttestation(sk, receipt), ["wss://stores.example"])).toEqual(["wss://stores.example"]);
  });
  it("re-sends a transcript that was only acknowledged with OK before read-back checks existed", () => {
    expect(transcriptNeedsBackup({ ...withTranscript(receipt, "[00:01] hi", 5), transcriptSyncedAt: 5 })).toBe(true);
  });
});
