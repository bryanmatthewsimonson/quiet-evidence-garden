import { useState } from "react";
import { Download, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { useVault } from "@/lib/receipts/vault";
import type { Receipt } from "@/lib/receipts/types";
import { unconfirmedCount } from "@/lib/receipts/timestamps";
import { exportPacket } from "@/lib/receipts/export";

export function DossierExport({ items, caseName, label, className }: { items: Receipt[]; caseName?: string; label: string; className?: string }) {
  const v = useVault();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(false);
  const count = unconfirmedCount(items);
  const active = checking || items.some((r) => v.checkingTimestamps.has(r.id));
  async function download() {
    setBusy(true);
    try {
      const { missing } = await exportPacket(items, v.npub, v.getFileBlob, caseName);
      if (missing) toast.warning(`Dossier downloaded, but ${missing} original file(s) couldn't be loaded`);
      else toast.success("Evidence dossier (.zip) downloaded");
      setOpen(false);
    } catch { toast.error("Couldn't export this dossier. Please try again."); }
    finally { setBusy(false); }
  }
  return <>
    <Button {...(className ? { className } : {})} variant="secondary" onClick={() => setOpen(true)} disabled={!items.length}>
      <Download className="h-4 w-4" /> {label}
    </Button>
    <Dialog open={open} onOpenChange={(value) => { if (!busy) setOpen(value); }}>
      <DialogContent className="max-w-[calc(100%-2rem)] sm:max-w-lg">
        <DialogTitle>Before you export</DialogTitle>
        <DialogDescription>{count ? `${count} of ${items.length} items aren't verified in Bitcoin yet.` : `All ${items.length} items have verified Bitcoin proofs.`}</DialogDescription>
        <p className="text-sm text-muted-foreground">You can export now, including any pending proofs. The report distinguishes confirmed timestamps from unverified submissions. A timestamp proves existence by the block’s time, not when an incident happened.</p>
        <p className="text-xs text-muted-foreground">Checking contacts OpenTimestamps calendars, Blockstream and mempool.space. They see your connection and proof commitments or block numbers, never your evidence. Bitcoin verification relies on those block services, not a full Bitcoin node.</p>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" disabled={active || busy} onClick={async () => {
            setChecking(true);
            try { await v.checkTimestamps(items.map((r) => r.id)); }
            finally { setChecking(false); }
          }}><RefreshCw className={`h-4 w-4 ${active ? "motion-safe:animate-spin" : ""}`} />{active ? "Checking…" : "Check now"}</Button>
          <Button disabled={busy || active} onClick={download}><Download className="h-4 w-4" />{busy ? "Preparing…" : count ? "Export anyway (.zip)" : "Export dossier (.zip)"}</Button>
        </div>
      </DialogContent>
    </Dialog>
  </>;
}