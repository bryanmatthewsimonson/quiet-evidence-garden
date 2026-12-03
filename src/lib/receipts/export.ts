import { Zip, ZipDeflate, ZipPassThrough, strToU8 } from "fflate";
import { fromB64, sha256Blob, sha256Hex } from "./crypto";
import { timestampLabel, timestampStatus } from "./timestamps";
import { CATEGORIES, type Receipt } from "./types";

function esc(s: string) {
  return s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] ?? c);
}

export function download(name: string, data: Uint8Array | string | Blob, type: string) {
  const blob = data instanceof Blob ? data : new Blob([data as BlobPart], { type });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30_000);
}

export function safeName(r: Receipt) {
  const d = new Date(r.incidentAt).toISOString().slice(0, 10);
  return `${d}_${r.id.slice(0, 8)}_${r.file.name.replace(/[^\w.-]+/g, "_")}`;
}

/** A printable timeline report listing every item with its fingerprint and proofs. */
export function buildReport(items: Receipt[], npub: string, caseName?: string): string {
  const sorted = [...items].sort((a, b) => a.incidentAt - b.incidentAt);
  const rows = sorted
    .map((r) => {
      const cat = CATEGORIES.find((c) => c.value === r.category)?.label ?? r.category;
      return `<section><h2>${esc(r.title)}</h2>
<p class="m">${new Date(r.incidentAt).toLocaleString()} · ${esc(cat)} · ${esc(r.kind)}${r.people.length ? " · " + esc(r.people.join(", ")) : ""}</p>
${r.notes ? `<p>${esc(r.notes).replace(/\n/g, "<br>")}</p>` : ""}
${r.transcript ? `<h3>Transcript (machine-generated on device)</h3><blockquote>${esc(r.transcript).replace(/\n/g, "<br>")}</blockquote>` : ""}
${r.kind === "text" && r.text ? `<blockquote>${esc(r.text).replace(/\n/g, "<br>")}</blockquote>` : ""}
<dl><dt>Original file</dt><dd>evidence/${esc(safeName(r))} (${r.file.size.toLocaleString()} bytes)</dd>
<dt>SHA-256</dt><dd><code>${r.sha256}</code></dd>
<dt>Recorded</dt><dd>${new Date(r.createdAt).toISOString()}</dd>
<dt>OpenTimestamps</dt><dd>${esc(timestampLabel(r))}${r.otsVerification ? " — block time " + new Date(r.otsVerification.blockTime).toISOString() + "; block hash " + esc(r.otsVerification.blockHash) + "; verified on device " + new Date(r.otsVerification.verifiedAt).toISOString() : "; Bitcoin confirmation not established"}${r.otsB64 ? " — proofs/" + esc(safeName(r)) + ".ots" : ""}</dd>
<dt>Nostr signature</dt><dd>${r.signedEvent ? `<code>${JSON.parse(r.signedEvent).id}</code>` : "not published"}</dd></dl></section>`;
    })
    .join("\n");
  return `<!doctype html><html><head><meta charset="utf-8"><title>Evidence dossier</title>
<style>body{font:15px/1.5 Georgia,serif;max-width:800px;margin:40px auto;padding:0 20px;color:#111}
h1{margin-bottom:0}section{border-top:1px solid #ccc;padding:16px 0;page-break-inside:avoid}
.m{color:#555;font-size:13px}code{font-size:11px;word-break:break-all}dt{font-weight:bold;font-size:12px}
dd{margin:0 0 6px 0;font-size:13px}blockquote{border-left:3px solid #999;margin:8px 0;padding-left:12px}</style></head>
<body><h1>Evidence dossier — chain of custody &amp; timeline</h1>${caseName ? `<p><b>Case:</b> ${esc(caseName)}</p>` : ""}<p class="m">Generated ${new Date().toISOString()} · ${sorted.length} items · Signer ${esc(npub)}</p>
<p class="m">Each original file is in the evidence folder and listed in manifest.json and SHA256SUMS.txt. Anyone can recompute its SHA-256 fingerprint to confirm it is unchanged. Where a .ots submission proof is included, check it with the original at opentimestamps.org. Confirmed entries were checked on device: the proof matches a Bitcoin block header and Blockstream and mempool.space agreed about the block. This relies on public block services, not a full Bitcoin node. The block time proves existence by that time, not when an incident happened. Unconfirmed submission proofs do not establish Bitcoin confirmation. Recheck independently with the original and .ots proof.</p>
${rows}</body></html>`;
}

function addBytes(zip: Zip, name: string, bytes: Uint8Array, compress = true) {
  const entry = compress ? new ZipDeflate(name, { level: 6 }) : new ZipPassThrough(name);
  zip.add(entry);
  entry.push(bytes, true);
}

