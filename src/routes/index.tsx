import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { Search } from "lucide-react";
import { KIND_ICON } from "@/components/receipts/kind-icons";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { useVault } from "@/lib/receipts/vault";
import { CATEGORIES } from "@/lib/receipts/types";
import { DossierExport } from "@/components/receipts/DossierExport";
import { TimestampBadge } from "@/components/receipts/TimestampBadge";
import { timestampStatus } from "@/lib/receipts/timestamps";
import { snippet } from "@/lib/receipts/ocr";
import { SyncBadge } from "@/components/receipts/SyncBadge";
import { DonateFooter } from "@/components/receipts/Donate";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { name: "robots", content: "index, follow" },
      { title: "Receipts — private evidence locker" },
      { name: "description", content: "Privately save and search evidence of abuse: messages, emails, screenshots, audio and video." },
      { property: "og:title", content: "Receipts — private evidence locker" },
      { property: "og:description", content: "Encrypted, timestamped, tamper-evident evidence backup on Nostr." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Library,
});


function Library() {
  const v = useVault();
  const [q, setQ] = useState("");
  const [cat, setCat] = useState<string>("all");
  const [person, setPerson] = useState<string>("all");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [timestampFilter, setTimestampFilter] = useState("all");

  const people = useMemo(
    () => [...new Set(v.receipts.flatMap((r) => r.people))].sort(),
    [v.receipts],
  );

  const list = useMemo(() => {
    const hits = v.search(q);
    const order = hits ? new Map(hits.map((id, i) => [id, i])) : null;
    return v.receipts
      .filter((r) => (order ? order.has(r.id) : true))
      .filter((r) => cat === "all" || r.category === cat)
      .filter((r) => person === "all" || r.people.includes(person))
      .filter((r) => timestampFilter === "all" || (timestampFilter === "confirmed" ? timestampStatus(r) === "confirmed" : timestampStatus(r) !== "confirmed"));
  }, [v, q, cat, person, timestampFilter]);

  const byMonth = useMemo(() => {
    const m = new Map<string, typeof list>();
    for (const r of list) {
      const k = new Date(r.incidentAt).toLocaleDateString(undefined, { year: "numeric", month: "long" });
      m.set(k, [...(m.get(k) ?? []), r]);
    }
    return [...m.entries()];
  }, [list]);

  function toggle(id: string) {
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  }

  if (v.receipts.length === 0)
    return (
      <main className="mx-auto max-w-xl px-5 py-20 text-center">
        <h1 className="text-4xl">Nothing saved yet</h1>
        <p className="mt-3 text-muted-foreground">
          Save it the moment it happens — even small things. Patterns are what make a case.
        </p>
        <Button asChild className="mt-8">
          <Link to="/new">Add your first receipt</Link>
        </Button>
        <DonateFooter className="text-left" />
      </main>
    );

  return (
    <main className="mx-auto max-w-5xl px-4 py-8">
      <div className="flex flex-wrap gap-3">
        <div className="relative min-w-0 basis-full">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input className="pl-9" placeholder="Search everything — words, names, notes, text in screenshots, words said in recordings…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <select className="h-9 rounded-md border bg-card px-3 text-sm" value={cat} onChange={(e) => setCat(e.target.value)}>
          <option value="all">All categories</option>
          {CATEGORIES.map((c) => (
            <option key={c.value} value={c.value}>{c.label}</option>
          ))}
        </select>
        <select className="h-9 rounded-md border bg-card px-3 text-sm" value={person} onChange={(e) => setPerson(e.target.value)}>
          <option value="all">Everyone</option>
          {people.map((p) => (
            <option key={p} value={p}>{p}</option>
          ))}
        </select>
      </div>

      <div className="mt-3">
        <select aria-label="Timestamp status" className="h-9 rounded-md border bg-card px-3 text-sm" value={timestampFilter} onChange={(e) => setTimestampFilter(e.target.value)}>
          <option value="all">All timestamp statuses</option>
          <option value="confirmed">Confirmed in Bitcoin</option>
          <option value="unconfirmed">Not confirmed yet</option>
        </select>
      </div>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm text-muted-foreground">
        <span>{list.length} of {v.receipts.length} receipts</span>
        {selected.size > 0 && (
          <DossierExport items={v.receipts.filter((r) => selected.has(r.id))} label={`Export ${selected.size} as evidence dossier (.zip)`} />
        )}
      </div>

      <div className="mt-6 space-y-10">
        {byMonth.map(([month, items]) => (
          <section key={month}>
            <h2 className="mb-3 text-lg text-seal">{month}</h2>
            <ol className="space-y-2 border-l pl-4">
              {items.map((r) => {
                const Icon = KIND_ICON[r.kind];
                const found = q.trim() && r.ocrText ? snippet(r.ocrText, q) : null;
                const said = q.trim() && r.transcript ? snippet(r.transcript, q) : null;
                return (
                  <li key={r.id} className="flex items-start gap-3 rounded-md border bg-card p-3 transition-colors hover:bg-accent">
                    <Checkbox className="mt-1" checked={selected.has(r.id)} onCheckedChange={() => toggle(r.id)} aria-label="Select for export" />
                    <Link to="/r/$id" params={{ id: r.id }} className="flex min-w-0 flex-1 items-start gap-3">
                      <Icon className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium">{r.title}</p>
                        <p className="truncate text-xs text-muted-foreground">
                          {new Date(r.incidentAt).toLocaleString()} · {CATEGORIES.find((c) => c.value === r.category)?.label}
                          {r.people.length > 0 && ` · ${r.people.join(", ")}`}
                        </p>
                        <TimestampBadge r={r} />
                        {found && <p className="mt-1 line-clamp-2 text-xs"><span className="text-seal">Text in image:</span> {found}</p>}
                        {said && <p className="mt-1 line-clamp-2 text-xs"><span className="text-seal">Said in recording:</span> {said}</p>}
                      </div>
                      <SyncBadge r={r} syncing={v.syncing.has(r.id)} />
                    </Link>
                  </li>
                );
              })}
            </ol>
          </section>
        ))}
      </div>

      <DonateFooter />
    </main>
  );
}
