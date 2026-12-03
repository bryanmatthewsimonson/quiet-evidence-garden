import { BrandMark } from "./BrandMark";
import { useState, type ReactNode } from "react";
import { Lock, KeyRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { useVault } from "@/lib/receipts/vault";
import { useLook } from "@/lib/receipts/disguise";
import { NotesDisguise } from "./Disguise";

export function Gate({ children }: { children: ReactNode }) {
  const v = useVault();
  const [backupNsec, setBackupNsec] = useState<string | null>(null);
  const look = useLook();

  if (v.status === "loading") return <Shell><p className="text-muted-foreground">Opening…</p></Shell>;
  if (backupNsec) return <Backup nsec={backupNsec} onDone={() => setBackupNsec(null)} />;
  if (v.status === "new") return <Onboard onCreated={setBackupNsec} />;
  if (v.status === "locked") return look === "notes" ? <NotesDisguise /> : <Unlock />;
  return <>{children}</>;
}

function Shell({ children }: { children: ReactNode }) {
  return (
    <main className="flex min-h-screen items-center justify-center px-5 py-12">
      <div className="w-full max-w-md">{children}</div>
    </main>
  );
}

function Mark() {
  return (
    <div className="mb-8 flex items-center gap-3">
      <BrandMark className="h-9 w-9" />
      <span className="font-serif text-2xl">Receipts</span>
    </div>
  );
}

function Onboard({ onCreated }: { onCreated: (nsec: string) => void }) {
  const { create } = useVault();
  const [step, setStep] = useState<"safety" | "key">("safety");
  const [ack, setAck] = useState(false);
  const [pass, setPass] = useState("");
  const [pass2, setPass2] = useState("");
  const [nsec, setNsec] = useState("");
  const [importing, setImporting] = useState(false);
  const [err, setErr] = useState("");

  if (step === "safety")
    return (
      <Shell>
        <Mark />
        <h1 className="text-4xl leading-tight">Keep the receipts. Privately.</h1>
        <p className="mt-4 text-muted-foreground">
          Save messages, emails, screenshots, audio and video exactly as they are. Everything is
          locked on this device before it leaves, and only you can open it.
        </p>
        <ul className="mt-6 space-y-3 text-sm">
          <li className="border-l-2 border-seal pl-3">
            <b>Use your own phone or computer</b>, not a work device or work Wi-Fi. Employers can
            watch their own equipment. Photograph a work screen with your phone instead.
          </li>
          <li className="border-l-2 border-seal pl-3">
            <b>Recording laws vary.</b> Some places require everyone's consent to record a
            conversation. Check yours before recording audio or video.
          </li>
          <li className="border-l-2 border-seal pl-3">
            <b>Need to hide fast?</b> The "Hide" button (or pressing Esc twice) locks Receipts and jumps to a weather search. In Settings you can also make it look like a plain notes app.
          </li>
        </ul>
        <label className="mt-6 flex items-start gap-3 text-sm">
          <Checkbox checked={ack} onCheckedChange={(c) => setAck(c === true)} className="mt-0.5" />
          I understand. This app is not legal advice.
        </label>
        <Button className="mt-6 w-full" disabled={!ack} onClick={() => setStep("key")}>
          Continue
        </Button>
      </Shell>
    );

  async function submit() {
    setErr("");
    if (pass.length < 8) return setErr("Use at least 8 characters.");
    if (pass !== pass2) return setErr("Passcodes don't match.");
    try {
      const out = await create(pass, importing ? nsec : undefined);
      if (!importing) onCreated(out);
    } catch (e) {
      setErr((e as Error).message);
    }
  }

  return (
    <Shell>
      <Mark />
      <h1 className="text-3xl">Set a passcode</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        It unlocks Receipts on this device. We can't reset it — nobody can.
      </p>
      <div className="mt-6 space-y-4">
        {importing && (
          <div className="space-y-2">
            <Label htmlFor="nsec">Your existing Nostr secret key (nsec)</Label>
            <Input id="nsec" value={nsec} onChange={(e) => setNsec(e.target.value)} placeholder="nsec1…" />
          </div>
        )}
        <div className="space-y-2">
          <Label htmlFor="p1">Passcode</Label>
          <Input id="p1" type="password" value={pass} onChange={(e) => setPass(e.target.value)} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="p2">Repeat passcode</Label>
          <Input id="p2" type="password" value={pass2} onChange={(e) => setPass2(e.target.value)} />
        </div>
        {err && <p className="text-sm text-destructive">{err}</p>}
        <Button className="w-full" onClick={submit}>
          {importing ? "Restore my vault" : "Create my vault"}
        </Button>
        <button
          className="w-full text-sm text-muted-foreground underline-offset-4 hover:underline"
          onClick={() => setImporting(!importing)}
        >
          {importing ? "Start fresh instead" : "I already have a Receipts / Nostr key"}
        </button>
      </div>
    </Shell>
  );
}

function Backup({ nsec, onDone }: { nsec: string; onDone: () => void }) {
  const [saved, setSaved] = useState(false);
  return (
    <Shell>
      <Mark />
      <h1 className="text-3xl">Save your recovery key</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        If this phone is lost, broken or taken, this key restores every receipt on a new device.
        Write it down and keep it somewhere the other person can't reach.
      </p>
      <div className="mt-6 rounded-md border border-seal/50 bg-card p-4">
        <KeyRound className="mb-2 h-4 w-4 text-seal" />
        <p className="hash select-all text-foreground">{nsec}</p>
      </div>
      <Button variant="secondary" className="mt-3 w-full" onClick={() => navigator.clipboard.writeText(nsec)}>
        Copy key
      </Button>
      <label className="mt-6 flex items-start gap-3 text-sm">
        <Checkbox checked={saved} onCheckedChange={(c) => setSaved(c === true)} className="mt-0.5" />
        I've stored it safely.
      </label>
      <Button className="mt-4 w-full" disabled={!saved} onClick={onDone}>
        Open Receipts
      </Button>
    </Shell>
  );
}

function Unlock() {
  const { unlock } = useVault();
  const [pass, setPass] = useState("");
  const [err, setErr] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <Shell>
      <Mark />
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setErr(!(await unlock(pass)));
          setBusy(false);
        }}
        className="space-y-4"
      >
        <Label htmlFor="pass" className="flex items-center gap-2">
          <Lock className="h-4 w-4" /> Passcode
        </Label>
        <Input id="pass" type="password" autoFocus value={pass} onChange={(e) => setPass(e.target.value)} />
        {err && <p className="text-sm text-destructive">That passcode didn't work.</p>}
        <Button type="submit" className="w-full" disabled={busy}>
          {busy ? "Unlocking…" : "Unlock"}
        </Button>
      </form>
    </Shell>
  );
}
