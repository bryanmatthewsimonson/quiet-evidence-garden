import { useState, type FormEvent } from "react";
import { Link } from "@tanstack/react-router";
import { Plus, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useVault } from "@/lib/receipts/vault";
import { listCases, normalizeCase } from "@/lib/receipts/cases";

export function CasePicker({ id, current }: { id: string; current: string[] }) {
  const v = useVault();
  const [name, setName] = useState("");
  const others = listCases(v.receipts).map((c) => c.name).filter((n) => !current.includes(n));

  async function save(next: string[]) {
    try {
      await v.setCases(id, next);
    } catch {
      toast.error("Couldn't update cases");
    }
  }

  function add(e: FormEvent) {
    e.preventDefault();
    const n = normalizeCase(name);
    if (!n) return;
    setName("");
    void save([...current, n]);
  }

  return (
    <section className="mt-6">
      <h2 className="text-lg">Cases</h2>
      <div className="mt-2 flex flex-wrap gap-2">
        {current.length === 0 && <p className="text-sm text-muted-foreground">Not in any case yet.</p>}
        {current.map((c) => (
          <span key={c} className="inline-flex items-center gap-1 rounded-full border border-seal/50 px-3 py-1 text-sm">
            <Link to="/cases/$name" params={{ name: c }} className="text-seal">{c}</Link>
            <button type="button" aria-label={`Remove from ${c}`} onClick={() => void save(current.filter((x) => x !== c))}>
              <X className="h-3.5 w-3.5" />
            </button>
          </span>
        ))}
      </div>
      <form onSubmit={add} className="mt-3 flex gap-2">
        <Input list="case-names" placeholder="Case name, e.g. Manager – retaliation" value={name} onChange={(e) => setName(e.target.value)} aria-label="Case name" />
        <datalist id="case-names">{others.map((o) => <option key={o} value={o} />)}</datalist>
        <Button type="submit" variant="secondary"><Plus className="h-4 w-4" /> Add to case</Button>
      </form>
    </section>
  );
}
