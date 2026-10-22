import { CloudOff, Loader2, ShieldCheck } from "lucide-react";
import type { Receipt } from "@/lib/receipts/types";

export function SyncBadge({ r, syncing }: { r: Receipt; syncing: boolean }) {
  if (syncing)
    return (
      <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
        <Loader2 className="h-3 w-3 animate-spin" /> Backing up
      </span>
    );
  const ok = r.file.servers.length > 0 && (r.relays?.length ?? 0) > 0;
  return ok ? (
    <span className="inline-flex items-center gap-1 text-xs text-success">
      <ShieldCheck className="h-3 w-3" /> Backed up
    </span>
  ) : (
    <span className="inline-flex items-center gap-1 text-xs text-seal">
      <CloudOff className="h-3 w-3" /> Only on this device
    </span>
  );
}
