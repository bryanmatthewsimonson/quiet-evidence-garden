import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { ArrowLeft, BadgeCheck, Download, RefreshCw, TriangleAlert } from "lucide-react";
import { DateEditor, DeleteReceipt } from "@/components/receipts/ReceiptEditing";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useVault } from "@/lib/receipts/vault";
import { CATEGORIES } from "@/lib/receipts/types";
import { sha256Blob, fromB64 } from "@/lib/receipts/crypto";
import { download, safeName } from "@/lib/receipts/export";
import { SyncBadge } from "@/components/receipts/SyncBadge";
import { CasePicker } from "@/components/receipts/CasePicker";
import type { TranscribeProgress } from "@/lib/receipts/transcribe";
import { timestampLabel } from "@/lib/receipts/timestamps";
import { MAX_IN_MEMORY_READ_BYTES } from "@/lib/receipts/read-limit";
import { parseTranscript } from "@/lib/receipts/transcript-import";
import { transcriptNeedsBackup } from "@/lib/receipts/transcript-sync";

export const Route = createFileRoute("/r/$id")({
  head: () => ({
    meta: [
      { title: "Receipt — Receipts" },
      { name: "description", content: "A private, encrypted evidence item with its integrity proofs." },
      { property: "og:title", content: "Receipt — Receipts" },
      { property: "og:description", content: "Encrypted evidence with fingerprint and timestamp proof." },
      { property: "og:type", content: "article" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Detail,
});

function transcribeLabel(p: TranscribeProgress | undefined) {
  if (p?.stage === "loading") return `Getting speech model… ${p.pct}%`;
  if (p?.stage === "transcribing" && p.parts && p.parts > 1) return `Transcribing part ${p.part} of ${p.parts}…`;
  return "Transcribing…";
}

function Detail() {
  const { id } = Route.useParams();
  const v = useVault();
  const r = v.receipts.find((x) => x.id === id);
  const [file, setFile] = useState<Blob | null>(null);
  const [url, setUrl] = useState<string>("");
  const [verified, setVerified] = useState<boolean | null>(null);

  useEffect(() => {
    if (!r) return;
    let u = "";
    (async () => {
      const b = await v.getFileBlob(r);
      setFile(b);
      if (!b) return setVerified(false);
      setVerified((await sha256Blob(b)) === r.sha256);
      u = URL.createObjectURL(b);
      setUrl(u);
    })();
    return () => { if (u) URL.revokeObjectURL(u); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [r?.id]);

  if (!r)
    return (
      <main className="mx-auto max-w-xl px-5 py-20 text-center">
        <p className="text-muted-foreground">This receipt isn't here.</p>
        <Button asChild className="mt-4" variant="secondary"><Link to="/">Back to library</Link></Button>
      </main>
    );

  const signed = r.signedEvent ? JSON.parse(r.signedEvent) : null;

  return (
    <main className="mx-auto max-w-3xl px-4 py-8">
      <Link to="/" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="h-4 w-4" /> Library
      </Link>
      <div className="mt-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-3xl">{r.title}</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {new Date(r.incidentAt).toLocaleString()} · {CATEGORIES.find((c) => c.value === r.category)?.label}
            {r.people.length > 0 && ` · ${r.people.join(", ")}`}
          </p>
          <DateEditor receipt={r} />
        </div>
        <SyncBadge r={r} syncing={v.syncing.has(r.id)} />
      </div>

      <div className="mt-6 overflow-hidden rounded-md border bg-card">
        {!file && verified === null && <p className="p-6 text-sm text-muted-foreground">Decrypting…</p>}
        {url && r.kind === "image" && <img src={url} alt={r.title} className="w-full" />}
        {url && r.kind === "video" && <video src={url} controls className="w-full" />}
        {url && r.kind === "audio" && <audio src={url} controls className="w-full p-4" />}
        {r.text && (r.kind === "text" || r.kind === "email") && (
          <pre className="max-h-[60vh] overflow-auto whitespace-pre-wrap p-4 text-sm">{r.text}</pre>
        )}
        {url && r.kind === "file" && <p className="p-4 text-sm">{r.file.name}</p>}
      </div>

      {r.kind === "image" && (
        <section className="mt-6">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-lg">Text in this image</h2>
            <Button size="sm" variant="secondary" disabled={v.reading.has(r.id) || r.file.size > MAX_IN_MEMORY_READ_BYTES} onClick={() => v.readText(r.id)}>
              {v.reading.has(r.id) ? "Reading text…" : r.ocrText !== undefined ? "Read again" : "Read text"}
            </Button>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">Read on this device only, so you can search for it. The image is never sent anywhere to do this.{r.file.size > MAX_IN_MEMORY_READ_BYTES && " OCR supports files up to 256 MB; your original remains available to download or export."}</p>
          {r.ocrText
            ? <pre className="mt-2 max-h-80 overflow-auto whitespace-pre-wrap rounded-md border bg-card p-3 text-sm">{r.ocrText}</pre>
            : r.ocrText === "" && <p className="mt-2 text-sm text-muted-foreground">No readable text was found.</p>}
        </section>
      )}

      {(r.kind === "audio" || r.kind === "video") && (
        <section className="mt-6">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="mr-auto text-lg">What was said</h2>
            <Button
              size="sm"
              variant="secondary"
              disabled={v.reading.has(r.id) || r.file.size > MAX_IN_MEMORY_READ_BYTES}
              onClick={() => v.readText(r.id).catch((e) => toast.error(`Couldn't transcribe this recording: ${e instanceof Error ? e.message : String(e)}. You can import a transcript instead.`))}
            >
              {v.reading.has(r.id) ? transcribeLabel(v.transcribing.get(r.id)) : r.transcript !== undefined ? "Transcribe again" : "Transcribe"}
            </Button>
            <label className="inline-flex h-8 cursor-pointer items-center rounded-md border px-3 text-xs font-medium hover:bg-accent">
              Import transcript
              <input
                type="file"
                accept=".vtt,.srt,.txt,text/vtt,text/plain"
                className="sr-only"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (!f) return;
                  const t = parseTranscript(await f.text());
                  if (!t) return void toast.error("No transcript lines were found in that file.");
                  if (r.transcript && !confirm("Replace the current transcript with the imported one?")) return;
                  try {
                    const backedUp = await v.setTranscript(r.id, t);
                    if (backedUp) toast.success("Transcript saved and accepted by a Nostr relay.");
                    else toast.info("Transcript saved on this device. Nostr backup is pending; it will retry while unlocked and online.");
                  } catch (error) { toast.error(`Couldn't save transcript: ${error instanceof Error ? error.message : String(error)}`); }
                }}
              />
            </label>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            Import a transcript (.vtt, .srt or timestamped .txt, with speaker names) from Teams, Zoom or another tool. Or transcribe on this device only, so you can search for what was said. The recording is never sent anywhere to do this.
            {r.transcript === undefined && " The first time, your browser downloads a speech model (about 40 MB) and keeps it for offline use."}
            {r.file.size > MAX_IN_MEMORY_READ_BYTES && " Transcription supports files up to 256 MB; your original remains available to download or export."}
          </p>
          {r.transcript
            ? <pre className="mt-2 max-h-96 overflow-auto whitespace-pre-wrap rounded-md border bg-card p-3 text-sm">{r.transcript}</pre>
            : r.transcript === "" && <p className="mt-2 text-sm text-muted-foreground">No speech was found.</p>}
          {r.transcript !== undefined && (
            <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <span>{v.syncing.has(r.id) ? "Backing up transcript…" : transcriptNeedsBackup(r) ? "Transcript saved on this device · Nostr backup pending" : "Transcript backed up to Nostr"}</span>
              <Button size="sm" variant="secondary" disabled={v.syncing.has(r.id)} onClick={async () => {
                const accepted = await v.backupTranscript(r.id);
                if (accepted) toast.success("Transcript accepted by a Nostr relay.");
                else toast.info("Transcript backup is pending. Keep the vault unlocked and online to retry.");
              }}><RefreshCw className="h-4 w-4" /> Back up transcript</Button>
            </div>
          )}
        </section>
      )}

      {r.notes && (
        <section className="mt-6">
          <h2 className="text-lg">In my words</h2>
          <p className="mt-2 whitespace-pre-wrap text-sm">{r.notes}</p>
        </section>
      )}

      <CasePicker id={r.id} current={r.cases ?? []} />

      <section className="mt-8 rounded-md border p-4">
        <h2 className="text-lg">Proof</h2>
        <div className="mt-3 flex items-center gap-2 text-sm">
          {verified ? (
            <><BadgeCheck className="h-4 w-4 text-success" /> Verified unchanged since {new Date(r.createdAt).toLocaleString()}</>
          ) : verified === false ? (
            <><TriangleAlert className="h-4 w-4 text-destructive" /> Original could not be verified on this device</>
          ) : null}
        </div>
        <dl className="mt-4 space-y-3 text-sm">
          <div><dt className="text-muted-foreground">Fingerprint (SHA-256)</dt><dd className="hash">{r.sha256}</dd></div>
          <div>
            <dt className="text-muted-foreground">OpenTimestamps</dt>
            <dd className={r.otsVerification ? "text-success" : ""}>{timestampLabel(r)}</dd>
            {r.otsVerification && <dd className="mt-1 text-sm">Block time: {new Date(r.otsVerification.blockTime).toLocaleString()} · checked {new Date(r.otsVerification.verifiedAt).toLocaleString()}<br /><span className="hash">{r.otsVerification.blockHash}</span></dd>}
            {r.otsCheck && <dd className="mt-1 text-xs text-muted-foreground">Last attempt: {new Date(r.otsCheck.at).toLocaleString()}</dd>}
            <dd className="mt-2">
              <Button size="sm" variant="secondary" disabled={v.checkingTimestamps.has(r.id)} onClick={() => v.checkTimestamps([r.id])}>
                <RefreshCw className={`h-4 w-4 ${v.checkingTimestamps.has(r.id) ? "motion-safe:animate-spin" : ""}`} /> {v.checkingTimestamps.has(r.id) ? "Checking…" : "Check now"}
              </Button>
            </dd>
            <dd className="mt-2 text-xs text-muted-foreground">Checking contacts OpenTimestamps, Blockstream and mempool.space; they see your connection, never your evidence. A confirmation proves the file existed by the block’s time, not the incident date. Verification checks the proof on this device against matching block data from two services, not a full Bitcoin node. You can also download the original and proof to recheck at opentimestamps.org.</dd>
          </div>
          <div><dt className="text-muted-foreground">Signed record</dt><dd className="hash">{signed ? signed.id : "Not yet published"}</dd></div>
          <div><dt className="text-muted-foreground">Encrypted copies</dt><dd>{r.file.servers.length} file servers · {r.relays?.length ?? 0} relays</dd></div>
        </dl>
      </section>

      <div className="mt-6 flex flex-wrap gap-2">
        <Button variant="secondary" disabled={!file} onClick={() => file && download(safeName(r), file, r.file.type)}>
          <Download className="h-4 w-4" /> Original
        </Button>
        {r.otsB64 && (
          <Button variant="secondary" onClick={() => { if (r.otsB64) download(safeName(r) + ".ots", fromB64(r.otsB64), "application/octet-stream"); }}>
            <Download className="h-4 w-4" /> Timestamp proof
          </Button>
        )}
        <Button variant="secondary" disabled={v.syncing.has(r.id)} onClick={() => v.resync(r.id).then(() => toast.success("Backup retried"))}>
          <RefreshCw className="h-4 w-4" /> Retry backup
        </Button>
        <DeleteReceipt receipt={r} />
      </div>
    </main>
  );
}
