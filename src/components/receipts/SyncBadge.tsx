import { CloudOff, Loader2, ShieldCheck } from "lucide-react";
import type { Receipt } from "@/lib/receipts/types";
import { backupStatus } from "@/lib/receipts/backup";

export function SyncBadge({ r, syncing }: { r: Receipt; syncing: boolean }) {
  if (syncing)
    return (
      <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
        <Loader2 className="h-3 w-3 animate-spin" /> Backing up
      </span>
    );
  const status = backupStatus(r);
  return status === "complete" ? (
    <span className="inline-flex items-center gap-1 text-xs text-success">
      <ShieldCheck className="h-3 w-3" /> Backed up
    </span>
  ) : (
    <span className="inline-flex items-center gap-1 text-xs text-seal">
      <CloudOff className="h-3 w-3" /> {status === "file" ? "File backed up · relay unconfirmed" : status === "record" ? "Record backed up · file unconfirmed" : "Only on this device"}
    </span>
  );
}
