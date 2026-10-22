import { fromB64 } from "./crypto";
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
export function buildReport(items: Receipt[], npub: string): string {
  const sorted = [...items].sort((a, b) => a.incidentAt - b.incidentAt);
  const rows = sorted
    .map((r) => {
      const cat = CATEGORIES.find((c) => c.value === r.category)?.label ?? r.category;
      return `<section><h2>${esc(r.title)}</h2>
<p class="m">${new Date(r.incidentAt).toLocaleString()} · ${esc(cat)} · ${esc(r.kind)}${r.people.length ? " · " + esc(r.people.join(", ")) : ""}</p>
${r.notes ? `<p>${esc(r.notes).replace(/\n/g, "<br>")}</p>` : ""}
${r.kind === "text" && r.text ? `<blockquote>${esc(r.text).replace(/\n/g, "<br>")}</blockquote>` : ""}
<dl><dt>Original file</dt><dd>${esc(safeName(r))} (${r.file.size.toLocaleString()} bytes)</dd>
<dt>SHA-256</dt><dd><code>${r.sha256}</code></dd>
<dt>Recorded</dt><dd>${new Date(r.createdAt).toISOString()}</dd>
<dt>Bitcoin timestamp</dt><dd>${r.otsB64 ? esc(safeName(r)) + ".ots (verify at opentimestamps.org)" : "not available"}</dd>
<dt>Nostr signature</dt><dd>${r.signedEvent ? `<code>${JSON.parse(r.signedEvent).id}</code>` : "not published"}</dd></dl></section>`;
    })
    .join("\n");
  return `<!doctype html><html><head><meta charset="utf-8"><title>Evidence packet</title>
<style>body{font:15px/1.5 Georgia,serif;max-width:800px;margin:40px auto;padding:0 20px;color:#111}
h1{margin-bottom:0}section{border-top:1px solid #ccc;padding:16px 0;page-break-inside:avoid}
.m{color:#555;font-size:13px}code{font-size:11px;word-break:break-all}dt{font-weight:bold;font-size:12px}
dd{margin:0 0 6px 0;font-size:13px}blockquote{border-left:3px solid #999;margin:8px 0;padding-left:12px}</style></head>
<body><h1>Evidence packet</h1><p class="m">Generated ${new Date().toISOString()} · ${sorted.length} items · Signer ${esc(npub)}</p>
<p class="m">Each original file is included alongside this report. Anyone can recompute its SHA-256 fingerprint to confirm it is unchanged, and check the .ots proof at opentimestamps.org to confirm when it existed.</p>
${rows}</body></html>`;
}

export async function exportPacket(
  items: Receipt[],
  npub: string,
  getFile: (r: Receipt) => Promise<Uint8Array | null>,
) {
  download("evidence-report.html", buildReport(items, npub), "text/html");
  for (const r of items) {
    const bytes = await getFile(r);
    if (bytes) download(safeName(r), bytes, r.file.type);
    if (r.otsB64) download(safeName(r) + ".ots", fromB64(r.otsB64), "application/octet-stream");
    await new Promise((res) => setTimeout(res, 350));
  }
}
