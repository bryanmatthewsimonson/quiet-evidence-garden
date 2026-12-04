import { finalizeEvent, getPublicKey, verifyEvent, SimplePool, type Event } from "nostr-tools";
import * as nip44 from "nostr-tools/nip44";
import { createRumor, createSeal, wrapEvent, unwrapEvent } from "nostr-tools/nip59";
import type { Receipt } from "./types";
import { mergeTranscript } from "./transcript-sync";

export const RECEIPT_KIND = 30078;

// A separate pseudonymous key per receipt allows NIP-09 deletion on any device
// without revealing the vault key or linking different receipts' authors.
async function receiptWrapKey(sk: Uint8Array, id: string): Promise<Uint8Array> {
  const material = nip44.getConversationKey(sk, getPublicKey(sk));
  const key = await crypto.subtle.importKey("raw", material as BufferSource, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`receipts/gift-wrap/v1/${id}`)));
}

export async function createReceiptWrap(sk: Uint8Array, signed: Event): Promise<Event> {
  const id = signed.tags.find((tag) => tag[0] === "d")?.[1];
  if (!id) throw new Error("Missing receipt identity");
  const pk = getPublicKey(sk);
  const key = await receiptWrapKey(sk, id);
  const seal = createSeal(createRumor({ kind: RECEIPT_KIND, content: JSON.stringify(signed), tags: [] }, sk), sk, pk);
  return finalizeEvent({ kind: 1059, created_at: Math.floor(Date.now() / 1000 - Math.random() * 172800), tags: [["p", pk]], content: nip44.encrypt(JSON.stringify(seal), nip44.getConversationKey(key, pk)) }, key);
}

export interface RelayDeletionResult { markerRelays: string[]; acceptedRequests: number; legacyEvents: number }

/** An encrypted marker prevents restore even when a relay ignores physical deletion. */
export async function requestRelayDeletion(sk: Uint8Array, id: string, relays: string[]): Promise<RelayDeletionResult> {
  const pool = new SimplePool();
  const pk = getPublicKey(sk);
  const key = await receiptWrapKey(sk, id);
  const author = getPublicKey(key);
  try {
    const wraps = await pool.querySync(relays, { kinds: [1059], "#p": [pk] }, { maxWait: 8000 });
    const targets: string[] = [];
    let legacyEvents = 0;
    const conv = nip44.getConversationKey(sk, pk);
    for (const wrap of wraps) {
      try {
        if (!verifyEvent(wrap)) continue;
        const rumor = unwrapEvent(wrap, sk);
        if (rumor.pubkey !== pk || rumor.kind !== RECEIPT_KIND) continue;
        const signed = JSON.parse(rumor.content) as Event;
        if (!verifyEvent(signed) || signed.pubkey !== pk) continue;
        const receipt = JSON.parse(nip44.decrypt(signed.content, conv)) as Receipt;
        if (receipt.id !== id) continue;
        if (wrap.pubkey === author) targets.push(wrap.id);
        else legacyEvents++;
      } catch { /* Unrelated or corrupt wrap. */ }
    }
    const marker = wrapEvent({ kind: 5, content: JSON.stringify({ type: "receipts-deletion-v1", id }), tags: [] }, sk, pk);
    const markerResults = await Promise.allSettled(pool.publish(relays, marker).map((p) => withTimeout(p, 8000)));
    const markerRelays = relays.filter((_, index) => markerResults[index]?.status === "fulfilled");
    if (!markerRelays.length) throw new Error("No relay accepted the deletion marker. Your receipt is still here; reconnect and try again.");
    let acceptedRequests = 0;
    for (let offset = 0; offset < targets.length; offset += 100) {
      const request = finalizeEvent({ kind: 5, created_at: Math.floor(Date.now() / 1000), tags: [...targets.slice(offset, offset + 100).map((target) => ["e", target]), ["k", "1059"]], content: "" }, key);
      const results = await Promise.allSettled(pool.publish(relays, request).map((p) => withTimeout(p, 8000)));
      acceptedRequests += results.filter((result) => result.status === "fulfilled").length;
    }
    return { markerRelays, acceptedRequests, legacyEvents };
  } finally { pool.close(relays); }
}

type PublicPayload = Omit<Receipt, "text" | "signedEvent" | "relays" | "otsVerification" | "otsCheck" | "transcriptSyncedAt">;

function payloadOf(r: Receipt): PublicPayload {
  const { text: _t, signedEvent: _s, relays: _r, otsVerification: _v, otsCheck: _c, transcriptSyncedAt: _a, ...rest } = r;
  return rest;
}

