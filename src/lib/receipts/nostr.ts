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

async function wrapForReceipt(sk: Uint8Array, id: string, content: string): Promise<Event> {
  const pk = getPublicKey(sk);
  const key = await receiptWrapKey(sk, id);
  const seal = createSeal(createRumor({ kind: RECEIPT_KIND, content, tags: [] }, sk), sk, pk);
  return finalizeEvent({ kind: 1059, created_at: Math.floor(Date.now() / 1000 - Math.random() * 172800), tags: [["p", pk]], content: nip44.encrypt(JSON.stringify(seal), nip44.getConversationKey(key, pk)) }, key);
}

function receiptIdOf(signed: Event): string {
  const id = signed.tags.find((tag) => tag[0] === "d")?.[1];
  if (!id) throw new Error("Missing receipt identity");
  return id;
}

export async function createReceiptWrap(sk: Uint8Array, signed: Event): Promise<Event> {
  return wrapForReceipt(sk, receiptIdOf(signed), JSON.stringify(signed));
}

/**
 * Public relays cap event sizes (relay.primal.net rejects gift wraps over 32 KiB,
 * nos.lol rejects ~128 KiB), so long transcripts are split into several
 * gift-wrapped parts. The receipt's signature authenticates the reassembled record.
 */
export const MAX_WRAP_BYTES = 30000;
const PART_TYPE = "receipts-record-part-v1";
interface RecordPart { type: typeof PART_TYPE; id: string; event: string; index: number; count: number; data: string }

export async function createReceiptWraps(sk: Uint8Array, signed: Event): Promise<Event[]> {
  const whole = await createReceiptWrap(sk, signed);
  if (JSON.stringify(whole).length <= MAX_WRAP_BYTES) return [whole];
  const id = receiptIdOf(signed);
  const json = JSON.stringify(signed);
  for (let size = 9000; size >= 1000; size = Math.floor(size * 0.8)) {
    const count = Math.ceil(json.length / size);
    const wraps = await Promise.all(Array.from({ length: count }, (_, index) => {
      const part: RecordPart = { type: PART_TYPE, id, event: signed.id, index, count, data: json.slice(index * size, (index + 1) * size) };
      return wrapForReceipt(sk, id, JSON.stringify(part));
    }));
    if (wraps.every((w) => JSON.stringify(w).length <= MAX_WRAP_BYTES)) return wraps;
  }
  throw new Error("This record is too large to back up to Nostr relays");
}

export interface RelayDeletionResult { markerRelays: string[]; acceptedRequests: number; legacyEvents: number }

