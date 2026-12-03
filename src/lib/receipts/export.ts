import { zipSync, strToU8 } from "fflate";
import { fromB64, sha256Hex } from "./crypto";
import { CATEGORIES, type Receipt } from "./types";

function esc(s: string) {
  return s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
}

export function download(name: string, data: Uint8Array | string, type: string) {
  const blob = new Blob([data as BlobPart], { type });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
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
<dt>OpenTimestamps</dt><dd>${r.otsB64 ? "Submission proof saved: proofs/" + esc(safeName(r)) + ".ots — Bitcoin confirmation not checked; verify at opentimestamps.org" : "No submission proof saved"}</dd>
<dt>Nostr signature</dt><dd>${r.signedEvent ? `<code>${JSON.parse(r.signedEvent).id}</code>` : "not published"}</dd></dl></section>`;
    })
    .join("\n");
  return `<!doctype html><html><head><meta charset="utf-8"><title>Evidence dossier</title>
<style>body{font:15px/1.5 Georgia,serif;max-width:800px;margin:40px auto;padding:0 20px;color:#111}
h1{margin-bottom:0}section{border-top:1px solid #ccc;padding:16px 0;page-break-inside:avoid}
.m{color:#555;font-size:13px}code{font-size:11px;word-break:break-all}dt{font-weight:bold;font-size:12px}
dd{margin:0 0 6px 0;font-size:13px}blockquote{border-left:3px solid #999;margin:8px 0;padding-left:12px}</style></head>
<body><h1>Evidence dossier — chain of custody &amp; timeline</h1>${caseName ? `<p><b>Case:</b> ${esc(caseName)}</p>` : ""}<p class="m">Generated ${new Date().toISOString()} · ${sorted.length} items · Signer ${esc(npub)}</p>
<p class="m">Each original file is in the evidence folder and listed in manifest.json and SHA256SUMS.txt. Anyone can recompute its SHA-256 fingerprint to confirm it is unchanged. Where a .ots submission proof is included, check it with the original at opentimestamps.org. Receipts has not checked Bitcoin confirmation; a saved submission proof alone does not establish confirmation or a verified timestamp.</p>
${rows}</body></html>`;
}

/** Build a single .zip dossier: report, manifest, checksums, originals and timestamp proofs. */
export async function buildDossier(
  items: Receipt[],
  npub: string,
  getFile: (r: Receipt) => Promise<Uint8Array | null>,
  now = new Date(),
  caseName?: string,
): Promise<{ zip: Uint8Array; missing: Receipt[] }> {
  const sorted = [...items].sort((a, b) => a.incidentAt - b.incidentAt);
  const files: Record<string, Uint8Array> = {};
  const missing: Receipt[] = [];
  const sums: string[] = [];
  const entries = [];
  for (const r of sorted) {
    const name = safeName(r);
    const bytes = await getFile(r);
    let verified = false;
    if (bytes) {
      files[`evidence/${name}`] = bytes;
      verified = (await sha256Hex(bytes)) === r.sha256;
      sums.push(`${r.sha256}  evidence/${name}`);
    } else missing.push(r);
    if (r.otsB64) files[`proofs/${name}.ots`] = fromB64(r.otsB64);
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
      otsProof: r.otsB64 ? `proofs/${name}.ots` : null,
      nostrEventId: r.signedEvent ? (JSON.parse(r.signedEvent) as { id: string }).id : null,
    });
  }
  files["report.html"] = strToU8(buildReport(sorted, npub, caseName));
  files["manifest.json"] = strToU8(JSON.stringify({ generatedAt: now.toISOString(), signer: npub, ...(caseName ? { case: caseName } : {}), count: sorted.length, items: entries }, null, 2));
  files["SHA256SUMS.txt"] = strToU8(sums.join("\n") + "\n");
  files["README.txt"] = strToU8(
    "Receipts evidence dossier\n\nreport.html - printable timeline and chain of custody\nmanifest.json - machine-readable index\nSHA256SUMS.txt - verify with: sha256sum -c SHA256SUMS.txt\nevidence/ - original files, unaltered\nproofs/ - OpenTimestamps submission proofs; check with the original at https://opentimestamps.org\nBitcoin confirmation has not been checked by Receipts. A saved submission proof alone does not establish confirmation or a verified timestamp.\n",
  );
  // Originals are stored without recompression (level 0) so bytes stay identical.
  const zip = zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, [v, { level: k.startsWith("evidence/") ? 0 : 6 }]])));
  return { zip, missing };
}

export async function exportPacket(
  items: Receipt[],
  npub: string,
  getFile: (r: Receipt) => Promise<Uint8Array | null>,
  caseName?: string,
) {
  const { zip, missing } = await buildDossier(items, npub, getFile, new Date(), caseName);
  const tag = caseName ? `case-${caseName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}-` : "";
  download(`evidence-dossier-${tag}${new Date().toISOString().slice(0, 10)}.zip`, zip, "application/zip");
  return { missing: missing.length };
}