/** Signed attestation: content is the receipt encrypted to self; x tag is the original's fingerprint. */
export function signAttestation(sk: Uint8Array, r: Receipt): Event {
  const pk = getPublicKey(sk);
  const conv = nip44.getConversationKey(sk, pk);
  return finalizeEvent(
    {
      kind: RECEIPT_KIND,
      created_at: Math.floor(Date.now() / 1000),
      tags: [
        ["d", r.id],
        ["x", r.sha256],
      ],
      content: nip44.encrypt(JSON.stringify(payloadOf(r)), conv),
    },
    sk,
  );
}

async function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return Promise.race([p, new Promise<T>((_, rej) => setTimeout(() => rej(new Error("timeout")), ms))]);
}

/** Gift-wrap the attestation to ourselves so relays see nothing but random noise. */
export async function publishAttestation(sk: Uint8Array, signed: Event, relays: string[]) {
  const wrap = await createReceiptWrap(sk, signed);
  const pool = new SimplePool();
  const results = await Promise.allSettled(
    pool.publish(relays, wrap).map((p) => withTimeout(p, 8000)),
  );
  pool.close(relays);
  return relays.filter((_, i) => results[i]?.status === "fulfilled");
}

export async function fetchAttestations(sk: Uint8Array, relays: string[], excluded: Set<string> = new Set()): Promise<Receipt[]> {
  const pk = getPublicKey(sk);
  const pool = new SimplePool();
  pool.trackRelays = true;
  const wraps = await pool.querySync(relays, { kinds: [1059], "#p": [pk] }, { maxWait: 8000 });
  pool.close(relays);
  const conv = nip44.getConversationKey(sk, pk);
  const out = new Map<string, Receipt>();
  const deleted = new Set(excluded);
  for (const w of wraps) {
    try {
      if (!verifyEvent(w)) continue;
      const rumor = unwrapEvent(w, sk);
      if (rumor.pubkey === pk && rumor.kind === 5) {
        const marker = JSON.parse(rumor.content) as { type?: string; id?: string };
        if (marker.type === "receipts-deletion-v1" && typeof marker.id === "string") deleted.add(marker.id);
        continue;
      }
      if (rumor.kind !== RECEIPT_KIND || rumor.pubkey !== pk) continue;
      const signed = JSON.parse(rumor.content) as Event;
      if (!verifyEvent(signed) || signed.pubkey !== pk) continue;
      const { otsVerification: _v, otsCheck: _c, transcriptSyncedAt: _a, ...payload } = JSON.parse(nip44.decrypt(signed.content, conv)) as Receipt;
      // Relay locations are deliberately excluded from the encrypted payload;
      // record only the relays that actually returned this gift-wrap.
      const sources = [...(pool.seenOn.get(w.id) ?? [])].map((relay) => relay.url);
      const previous = out.get(payload.id);
      const previousTime = previous?.signedEvent ? (JSON.parse(previous.signedEvent) as Event).created_at : -1;
      const previousEdit = previous?.incidentUpdatedAt ?? 0;
      const payloadEdit = payload.incidentUpdatedAt ?? 0;
      const incoming = { ...payload, signedEvent: JSON.stringify(signed), ...(payload.transcript !== undefined ? { transcriptSyncedAt: payload.transcriptUpdatedAt ?? 0 } : {}) };
      const keepPrevious = previous && (previousEdit > payloadEdit || (previousEdit === payloadEdit && previousTime > signed.created_at));
      const newest = keepPrevious ? mergeTranscript(previous, incoming, true) : previous ? mergeTranscript(incoming, previous, true) : incoming;
      out.set(payload.id, {
        ...newest,
        relays: [...new Set([...(previous?.relays ?? []), ...sources])],
      });
    } catch {
      // not ours / corrupt
    }
  }
  return [...out.values()].filter((receipt) => !deleted.has(receipt.id));
}

export async function uploadBlob(
  sk: Uint8Array,
  servers: string[],
  blob: Blob | Uint8Array,
  sha: string,
): Promise<string[]> {
  const now = Math.floor(Date.now() / 1000);
  const auth = finalizeEvent(
    {
      kind: 24242,
      created_at: now,
      content: "Upload",
      tags: [
        ["t", "upload"],
        ["x", sha],
        ["expiration", String(now + 600)],
      ],
    },
    sk,
  );
  const header = "Nostr " + btoa(JSON.stringify(auth));
  const results = await Promise.allSettled(
    servers.map(async (s) => {
      const res = await fetch(`${s.replace(/\/$/, "")}/upload`, {
        method: "PUT",
        headers: { Authorization: header, "Content-Type": "application/octet-stream" },
        body: blob as BodyInit,
      });
      if (!res.ok) throw new Error(String(res.status));
      return s;
    }),
  );
  return results.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
}

export async function downloadBlob(servers: string[], sha: string): Promise<Blob | null> {
  for (const s of servers) {
    try {
      const res = await fetch(`${s.replace(/\/$/, "")}/${sha}`);
      if (res.ok) return await res.blob();
    } catch {
      // next
    }
  }
  return null;
}
