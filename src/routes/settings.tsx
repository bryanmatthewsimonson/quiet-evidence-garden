import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useVault } from "@/lib/receipts/vault";
import { SupportSection } from "@/components/receipts/Donate";
import { Switch } from "@/components/ui/switch";

export const Route = createFileRoute("/settings")({
  head: () => ({
    meta: [
      { title: "Settings — Receipts" },
      { name: "description", content: "Manage backup servers, your recovery key, and restoring receipts." },
      { property: "og:title", content: "Settings — Receipts" },
      { property: "og:description", content: "Backup servers, recovery key and restore." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: SettingsPage,
});

function SettingsPage() {
  const v = useVault();
  const [relays, setRelays] = useState(v.settings.relays.join("\n"));
  const [blossom, setBlossom] = useState(v.settings.blossom.join("\n"));
  const [showKey, setShowKey] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [duress, setDuress] = useState("");
  const [duress2, setDuress2] = useState("");
  const [savingDuress, setSavingDuress] = useState(false);
  const lines = (s: string) => s.split("\n").map((x) => x.trim()).filter(Boolean);

  return (
    <main className="mx-auto max-w-2xl space-y-10 px-4 py-8">
      <h1 className="text-3xl">Settings</h1>

      <section className="space-y-3">
        <h2 className="text-lg">Backup locations</h2>
        <p className="text-sm text-muted-foreground">
          Encrypted copies go to several independent servers so no single one can block or lose them.
          They only ever see scrambled data.
        </p>
        <div className="space-y-2">
          <Label htmlFor="relays">Record relays (one per line)</Label>
          <Textarea id="relays" rows={4} className="font-mono text-xs" value={relays} onChange={(e) => setRelays(e.target.value)} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="blossom">File servers (one per line)</Label>
          <Textarea id="blossom" rows={4} className="font-mono text-xs" value={blossom} onChange={(e) => setBlossom(e.target.value)} />
        </div>
        <Button onClick={() => v.saveSettings({ ...v.settings, relays: lines(relays), blossom: lines(blossom) }).then(() => toast.success("Saved"))}>
          Save locations
        </Button>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg">Restore from backup</h2>
        <p className="text-sm text-muted-foreground">On a new device, pull every receipt back down from your relays.</p>
        <Button
          variant="secondary"
          disabled={restoring}
          onClick={async () => {
            setRestoring(true);
            try {
              const { added, updated } = await v.restore();
              const parts = [added && `Restored ${added} receipt${added === 1 ? "" : "s"}`, updated && `updated ${updated} with newer transcripts, dates or proofs`].filter(Boolean);
              toast.success(parts.length ? `${parts.join(", ")}.`.replace(/^u/, "U") : "Everything is already here");
            } catch {
              toast.error("Couldn't reach the relays");
            } finally {
              setRestoring(false);
            }
          }}
        >
          {restoring ? "Restoring…" : "Restore receipts"}
        </Button>
      </section>

      <section className="space-y-3">
        <div className="flex items-center justify-between gap-4">
          <Label htmlFor="automatic-timestamps" className="text-lg font-serif">Automatic timestamp checks</Label>
          <Switch id="automatic-timestamps" checked={v.settings.automaticTimestamps !== false} onCheckedChange={(checked) => {
            void v.saveSettings({ ...v.settings, automaticTimestamps: checked }).catch(() => toast.error("Couldn't save this preference"));
          }} />
        </div>
        <p className="text-sm text-muted-foreground">When unlocked and online, Receipts submits missing proofs and checks unconfirmed timestamps about every 30 minutes, and when your connection returns. Bitcoin confirmation often takes hours, but isn't guaranteed.</p>
        <p className="text-sm text-muted-foreground">OpenTimestamps calendars see proof commitments; Blockstream and mempool.space see block numbers. All see your connection, never your evidence. Turn this off on a watched network to stop automatic timestamp requests; you can still choose Check now. Backup requests use your backup locations separately.</p>
        <p className="text-xs text-muted-foreground">Proof operations and block headers are checked on your device. The two Bitcoin services must agree about the block; this is not full-node Bitcoin verification.</p>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg">Your identity</h2>
        <p className="hash">{v.npub}</p>
        <Button variant="secondary" onClick={() => setShowKey(!showKey)}>
          {showKey ? "Hide recovery key" : "Show recovery key"}
        </Button>
        {showKey && <p className="hash select-all rounded-md border border-seal/50 bg-card p-3 text-foreground">{v.exportNsec()}</p>}
      </section>

      <section className="space-y-3">
        <h2 className="text-lg">Duress passcode</h2>
        <p className="text-sm text-muted-foreground">
          If someone forces you to unlock Receipts, enter this passcode instead. It opens a separate, empty vault
          that works normally. Your real receipts stay hidden and untouched. Use a passcode you won't mix up with your real one.
        </p>
        <p className="text-sm">{v.hasDuress ? "A duress passcode is set." : "No duress passcode is set."}</p>
        <form
          className="grid gap-3 sm:grid-cols-2"
          onSubmit={async (e) => {
            e.preventDefault();
            if (duress.length < 8) { toast.error("Use at least 8 characters"); return; }
            if (duress !== duress2) { toast.error("The passcodes don't match"); return; }
            setSavingDuress(true);
            try {
              await v.setDuress(duress);
              setDuress("");
              setDuress2("");
              toast.success("Duress passcode saved");
            } catch (err) {
              toast.error((err as Error).message);
            } finally {
              setSavingDuress(false);
            }
          }}
        >
          <div className="space-y-2">
            <Label htmlFor="duress">{v.hasDuress ? "New duress passcode" : "Duress passcode"}</Label>
            <Input id="duress" type="password" autoComplete="new-password" value={duress} onChange={(e) => setDuress(e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="duress2">Confirm duress passcode</Label>
            <Input id="duress2" type="password" autoComplete="new-password" value={duress2} onChange={(e) => setDuress2(e.target.value)} />
          </div>
          <div className="flex flex-wrap gap-2 sm:col-span-2">
            <Button type="submit" disabled={savingDuress}>{savingDuress ? "Saving…" : "Save duress passcode"}</Button>
            {v.hasDuress && (
              <Button type="button" variant="secondary" onClick={() => v.setDuress(null).then(() => toast.success("Duress passcode removed"))}>
                Remove duress passcode
              </Button>
            )}
          </div>
        </form>
      </section>

      <SupportSection />

      <section className="space-y-3 rounded-md border border-destructive/50 p-4">
        <h2 className="text-lg text-destructive">Erase this device</h2>
        <p className="text-sm text-muted-foreground">
          Removes every receipt and key from this device. Backups remain and can be restored with your recovery key.
        </p>
        <Button
          variant="destructive"
          onClick={async () => {
            if (confirm("Erase everything on this device? Make sure you have your recovery key.")) await v.wipe();
          }}
        >
          Erase device
        </Button>
      </section>
    </main>
  );
}

