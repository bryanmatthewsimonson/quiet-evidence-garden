import { beforeEach, describe, expect, it, vi } from "vitest";
import { generateSecretKey, getPublicKey, type Event } from "nostr-tools";
import { wrapEvent, unwrapEvent } from "nostr-tools/nip59";
import { createReceiptWrap, fetchAttestations, requestRelayDeletion, signAttestation } from "./nostr";
import { editIncidentDate } from "./dates";
import type { Receipt } from "./types";

const network = vi.hoisted(() => ({ events: [] as Event[], sent: [] as Event[], reject: false }));
vi.mock("nostr-tools", async (original) => ({
  ...await original<typeof import("nostr-tools")>(),
  SimplePool: class {
    trackRelays = false;
    seenOn = new Map();
    async querySync() { return network.events; }
    publish(relays: string[], event: Event) {
      network.sent.push(event);
      if (event.kind === 1059 && !network.reject) network.events.push(event);
      return relays.map(() => network.reject ? Promise.reject(new Error("offline")) : Promise.resolve("accepted"));
    }
    close() {}
  },
}));

const receipt: Receipt = { id: "test-receipt", title: "Test meeting", incidentAt: Date.UTC(2026, 0, 2), createdAt: Date.UTC(2026, 11, 4), category: "workplace", people: [], notes: "", kind: "file", sha256: "ab".repeat(32), otsB64: "original-proof", file: { name: "meeting.pdf", type: "application/pdf", size: 3, encSha256: "cd".repeat(32), keyB64: "secret", servers: [] } };
beforeEach(() => { network.events = []; network.sent = []; network.reject = false; });

describe("incident date correction", () => {
  it("corrects a 2026 date to 2024 without changing the original, capture time, hash or proof", () => {
    const corrected = editIncidentDate(receipt, Date.UTC(2024, 0, 2));
    expect(corrected.incidentAt).toBe(Date.UTC(2024, 0, 2));
    expect(corrected.createdAt).toBe(Date.UTC(2026, 11, 4));
    expect(corrected.file).toBe(receipt.file);
    expect(corrected.sha256).toBe(receipt.sha256);
    expect(corrected.otsB64).toBe("original-proof");
  });
  it("rejects invalid date input", () => {
    expect(() => editIncidentDate(receipt, NaN)).toThrow("Choose a valid date");
  });
  it("restores the encrypted correction even if older copies arrive later", async () => {
    const sk = generateSecretKey();
    const corrected = editIncidentDate(receipt, Date.UTC(2024, 0, 2));
    network.events = [await createReceiptWrap(sk, signAttestation(sk, corrected)), await createReceiptWrap(sk, signAttestation(sk, receipt))];
    expect((await fetchAttestations(sk, []))[0]?.incidentAt).toBe(Date.UTC(2024, 0, 2));
  });
});

describe("private relay deletion", () => {
  it("signs NIP-09 with the actual gift-wrap author, never the vault author", async () => {
    const sk = generateSecretKey();
    const wrap = await createReceiptWrap(sk, signAttestation(sk, receipt));
    network.events = [wrap];
    const result = await requestRelayDeletion(sk, receipt.id, ["wss://relay.example"]);
    const request = network.sent.find((event) => event.kind === 5);
    expect(request?.pubkey).toBe(wrap.pubkey);
    expect(request?.pubkey).not.toBe(getPublicKey(sk));
    expect(request?.tags).toContainEqual(["e", wrap.id]);
    expect(result.acceptedRequests).toBe(1);
    expect(await fetchAttestations(sk, [])).toEqual([]);
  });
  it("uses unrelated authors for different receipts and reproducible authors after restore", async () => {
    const sk = generateSecretKey();
    const signed = signAttestation(sk, receipt);
    const first = await createReceiptWrap(sk, signed);
    expect((await createReceiptWrap(sk, signed)).pubkey).toBe(first.pubkey);
    expect((await createReceiptWrap(sk, signAttestation(sk, { ...receipt, id: "different" }))).pubkey).not.toBe(first.pubkey);
  });
  it("blocks legacy backups on restore without pretending to delete their inaccessible authors", async () => {
    const sk = generateSecretKey();
    network.events = [wrapEvent({ kind: 30078, content: JSON.stringify(signAttestation(sk, receipt)), tags: [] }, sk, getPublicKey(sk))];
    const result = await requestRelayDeletion(sk, receipt.id, ["wss://relay.example"]);
    expect(result.legacyEvents).toBe(1);
    expect(result.acceptedRequests).toBe(0);
    expect(await fetchAttestations(sk, [])).toEqual([]);
    const marker = network.sent.find((event) => event.kind === 1059);
    if (!marker) throw new Error("Missing encrypted marker");
    expect(marker.content).not.toContain(receipt.id);
    expect(unwrapEvent(marker, sk).kind).toBe(5);
  });
  it("does not accept another user's marker or hide unrelated receipts", async () => {
    const sk = generateSecretKey();
    const attacker = generateSecretKey();
    network.events = [await createReceiptWrap(sk, signAttestation(sk, receipt)), wrapEvent({ kind: 5, content: JSON.stringify({ type: "receipts-deletion-v1", id: receipt.id }), tags: [] }, attacker, getPublicKey(sk))];
    expect((await fetchAttestations(sk, []))[0]?.id).toBe(receipt.id);
    expect(await fetchAttestations(sk, [], new Set([receipt.id]))).toEqual([]);
  });
  it("reports failure when no relay accepts the marker", async () => {
    network.reject = true;
    await expect(requestRelayDeletion(generateSecretKey(), receipt.id, ["wss://offline.example"])).rejects.toThrow("No relay accepted");
  });
});