import { useEffect, useRef, useState, type FormEvent } from "react";
import { Search } from "lucide-react";
import { toast } from "sonner";
import { useVault } from "@/lib/receipts/vault";
import { NOTES_ICON, NOTES_TITLE, isDoubleTap, useLook } from "@/lib/receipts/disguise";

const NOTES = [
  { title: "Groceries", body: "Oat milk\nEggs\nSpinach\nCoffee beans\nDish soap", when: "Today" },
  { title: "Weekend", body: "Call mom Sunday\nReturn library books\nOil change?", when: "Yesterday" },
  { title: "Gift ideas", body: "Scarf for Jen\nPuzzle book\nCandle (cedar)", when: "Last week" },
];

/** Locked screen that looks like a plain notes app. Typing the passcode into search opens the vault. */
export function NotesDisguise() {
  const { unlock } = useVault();
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(0);
  const [empty, setEmpty] = useState(false);
  const [busy, setBusy] = useState(false);
  const note = NOTES[open] ?? NOTES[0]!;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!q || busy) return;
    setBusy(true);
    const ok = await unlock(q).catch(() => false);
    setBusy(false);
    if (!ok) {
      setEmpty(true);
      setQ("");
    }
  }

  return (
    <main className="notes-disguise grid min-h-screen grid-cols-1 sm:grid-cols-[260px_minmax(0,1fr)]">
      <aside className="border-b p-3 sm:border-b-0 sm:border-r">
        <form onSubmit={submit} className="relative">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 opacity-50" />
          <input
            type="password"
            autoComplete="off"
            aria-label="Search notes"
            placeholder="Search"
            className="h-9 w-full rounded-md border bg-transparent pl-8 pr-2 text-sm outline-hidden"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setEmpty(false);
            }}
          />
        </form>
        {empty && <p className="px-1 pt-2 text-xs opacity-60">No matching notes</p>}
        <ul className="mt-3 space-y-1">
          {NOTES.map((n, i) => (
            <li key={n.title}>
              <button
                type="button"
                onClick={() => setOpen(i)}
                className={`w-full rounded-md px-3 py-2 text-left ${i === open ? "notes-active" : ""}`}
              >
                <p className="truncate text-sm font-semibold">{n.title}</p>
                <p className="truncate text-xs opacity-60">{n.when} · {n.body.split("\n")[0]}</p>
              </button>
            </li>
          ))}
        </ul>
      </aside>
      <article className="p-6">
        <p className="text-xs opacity-50">{note.when}</p>
        <h1 className="mt-1 font-sans text-2xl font-semibold">{note.title}</h1>
        <p className="mt-4 whitespace-pre-wrap text-base leading-7">{note.body}</p>
      </article>
    </main>
  );
}

/** Keeps the tab camouflaged while the disguise is on, and wires the double-Escape panic shortcut. */
export function DisguiseEffects() {
  const look = useLook();
  const { status, quickHide } = useVault();
  const last = useRef(0);

  useEffect(() => {
    if (look !== "notes") return;
    const icons = () => [...document.querySelectorAll<HTMLLinkElement>('link[rel="icon"], link[rel="apple-touch-icon"]')];
    for (const l of icons()) if (!l.dataset["real"]) l.dataset["real"] = l.href;
    const apply = () => {
      if (document.title !== NOTES_TITLE) document.title = NOTES_TITLE;
      for (const l of icons()) {
        if (!l.dataset["real"]) l.dataset["real"] = l.href;
        if (l.getAttribute("href") !== NOTES_ICON) l.setAttribute("href", NOTES_ICON);
      }
    };
    apply();
    const mo = new MutationObserver(apply);
    mo.observe(document.head, { subtree: true, childList: true, characterData: true, attributes: true });
    return () => {
      mo.disconnect();
      for (const l of icons()) if (l.dataset["real"]) l.setAttribute("href", l.dataset["real"]);
      document.title = "Receipts";
    };
  }, [look]);

  useEffect(() => {
    // Leftover notifications would give the app away on the locked screen.
    if (status === "locked") toast.dismiss();
    if (status !== "unlocked") return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      const now = Date.now();
      if (isDoubleTap(last.current, now)) {
        last.current = 0;
        quickHide();
      } else last.current = now;
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [status, quickHide]);

  return null;
}
