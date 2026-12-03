import type { Receipt } from "./types";

const DAY = 86_400_000;

export function normalizeCase(name: string) {
  return name.trim().replace(/\s+/g, " ");
}

export interface CaseSummary {
  name: string;
  count: number;
  first: number;
  last: number;
}

/** Every case named on any receipt, most recently active first. */
export function listCases(receipts: Receipt[]): CaseSummary[] {
  const m = new Map<string, CaseSummary>();
  for (const r of receipts)
    for (const name of r.cases ?? []) {
      const c = m.get(name);
      if (!c) m.set(name, { name, count: 1, first: r.incidentAt, last: r.incidentAt });
      else {
        c.count++;
        c.first = Math.min(c.first, r.incidentAt);
        c.last = Math.max(c.last, r.incidentAt);
      }
    }
  return [...m.values()].sort((a, b) => b.last - a.last);
}

export interface TimelineEntry {
  receipt: Receipt;
  /** Whole days since the previous incident in this case; null for the first. */
  daysSincePrevious: number | null;
}

export interface CaseTimeline {
  entries: TimelineEntry[];
  people: { name: string; count: number }[];
  spanDays: number;
  /** Incidents in the most recent 30 days of the case vs the 30 days before that. */
  recent30: number;
  prior30: number;
}

/** Oldest-first timeline of one case, with gaps between incidents and who appears most. */
export function buildTimeline(receipts: Receipt[], name: string): CaseTimeline {
  const items = receipts.filter((r) => r.cases?.includes(name)).sort((a, b) => a.incidentAt - b.incidentAt);
  const entries = items.map((receipt, i) => {
    const prev = items[i - 1];
    return { receipt, daysSincePrevious: prev ? Math.floor((receipt.incidentAt - prev.incidentAt) / DAY) : null };
  });
  const counts = new Map<string, number>();
  for (const r of items) for (const p of r.people) counts.set(p, (counts.get(p) ?? 0) + 1);
  const people = [...counts.entries()].map(([n, count]) => ({ name: n, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  const first = items[0]?.incidentAt ?? 0;
  const last = items[items.length - 1]?.incidentAt ?? 0;
  const recent30 = items.filter((r) => r.incidentAt > last - 30 * DAY).length;
  const prior30 = items.filter((r) => r.incidentAt <= last - 30 * DAY && r.incidentAt > last - 60 * DAY).length;
  return { entries, people, spanDays: items.length ? Math.floor((last - first) / DAY) : 0, recent30, prior30 };
}