async function addBlob(zip: Zip, name: string, blob: Blob) {
  const entry = new ZipPassThrough(name);
  zip.add(entry);
  const chunkSize = 8 * 1024 * 1024;
  for (let offset = 0; offset < blob.size; offset += chunkSize) {
    const end = Math.min(blob.size, offset + chunkSize);
    entry.push(new Uint8Array(await blob.slice(offset, end).arrayBuffer()), end === blob.size);
  }
  if (blob.size === 0) entry.push(new Uint8Array(), true);
}

/** Build one ZIP in streaming chunks so originals stay byte-identical without whole-file buffering. */
export async function buildDossier(
  items: Receipt[],
  npub: string,
  getFileBlob: (r: Receipt) => Promise<Blob | null>,
  now = new Date(),
  caseName?: string,
): Promise<{ zip: Blob; missing: Receipt[] }> {
  const validated: Receipt[] = await Promise.all(items.map(async (r): Promise<Receipt> => {
    if (!r.otsVerification) return r;
    if (r.otsB64 && await sha256Hex(fromB64(r.otsB64)) === r.otsVerification.proofSha256) return r;
    const { otsVerification: _v, ...rest } = r;
    return rest;
  }));
  const sorted = validated.sort((a, b) => a.incidentAt - b.incidentAt);
  const output: Blob[] = [];
  let zipError: Error | null = null;
  const zip = new Zip((error, chunk) => {
    if (error) zipError = error;
    else output.push(new Blob([chunk as BlobPart], { type: "application/zip" }));
  });
  const missing: Receipt[] = [];
  const sums: string[] = [];
  const entries: Array<Record<string, unknown>> = [];
  for (const r of sorted) {
    const name = safeName(r);
    const bytes = await getFileBlob(r);
    let verified = false;
    if (bytes) {
      await addBlob(zip, `evidence/${name}`, bytes);
      verified = (await sha256Blob(bytes)) === r.sha256;
      sums.push(`${r.sha256}  evidence/${name}`);
    } else missing.push(r);
    if (r.otsB64) addBytes(zip, `proofs/${name}.ots`, fromB64(r.otsB64));
    entries.push({
      id: r.id,
      title: r.title,
      category: r.category,
      kind: r.kind,
      people: r.people,
      notes: r.notes,
      ...(r.transcript ? { transcript: r.transcript } : {}),
      incidentAt: new Date(r.incidentAt).toISOString(),
      recordedAt: new Date(r.createdAt).toISOString(),
      file: bytes ? `evidence/${name}` : null,
      mimeType: r.file.type,
      size: r.file.size,
      sha256: r.sha256,
      fingerprintVerified: verified,
      timestampStatus: timestampStatus(r),
      bitcoinVerification: r.otsVerification ?? null,
      lastTimestampCheck: r.otsCheck ?? null,
      otsProof: r.otsB64 ? `proofs/${name}.ots` : null,
      nostrEventId: r.signedEvent ? (JSON.parse(r.signedEvent) as { id: string }).id : null,
    });
  }
  addBytes(zip, "report.html", strToU8(buildReport(sorted, npub, caseName)));
  addBytes(zip, "manifest.json", strToU8(JSON.stringify({ generatedAt: now.toISOString(), signer: npub, ...(caseName ? { case: caseName } : {}), count: sorted.length, items: entries }, null, 2)));
  addBytes(zip, "SHA256SUMS.txt", strToU8(sums.join("\n") + "\n"));
  addBytes(zip, "README.txt", strToU8(
    "Receipts evidence dossier\n\nreport.html - printable timeline and chain of custody\nmanifest.json - machine-readable index\nSHA256SUMS.txt - verify with: sha256sum -c SHA256SUMS.txt\nevidence/ - original files, unaltered\nproofs/ - OpenTimestamps submission proofs; check with the original at https://opentimestamps.org\nConfirmed entries include a locally verified proof path, Bitcoin block header hash and time checked against Blockstream and mempool.space. This is explorer-assisted verification, not full-node chain validation. Block time proves existence by that time, not the incident date. Pending/unverified submission proofs alone do not establish confirmation. Recheck independently with the original and .ots proof.\n",
  ));
  zip.end();
  if (zipError) throw zipError;
  return { zip: new Blob(output, { type: "application/zip" }), missing };
}

export async function exportPacket(
  items: Receipt[],
  npub: string,
  getFileBlob: (r: Receipt) => Promise<Blob | null>,
  caseName?: string,
) {
  const { zip, missing } = await buildDossier(items, npub, getFileBlob, new Date(), caseName);
  const tag = caseName ? `case-${caseName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}-` : "";
  download(`evidence-dossier-${tag}${new Date().toISOString().slice(0, 10)}.zip`, zip, "application/zip");
  return { missing: missing.length };
}
