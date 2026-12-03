import { BadgeCheck, Clock3, TriangleAlert } from "lucide-react";
import { timestampStatus, timestampLabel } from "@/lib/receipts/timestamps";
import type { Receipt } from "@/lib/receipts/types";

export function TimestampBadge({ r }: { r: Receipt }) {
  const status = timestampStatus(r);
  const Icon = status === "confirmed" ? BadgeCheck : status === "error" || status === "offline" ? TriangleAlert : Clock3;
  return <span className={`mt-1 inline-flex items-center gap-1 text-xs ${status === "confirmed" ? "text-success" : "text-muted-foreground"}`} title={timestampLabel(r)}>
    <Icon className="h-3 w-3 shrink-0" /> {status === "confirmed" ? "Confirmed in Bitcoin" : timestampLabel(r)}
  </span>;
}