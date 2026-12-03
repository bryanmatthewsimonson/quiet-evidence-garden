import type { Receipt } from "./types";

/** File storage and relay metadata are independent confirmations. */
export function backupStatus(r: Receipt): "complete" | "file" | "record" | "local" {
  const file = r.file.servers.length > 0;
  const record = (r.relays?.length ?? 0) > 0;
  if (file && record) return "complete";
  if (file) return "file";
  if (record) return "record";
  return "local";
}