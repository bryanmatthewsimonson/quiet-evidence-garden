import { finalizeEvent, getPublicKey, verifyEvent, SimplePool, type Event } from "nostr-tools";
import * as nip44 from "nostr-tools/nip44";
import { wrapEvent, unwrapEvent } from "nostr-tools/nip59";
import type { Receipt } from "./types";

export const RECEIPT_KIND = 30078;

type PublicPayload = Omit<Receipt, "text" | "signedEvent" | "relays" | "otsVerification" | "otsCheck">;

function payloadOf(r: Receipt): PublicPayload {
  const { text: _t, signedEvent: _s, relays: _r, otsVerification: _v, otsCheck: _c, ...rest } = r;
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
  const pk = getPublicKey(sk);
  const wrap = wrapEvent({ kind: RECEIPT_KIND, content: JSON.stringify(signed), tags: [] }, sk, pk);
  const pool = new SimplePool();
  const results = await Promise.allSettled(
    pool.publish(relays, wrap).map((p) => withTimeout(p, 8000)),
  );
  pool.close(relays);
  return relays.filter((_, i) => results[i]?.status === "fulfilled");
}

export async function fetchAttestations(sk: Uint8Array, relays: string[]): Promise<Receipt[]> {
  const pk = getPublicKey(sk);
  const pool = new SimplePool();
  pool.trackRelays = true;
  const wraps = await pool.querySync(relays, { kinds: [1059], "#p": [pk] }, { maxWait: 8000 });
  pool.close(relays);
  const conv = nip44.getConversationKey(sk, pk);
  const out = new Map<string, Receipt>();
  for (const w of wraps) {
    try {
      const rumor = unwrapEvent(w, sk);
      if (rumor.kind !== RECEIPT_KIND || rumor.pubkey !== pk) continue;
      const signed = JSON.parse(rumor.content) as Event;
      if (!verifyEvent(signed) || signed.pubkey !== pk) continue;
      const { otsVerification: _v, otsCheck: _c, ...payload } = JSON.parse(nip44.decrypt(signed.content, conv)) as Receipt;
      // Relay locations are deliberately excluded from the encrypted payload;
      // record only the relays that actually returned this gift-wrap.
      const sources = [...(pool.seenOn.get(w.id) ?? [])].map((relay) => relay.url);
      const previous = out.get(payload.id);
      const previousTime = previous?.signedEvent ? (JSON.parse(previous.signedEvent) as Event).created_at : -1;
      const newest = previous && previousTime > signed.created_at ? previous : { ...payload, signedEvent: JSON.stringify(signed) };
      out.set(payload.id, {
        ...newest,
        relays: [...new Set([...(previous?.relays ?? []), ...sources])],
      });
    } catch {
      // not ours / corrupt
    }
  }
  return [...out.values()];
}

export async function uploadBlob(
  sk: Uint8Array,
  servers: string[],
  blob: Uint8Array,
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
        body: blob as BufferSource,
      });
      if (!res.ok) throw new Error(String(res.status));
      return s;
    }),
  );
  return results.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
}

export async function downloadBlob(servers: string[], sha: string): Promise<Uint8Array | null> {
  for (const s of servers) {
    try {
      const res = await fetch(`${s.replace(/\/$/, "")}/${sha}`);
      if (res.ok) return new Uint8Array(await res.arrayBuffer());
    } catch {
      // next
    }
  }
  return null;
}
