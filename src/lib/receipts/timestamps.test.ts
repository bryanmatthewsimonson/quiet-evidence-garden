import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { webcrypto } from "node:crypto";
import { newTree, write, type Timestamp } from "@vitrified/typescript-opentimestamps";
import { automaticChecksAllowed, checkTimestamp, timestampStatus, unconfirmedCount, shouldAutoCheck, CHECK_INTERVAL, verifyBitcoin } from "./timestamps";
import { fromHex, sha256Hex, toB64 } from "./crypto";
import type { Receipt } from "./types";

const proof = new Uint8Array(readFileSync("src/lib/receipts/fixtures/hello-world.ots"));
const header = "02000000b96394585a281b7e5f438fd1c9ed492645a1fd61cb3802040000000000000000007ee445d23ad061af4a36b809501fab1ac4f2d7e7a739817dd0cbb7ec661b8a1e376755f58616186272def6";
const blockHash = "000000000000000003e892881a8cdcdc117c06d444057c98b6f04a9ee75a2319";
const digest = "03ba204e50d126e4674c005e04d82e84c21366780af1f43bd54a37816b6ab340";
const r: Receipt = { id: "proof", title: "Public OTS example", createdAt: 1, incidentAt: 1, category: "other", kind: "text", people: [], notes: "", sha256: digest,
  otsB64: toB64(proof), file: { name: "hello-world.txt", type: "text/plain", size: 13, keyB64: "", encSha256: "", servers: [] } };

function network() {
  vi.stubGlobal("crypto", webcrypto);
  const fetchMock = vi.fn(async (url: string) => new Response(url.endsWith("/header") ? header : blockHash));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}
function pending(url = "https://a.pool.opentimestamps.org"): string {
  const tree = newTree();
  tree.leaves.add({ type: "pending", url: new URL(url) });
  const timestamp: Timestamp = { version: 1, fileHash: { algorithm: "sha256", value: fromHex(digest) }, tree };
  return toB64(write(timestamp));
}
afterEach(() => vi.unstubAllGlobals());

describe("Bitcoin timestamp lifecycle", () => {
  it("makes no automatic timestamp requests with the privacy switch off", () => {
    expect(automaticChecksAllowed({ relays: [], blossom: [], automaticTimestamps: false }, true, true)).toBe(false);
    expect(automaticChecksAllowed({ relays: [], blossom: [], automaticTimestamps: true }, true, true)).toBe(true);
  });
  it("only permits automatic timestamp requests while unlocked and online", () => {
    const settings = { relays: [], blossom: [] };
    expect(automaticChecksAllowed(settings, false, true)).toBe(false);
    expect(automaticChecksAllowed(settings, true, false)).toBe(false);
  });
  it("verifies a real historical proof path against a matching block header and two independent services", async () => {
    const fetchMock = network();
    const result = await checkTimestamp(r, new AbortController().signal);
    expect(result.otsVerification?.height).toBe(358391);
    expect(result.otsVerification?.blockHash).toBe(blockHash);
    expect(result.otsVerification?.blockTime).toBe(1432827678 * 1000);
    expect(result.otsVerification?.proofSha256).toBe(await sha256Hex(proof));
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
  it("upgrades a pending proof, saves the completed bytes and verifies the result", async () => {
    network();
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url.includes("/timestamp/")) return new Response(proof.slice(65));
      return new Response(url.endsWith("/header") ? header : blockHash);
    }));
    const result = await checkTimestamp({ ...r, otsB64: pending() }, new AbortController().signal);
    expect(result.otsVerification?.height).toBe(358391);
    expect(result.otsB64).toBe(toB64(proof));
  });
  it("does not call a submitted proof confirmed when a calendar is still pending", async () => {
    network();
    const p = pending();
    // The calendar returns a valid pending tree, not a Bitcoin leaf.
    const rawPending = new Uint8Array(Buffer.from(p, "base64"));
    vi.stubGlobal("fetch", vi.fn(async () => new Response(rawPending.slice(65).buffer)));
    const result = await checkTimestamp({ ...r, otsB64: p }, new AbortController().signal);
    expect(result.otsVerification).toBeUndefined();
    expect(result.otsCheck.status).toBe("checked");
    expect(timestampStatus({ ...r, ...result })).toBe("waiting");
  });
  it("rejects a proof for a different original before making any request", async () => {
    const fetchMock = network();
    await expect(checkTimestamp({ ...r, sha256: "ab".repeat(32) }, new AbortController().signal)).rejects.toThrow("different file");
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("never trusts a mismatched proof Merkle root", async () => {
    network();
    await expect(verifyBitcoin(new Uint8Array(32), 358391, new AbortController().signal)).rejects.toThrow("Merkle root");
  });
  it("refuses confirmation if the Bitcoin services disagree", async () => {
    network();
    vi.stubGlobal("fetch", vi.fn(async (url: string) => new Response(url.includes("mempool") ? "ab".repeat(32) : blockHash)));
    const result = await checkTimestamp(r, new AbortController().signal);
    expect(result.otsVerification).toBeUndefined();
    expect(result.otsCheck.status).toBe("error");
  });
  it("blocks arbitrary hosts embedded in a restored proof", async () => {
    const fetchMock = network();
    const result = await checkTimestamp({ ...r, otsB64: pending("https://untrusted.example") }, new AbortController().signal);
    expect(result.otsVerification).toBeUndefined();
    expect(result.otsCheck.status).toBe("error");
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("counts all unverified items before export, including missing proofs and offline attempts", () => {
    const { otsB64: _proof, ...noProof } = r;
    expect(unconfirmedCount([r, noProof, { ...r, otsCheck: { at: 1, status: "offline" } }])).toBe(3);
    expect(timestampStatus({ ...r, otsCheck: { at: 1, status: "offline" } })).toBe("offline");
  });
  it("backs off automatic checks for 30 minutes", () => {
    const checked = { ...r, otsCheck: { at: 1000, status: "checked" as const } };
    expect(shouldAutoCheck(checked, 1000 + CHECK_INTERVAL - 1)).toBe(false);
    expect(shouldAutoCheck(checked, 1000 + 30 * 60 * 1000)).toBe(true);
  });
});