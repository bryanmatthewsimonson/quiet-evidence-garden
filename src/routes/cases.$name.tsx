import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { useVault } from "@/lib/receipts/vault";
import { CATEGORIES } from "@/lib/receipts/types";
import { buildTimeline } from "@/lib/receipts/cases";
import { DossierExport } from "@/components/receipts/DossierExport";
import { TimestampBadge } from "@/components/receipts/TimestampBadge";
import { KIND_ICON } from "@/components/receipts/kind-icons";

export const Route = createFileRoute("/cases/$name")({
  head: () => ({
    meta: [
      { title: "Case timeline — Receipts" },
      { name: "description", content: "A case's incidents in order, with gaps, people involved and a one-file export." },
      { property: "og:title", content: "Case timeline — Receipts" },
      { property: "og:description", content: "Incident timeline and case export." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: CasePage,
});

function CasePage() {
  const { name } = Route.useParams();
  const v = useVault();
  const t = buildTimeline(v.receipts, name);
  const trend =
    t.entries.length < 3 ? null : t.recent30 > t.prior30 ? "More incidents in the latest 30 days than the 30 before" : t.recent30 < t.prior30 ? "Fewer incidents in the latest 30 days than the 30 before" : "About as many incidents in the latest 30 days as the 30 before";

  return (
    <main className="mx-auto max-w-3xl px-4 py-8">
      <Link to="/cases" className="inline-flex items-center gap-1 text-sm text-muted-foreground">
        <ArrowLeft className="h-4 w-4" /> All cases
      </Link>
      <h1 className="mt-3 break-words text-3xl">{name}</h1>
      {t.entries.length === 0 ? (
        <p className="mt-6 text-muted-foreground">No receipts are in this case any more.</p>
      ) : (
        <>
          <div className="mt-4 grid grid-cols-3 gap-2 text-center">
            <div className="rounded-md border p-3"><p className="text-2xl text-seal">{t.entries.length}</p><p className="text-xs text-muted-foreground">incidents</p></div>
            <div className="rounded-md border p-3"><p className="text-2xl text-seal">{t.spanDays}</p><p className="text-xs text-muted-foreground">days covered</p></div>
            <div className="rounded-md border p-3"><p className="text-2xl text-seal">{t.people.length}</p><p className="text-xs text-muted-foreground">people named</p></div>
          </div>
          {trend && <p className="mt-3 text-sm">{trend} ({t.recent30} vs {t.prior30}).</p>}
          {t.people.length > 0 && (
            <p className="mt-2 text-sm text-muted-foreground">
              Most named: {t.people.slice(0, 5).map((p) => `${p.name} (${p.count})`).join(", ")}
            </p>
          )}
          <DossierExport className="mt-4" items={t.entries.map((e) => e.receipt)} caseName={name} label="Export case dossier (.zip)" />

          <h2 className="mt-8 text-lg">Timeline</h2>
          <ol className="mt-3 border-l pl-4">
            {t.entries.map(({ receipt: r, daysSincePrevious }) => {
              const Icon = KIND_ICON[r.kind];
              return (
                <li key={r.id} className="relative pb-5">
                  {daysSincePrevious !== null && (
                    <p className="mb-2 text-xs text-muted-foreground">
                      {daysSincePrevious === 0 ? "Same day" : `${daysSincePrevious} ${daysSincePrevious === 1 ? "day" : "days"} later`}
                    </p>
                  )}
                  <span className="absolute -left-[21px] top-1 h-2.5 w-2.5 rounded-full bg-seal" aria-hidden />
                  <Link to="/r/$id" params={{ id: r.id }} className="block rounded-md border bg-card p-3 transition-colors hover:bg-accent">
                    <p className="text-xs text-seal">{new Date(r.incidentAt).toLocaleString()}</p>
                    <p className="mt-1 flex items-center gap-2 font-medium">
                      <Icon className="h-4 w-4 shrink-0 text-muted-foreground" />
                      <span className="min-w-0 truncate">{r.title}</span>
                    </p>
                    <p className="mt-1 truncate text-xs text-muted-foreground">
                      {CATEGORIES.find((c) => c.value === r.category)?.label}
                      {r.people.length > 0 && ` · ${r.people.join(", ")}`}
                    </p>
                    <TimestampBadge r={r} />
                    {r.notes && <p className="mt-2 line-clamp-2 text-sm">{r.notes}</p>}
                  </Link>
                </li>
              );
            })}
          </ol>
        </>
      )}
    </main>
  );
}
