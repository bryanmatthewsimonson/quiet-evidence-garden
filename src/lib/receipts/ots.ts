import { fromHex } from "./crypto";

// OpenTimestamps detached proof header (magic + version 1 + SHA-256 file hash op).
const MAGIC = new Uint8Array([
  0x00, 0x4f, 0x70, 0x65, 0x6e, 0x54, 0x69, 0x6d, 0x65, 0x73, 0x74, 0x61, 0x6d, 0x70, 0x73, 0x00,
  0x00, 0x50, 0x72, 0x6f, 0x6f, 0x66, 0x00, 0xbf, 0x89, 0xe2, 0xe8, 0x84, 0xe8, 0x92, 0x94,
]);

export const OTS_CALENDARS = [
  "https://a.pool.opentimestamps.org",
  "https://b.pool.opentimestamps.org",
  "https://a.pool.eternitywall.com",
];

/** Build a standard .ots file from a sha256 digest and a calendar's response. */
export function buildOtsFile(sha256Hex: string, calendarResponse: Uint8Array): Uint8Array {
  const digest = fromHex(sha256Hex);
  const out = new Uint8Array(MAGIC.length + 2 + digest.length + calendarResponse.length);
  let o = 0;
  out.set(MAGIC, o);
  o += MAGIC.length;
  out[o++] = 0x01; // version
  out[o++] = 0x08; // sha256 op
  out.set(digest, o);
  o += digest.length;
  out.set(calendarResponse, o);
  return out;
}

/** Submit the digest to a public calendar. Returns the .ots file bytes or null. */
export async function stampDigest(sha256Hex: string, signal?: AbortSignal): Promise<Uint8Array | null> {
  for (const cal of OTS_CALENDARS) {
    signal?.throwIfAborted();
    try {
      const res = await fetch(`${cal}/digest`, {
        method: "POST",
        signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(12000)]) : AbortSignal.timeout(12000),
        credentials: "omit", referrerPolicy: "no-referrer", redirect: "error",
        headers: { Accept: "application/vnd.opentimestamps.v1" },
        body: fromHex(sha256Hex) as BufferSource,
      });
      if (!res.ok) continue;
      return buildOtsFile(sha256Hex, new Uint8Array(await res.arrayBuffer()));
    } catch {
      // try next calendar
    }
  }
  return null;
}
