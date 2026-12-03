import { read, write, verify, type Tree, type Leaf } from "@vitrified/typescript-opentimestamps";
import { fromB64, fromHex, toB64, toHex, sha256Hex } from "./crypto";
import { buildOtsFile, OTS_CALENDARS } from "./ots";
import type { Receipt, Settings, TimestampCheck, BitcoinVerification } from "./types";

export const CHECK_INTERVAL = 30 * 60 * 1000;
export const BITCOIN_APIS = ["https://blockstream.info/api", "https://mempool.space/api"] as const;

export function automaticChecksAllowed(settings: Settings, unlocked: boolean, online: boolean): boolean {
  return settings.automaticTimestamps !== false && unlocked && online;
}

export function timestampStatus(r: Receipt): "confirmed" | "waiting" | "offline" | "error" | "none" {
  if (r.otsB64 && r.otsVerification) return "confirmed";
  if (r.otsCheck?.status === "offline" || r.otsCheck?.status === "error") return r.otsCheck.status;
  return r.otsB64 ? "waiting" : "none";
}

export function timestampLabel(r: Receipt): string {
  switch (timestampStatus(r)) {
    case "confirmed": return `Confirmed in Bitcoin block #${r.otsVerification?.height}`;
    case "waiting": return "Waiting for Bitcoin confirmation";
    case "offline": return "Couldn't check · offline";
    case "error": return "Couldn't verify · try again";
    case "none": return "No proof saved";
  }
}

export function unconfirmedCount(items: Receipt[]): number {
  return items.filter((r) => timestampStatus(r) !== "confirmed").length;
}

export function shouldAutoCheck(r: Receipt, now: number): boolean {
  return timestampStatus(r) !== "confirmed" && (!r.otsCheck || now - r.otsCheck.at >= CHECK_INTERVAL);
}

async function request(url: string, signal: AbortSignal): Promise<Uint8Array> {
  const res = await fetch(url, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]),
    credentials: "omit", referrerPolicy: "no-referrer", redirect: "error", cache: "no-store",
    headers: { Accept: "application/vnd.opentimestamps.v1, text/plain" },
  });
  if (!res.ok) throw new Error(`Service returned ${res.status}`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes.length > 1_000_000) throw new Error("Proof response is too large");
  return bytes;
}

function nodes(tree: Tree, map = new Map<Leaf, Tree>(), depth = 0): Map<Leaf, Tree> {
  if (depth > 128 || map.size > 128) throw new Error("Proof is too complex");
  for (const leaf of tree.leaves.values()) map.set(leaf, tree);
  for (const child of tree.edges.values()) nodes(child, map, depth + 1);
  return map;
}

/** Verify the full proof path locally; independent explorers supply the same active-chain block hash.
 * This is explorer-assisted verification, not a full Bitcoin node / chain validation. */
export async function verifyBitcoin(msg: Uint8Array, height: number, signal: AbortSignal): Promise<BitcoinVerification> {
  if (!Number.isSafeInteger(height) || height < 0 || msg.length !== 32) throw new Error("Invalid Bitcoin attestation");
  const decode = (b: Uint8Array) => new TextDecoder().decode(b).trim().toLowerCase();
  const hashes = await Promise.all(BITCOIN_APIS.map(async (api) => decode(await request(`${api}/block-height/${height}`, signal))));
  const hash = hashes[0];
  if (!hash || !/^[a-f0-9]{64}$/.test(hash) || hashes.some((h) => h !== hash)) throw new Error("Bitcoin services disagree about the block");
  const headerHex = decode(await request(`${BITCOIN_APIS[0]}/block/${hash}/header`, signal));
  if (!/^[a-f0-9]{160}$/.test(headerHex)) throw new Error("Invalid block header");
  const header = fromHex(headerHex);
  const computedHash = toHex(fromHex(await sha256Hex(fromHex(await sha256Hex(header)))).reverse());
  if (computedHash !== hash) throw new Error("Block header fingerprint mismatch");
  if (toHex(header.slice(36, 68)) !== toHex(msg)) throw new Error("Proof does not match the Bitcoin Merkle root");
  const time = new DataView(header.buffer, header.byteOffset, header.byteLength).getUint32(68, true) * 1000;
  return { height, blockHash: hash, blockTime: time, verifiedAt: Date.now(), sources: [...BITCOIN_APIS], proofSha256: "" };
}

export interface CheckResult { otsB64: string; otsCheck: TimestampCheck; otsVerification?: BitcoinVerification }

/** Only approved calendars may be contacted: a restored proof cannot direct requests to arbitrary hosts. */
export async function checkTimestamp(r: Receipt, signal: AbortSignal): Promise<CheckResult> {
  if (!r.otsB64) throw new Error("No proof saved");
  const raw = fromB64(r.otsB64);
  if (raw.length > 1_000_000) throw new Error("Proof is too large");
  const proof = read(raw);
  if (proof.fileHash.algorithm !== "sha256" || toHex(proof.fileHash.value) !== r.sha256) throw new Error("Proof belongs to a different file");
  const map = nodes(proof.tree);
  let reachedCalendar = false;
  const upgraded = await verify(proof, {
    calendar: async (msg, leaf) => {
      if (leaf.type !== "pending") return undefined;
      const url = leaf.url.toString().replace(/\/$/, "");
      if (!OTS_CALENDARS.includes(url) || msg.length !== 32) throw new Error("Unsupported calendar in proof");
      const response = await request(`${url}/timestamp/${toHex(msg)}`, signal);
      const subtree = read(buildOtsFile(toHex(msg), response)).tree;
      nodes(subtree);
      const target = map.get(leaf);
      if (target) {
        target.edges.incorporate(subtree.edges);
        target.leaves.incorporate(subtree.leaves);
        if (subtree.leaves.values().some((l) => l.type === "bitcoin") || subtree.edges.size() > 0) target.leaves.remove(leaf);
      }
      reachedCalendar = true;
      return undefined;
    },
  });
  signal.throwIfAborted();
  nodes(proof.tree);
  const confirmations: BitcoinVerification[] = [];
  let bitcoinLeaves = 0;
  const checked = await verify(proof, {
    bitcoin: async (msg, leaf) => {
      if (leaf.type !== "bitcoin") return undefined;
      bitcoinLeaves++;
      const result = await verifyBitcoin(msg, leaf.height, signal);
      confirmations.push(result);
      return result.blockTime / 1000;
    },
  });
  signal.throwIfAborted();
  const otsB64 = toB64(write(proof));
  const earliest = confirmations.sort((a, b) => a.blockTime - b.blockTime)[0];
  if (earliest) return {
    otsB64, otsCheck: { at: Date.now(), status: "checked" },
    otsVerification: { ...earliest, proofSha256: await sha256Hex(fromB64(otsB64)) },
  };
  const failed = bitcoinLeaves > 0 || !reachedCalendar || Object.keys(checked.errors).length > 0 || Object.keys(upgraded.errors).length > 0;
  return { otsB64, otsCheck: { at: Date.now(), status: failed ? "error" : "checked" } };
}