import type { Receipt } from "./types";

/** Both import and speech recognition use the same encrypted revision. */
export function withTranscript(r: Receipt, transcript: string, now = Date.now()): Receipt {
  return { ...r, transcript, transcriptUpdatedAt: Math.max(now, (r.transcriptUpdatedAt ?? 0) + 1) };
}

export function transcriptNeedsBackup(r: Receipt): boolean {
  return r.transcript !== undefined && (r.transcriptSyncedAt !== (r.transcriptUpdatedAt ?? 0) || !r.transcriptReadBack);
}

/** Only acknowledge the exact revision accepted by a relay, not a later local edit. */
export function acknowledgeTranscript(current: Receipt, published: Receipt, relays: string[]): Receipt {
  if (!relays.length || published.transcript === undefined || current.transcript !== published.transcript ||
      current.transcriptUpdatedAt !== published.transcriptUpdatedAt) return current;
  return { ...current, transcriptSyncedAt: published.transcriptUpdatedAt ?? 0, transcriptReadBack: true };
}

function eventTime(r: Receipt): number {
  try { return r.signedEvent ? Number((JSON.parse(r.signedEvent) as { created_at: number }).created_at) * 1000 : 0; }
  catch { return 0; }
}

/** Merge transcript revisions independently of incident-date/proof revisions. */
export function mergeTranscript(local: Receipt, remote: Receipt, confirmed = false): Receipt {
  if (remote.transcript === undefined) return local;
  const localRevision = local.transcriptUpdatedAt ?? 0;
  const remoteRevision = remote.transcriptUpdatedAt ?? 0;
  const takeRemote = local.transcript === undefined || remoteRevision > localRevision ||
    (remoteRevision === localRevision && !transcriptNeedsBackup(local) && eventTime(remote) > eventTime(local));
  if (!takeRemote) return local;
  const { transcriptSyncedAt: _old, transcriptReadBack: _read, transcriptUpdatedAt: _revision, ...rest } = local;
  return {
    ...rest, transcript: remote.transcript,
    ...(remote.transcriptUpdatedAt !== undefined ? { transcriptUpdatedAt: remote.transcriptUpdatedAt } : {}),
    ...(confirmed ? { transcriptSyncedAt: remoteRevision, transcriptReadBack: true } : {}),
  };
}