/** An encrypted marker prevents restore even when a relay ignores physical deletion. */
export async function requestRelayDeletion(sk: Uint8Array, id: string, relays: string[]): Promise<RelayDeletionResult> {
  const pool = new SimplePool();
  const pk = getPublicKey(sk);
  const key = await receiptWrapKey(sk, id);
  const author = getPublicKey(key);
  try {
    const wraps = await queryAll(pool, relays, pk);
    const targets: string[] = [];
    let legacyEvents = 0;
    const conv = nip44.getConversationKey(sk, pk);
    for (const wrap of wraps) {
      try {
        if (!verifyEvent(wrap)) continue;
        const rumor = unwrapEvent(wrap, sk);
        if (rumor.pubkey !== pk || rumor.kind !== RECEIPT_KIND) continue;
        const parsed = JSON.parse(rumor.content) as Event | RecordPart;
        if ("type" in parsed && parsed.type === PART_TYPE) {
          if (parsed.id === id && wrap.pubkey === author) targets.push(wrap.id);
          continue;
        }
        const signed = parsed as Event;
        if (!verifyEvent(signed) || signed.pubkey !== pk) continue;
        const receipt = JSON.parse(nip44.decrypt(signed.content, conv)) as Receipt;
        if (receipt.id !== id) continue;
        if (wrap.pubkey === author) targets.push(wrap.id);
        else legacyEvents++;
      } catch { /* Unrelated or corrupt wrap. */ }
    }
    const marker = wrapEvent({ kind: 5, content: JSON.stringify({ type: "receipts-deletion-v1", id }), tags: [] }, sk, pk);
    const markerResults = await Promise.allSettled(pool.publish(relays, marker).map((p) => withTimeout(p, 8000)));
    // Count a marker only where it can be read back, so other devices will skip this receipt.
    const readable = await Promise.all(relays.map(async (relay, index) => markerResults[index]?.status === "fulfilled" &&
      (await pool.querySync([relay], { ids: [marker.id] }, { maxWait: 8000 }).catch(() => [])).some((e) => e.id === marker.id)));
    const markerRelays = relays.filter((_, index) => readable[index]);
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

type PublicPayload = Omit<Receipt, "text" | "signedEvent" | "relays" | "otsVerification" | "otsCheck" | "transcriptSyncedAt" | "transcriptReadBack">;

function payloadOf(r: Receipt): PublicPayload {
  const { text: _t, signedEvent: _s, relays: _r, otsVerification: _v, otsCheck: _c, transcriptSyncedAt: _a, transcriptReadBack: _b, ...rest } = r;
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

/**
 * Gift-wrap the attestation to ourselves so relays see nothing but random noise.
 * Some relays answer "OK" yet never serve the event back (relay.damus.io does
 * this for gift wraps), so a relay counts only once it returns every part.
 */
export async function publishAttestation(sk: Uint8Array, signed: Event, relays: string[]) {
  const wraps = await createReceiptWraps(sk, signed);
  const pool = new SimplePool();
  try {
    const accepted = await Promise.all(relays.map(async (relay) => {
      for (const wrap of wraps) {
        const [result] = await Promise.allSettled(pool.publish([relay], wrap).map((p) => withTimeout(p, 8000)));
        if (result?.status !== "fulfilled") return false;
      }
      return true;
    }));
    const readable = await Promise.all(relays.map(async (relay, i) => {
      if (!accepted[i]) return false;
      const ids = new Set(wraps.map((w) => w.id));
      const returned = await pool.querySync([relay], { ids: [...ids] }, { maxWait: 8000 }).catch(() => []);
      for (const e of returned) ids.delete(e.id);
      return ids.size === 0;
    }));
    return relays.filter((_, i) => readable[i]);
  } finally { pool.close(relays); }
}

/** Relays return at most ~500 events per query; page back until nothing new arrives. */
async function queryAll(pool: SimplePool, relays: string[], pk: string): Promise<Event[]> {
  const seen = new Map<string, Event>();
  let until: number | undefined;
  for (let page = 0; page < 40; page++) {
    const batch = await pool.querySync(relays, { kinds: [1059], "#p": [pk], limit: 500, ...(until !== undefined ? { until } : {}) }, { maxWait: 15000 });
    let fresh = 0;
    for (const e of batch) if (!seen.has(e.id)) { seen.set(e.id, e); fresh++; }
    if (!fresh || batch.length < 500) break;
    until = Math.min(...batch.map((e) => e.created_at));
  }
  return [...seen.values()];
}

export async function fetchAttestations(sk: Uint8Array, relays: string[], excluded: Set<string> = new Set()): Promise<Receipt[]> {
  const pk = getPublicKey(sk);
  const pool = new SimplePool();
  pool.trackRelays = true;
  let wraps: Event[];
  try { wraps = await queryAll(pool, relays, pk); } finally { pool.close(relays); }
  const conv = nip44.getConversationKey(sk, pk);
  const out = new Map<string, Receipt>();
  const deleted = new Set(excluded);
  const parts = new Map<string, { count: number; data: Map<number, string>; sources: Map<number, Set<string>> }>();
  const sourcesOf = (w: Event) => new Set([...(pool.seenOn.get(w.id) ?? [])].map((relay) => relay.url));
  const accept = (signed: Event, sources: string[]) => {
    if (!verifyEvent(signed) || signed.pubkey !== pk) return;
    const { otsVerification: _v, otsCheck: _c, transcriptSyncedAt: _a, transcriptReadBack: _b, ...payload } = JSON.parse(nip44.decrypt(signed.content, conv)) as Receipt;
    const previous = out.get(payload.id);
    const previousTime = previous?.signedEvent ? (JSON.parse(previous.signedEvent) as Event).created_at : -1;
    const previousEdit = previous?.incidentUpdatedAt ?? 0;
    const payloadEdit = payload.incidentUpdatedAt ?? 0;
    // A transcript read back from a relay is confirmed; nothing needs re-sending.
    const incoming = { ...payload, signedEvent: JSON.stringify(signed), ...(payload.transcript !== undefined ? { transcriptSyncedAt: payload.transcriptUpdatedAt ?? 0, transcriptReadBack: true } : {}) };
    const keepPrevious = previous && (previousEdit > payloadEdit || (previousEdit === payloadEdit && previousTime > signed.created_at));
    const newest = keepPrevious ? mergeTranscript(previous, incoming, true) : previous ? mergeTranscript(incoming, previous, true) : incoming;
    out.set(payload.id, { ...newest, relays: [...new Set([...(previous?.relays ?? []), ...sources])] });
  };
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
      const parsed = JSON.parse(rumor.content) as Event | RecordPart;
      if ("type" in parsed && parsed.type === PART_TYPE) {
        if (!Number.isInteger(parsed.count) || parsed.count < 1 || parsed.count > 10000 || !Number.isInteger(parsed.index) || parsed.index < 0 || parsed.index >= parsed.count) continue;
        const group = parts.get(parsed.event) ?? { count: parsed.count, data: new Map(), sources: new Map() };
        if (group.count !== parsed.count) continue;
        group.data.set(parsed.index, parsed.data);
        group.sources.set(parsed.index, new Set([...(group.sources.get(parsed.index) ?? []), ...sourcesOf(w)]));
        parts.set(parsed.event, group);
        continue;
      }
      // Relay locations are deliberately excluded from the encrypted payload;
      // record only the relays that actually returned this gift-wrap.
      accept(parsed as Event, [...sourcesOf(w)]);
    } catch {
      // not ours / corrupt
    }
  }
  for (const [eventId, group] of parts) {
    if (group.data.size !== group.count) continue;
    try {
      const signed = JSON.parse(Array.from({ length: group.count }, (_, i) => group.data.get(i)).join("")) as Event;
      if (signed.id !== eventId) continue;
      // A relay holds the record only if it returned every part.
      const sets = [...group.sources.values()];
      const sources = [...(sets[0] ?? [])].filter((url) => sets.every((set) => set.has(url)));
      accept(signed, sources);
    } catch { /* incomplete or corrupt parts */ }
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
      // Count a server only once it serves the blob back (BUD-01 HEAD /<sha256>).
      const check = await fetch(`${s.replace(/\/$/, "")}/${sha}`, { method: "HEAD" });
      if (!check.ok) throw new Error(`not stored: ${check.status}`);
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
