import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { CalendarDays, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { localDateInput } from "@/lib/receipts/dates";
import { useVault } from "@/lib/receipts/vault";
import type { Receipt } from "@/lib/receipts/types";

export function DateEditor({ receipt }: { receipt: Receipt }) {
  const vault = useVault();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  return <>
    <Button size="sm" variant="ghost" className="mt-2" onClick={() => { setValue(localDateInput(receipt.incidentAt)); setOpen(true); }}>
      <CalendarDays className="h-4 w-4" /> Edit date
    </Button>
    <Dialog open={open} onOpenChange={(next) => { if (!busy) setOpen(next); }}>
      <DialogContent>
        <DialogTitle>Edit incident date</DialogTitle>
        <DialogDescription>The original file, its fingerprint, and its proof dates stay unchanged.</DialogDescription>
        <form className="space-y-4" onSubmit={async (event) => {
          event.preventDefault();
          setBusy(true);
          try { await vault.setIncidentDate(receipt.id, new Date(value).getTime()); setOpen(false); toast.success("Date saved. Encrypted backup requested; check the backup status."); }
          catch (error) { toast.error(error instanceof Error ? error.message : "Couldn't save the date."); }
          finally { setBusy(false); }
        }}>
          <div className="space-y-2"><Label htmlFor="incident-date">Incident date and time</Label><Input id="incident-date" type="datetime-local" required value={value} onChange={(event) => setValue(event.target.value)} /></div>
          <div className="flex justify-end gap-2"><Button type="button" variant="secondary" disabled={busy} onClick={() => setOpen(false)}>Cancel</Button><Button type="submit" disabled={busy}>{busy ? "Saving…" : "Save date"}</Button></div>
        </form>
      </DialogContent>
    </Dialog>
  </>;
}

export function DeleteReceipt({ receipt }: { receipt: Receipt }) {
  const vault = useVault();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  async function remove(remote: boolean) {
    setBusy(true);
    try {
      if (remote) {
        const result = await vault.deleteFromRelays(receipt.id);
        toast.success(`Deletion marker accepted by ${result.markerRelays.length} relay(s); ${result.acceptedRequests} deletion request acceptance(s).${result.legacyEvents ? ` ${result.legacyEvents} older backup(s) cannot be removed, but will be skipped during restore.` : ""} Erasure is not guaranteed.`, { duration: 12000 });
      } else { await vault.deleteReceipt(receipt.id); toast.success("Removed from this device only. Relay backups can still restore it."); }
      setOpen(false);
      await navigate({ to: "/" });
    } catch (error) { toast.error(error instanceof Error ? error.message : "Couldn't delete this receipt."); }
    finally { setBusy(false); }
  }
  return <>
    <Button variant="ghost" className="ml-auto text-destructive" onClick={() => setOpen(true)}><Trash2 className="h-4 w-4" /> Delete</Button>
    <Dialog open={open} onOpenChange={(next) => { if (!busy) setOpen(next); }}>
      <DialogContent>
        <DialogTitle>Delete receipt?</DialogTitle>
        <DialogDescription>“{receipt.title}”</DialogDescription>
        <p className="text-sm">Deleting from this device only leaves relay backups available to restore.</p>
        <p className="text-sm">Requesting relay deletion also saves an encrypted deletion marker so Receipts skips this item during restore. Relays may ignore requests or retain copies. Older backups cannot be physically removed because their temporary signing keys were not kept. Encrypted files on Blossom servers are not deleted.</p>
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="secondary" disabled={busy} onClick={() => remove(false)}>This device only</Button>
          <Button variant="destructive" disabled={busy || vault.syncing.has(receipt.id)} onClick={() => remove(true)}>{busy ? "Deleting…" : "Request relay deletion"}</Button>
        </div>
        {vault.syncing.has(receipt.id) && <p className="text-sm text-muted-foreground">Wait for the current backup to finish before requesting relay deletion.</p>}
      </DialogContent>
    </Dialog>
  </>;
}