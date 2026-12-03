import { createFileRoute, Link } from "@tanstack/react-router";
import { FolderOpen } from "lucide-react";
import { useVault } from "@/lib/receipts/vault";
import { listCases } from "@/lib/receipts/cases";

export const Route = createFileRoute("/cases/")({
  head: () => ({
    meta: [
      { title: "Cases — Receipts" },
      { name: "description", content: "Group receipts into cases and see each one as a timeline." },
      { property: "og:title", content: "Cases — Receipts" },
      { property: "og:description", content: "Incident timelines and case files built from your receipts." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: CasesPage,
});

const day = (t: number) => new Date(t).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });

function CasesPage() {
  const v = useVault();
  const cases = listCases(v.receipts);
  return (
    <main className="mx-auto max-w-3xl px-4 py-8">
      <h1 className="text-3xl">Cases</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        A case groups related receipts — one manager, one complaint, one custody matter — into a single timeline you can hand over.
        Add a receipt to a case from its page.
      </p>
      {cases.length === 0 ? (
        <div className="mt-10 rounded-md border p-6 text-center">
          <FolderOpen className="mx-auto h-6 w-6 text-seal" />
          <p className="mt-3 font-medium">No cases yet</p>
          <p className="mt-1 text-sm text-muted-foreground">Open any receipt and use "Add to case" to start one.</p>
          <Link to="/" className="mt-4 inline-block text-sm text-seal underline">Go to my receipts</Link>
        </div>
      ) : (
        <ul className="mt-6 space-y-2">
          {cases.map((c) => (
            <li key={c.name}>
              <Link to="/cases/$name" params={{ name: c.name }} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-md border bg-card p-4 transition-colors hover:bg-accent">
                <div className="min-w-0">
                  <p className="truncate font-medium">{c.name}</p>
                  <p className="truncate text-xs text-muted-foreground">{day(c.first)} – {day(c.last)}</p>
                </div>
                <span className="shrink-0 text-sm text-seal">{c.count} {c.count === 1 ? "receipt" : "receipts"}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
