import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { Camera, FileUp, Mic, Monitor, Square, Type, Video } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useVault } from "@/lib/receipts/vault";
import { CATEGORIES, type Category } from "@/lib/receipts/types";
import { ScreenCapture } from "@/components/receipts/ScreenCapture";
import { VideoCapture } from "@/components/receipts/VideoCapture";

export const Route = createFileRoute("/new")({
  head: () => ({
    meta: [
      { title: "Add a receipt — Receipts" },
      { name: "description", content: "Capture a message, email, screenshot, recording or file as encrypted evidence." },
      { property: "og:title", content: "Add a receipt — Receipts" },
      { property: "og:description", content: "Capture evidence at full fidelity, encrypted on your device." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: NewReceipt,
});

type Mode = "file" | "text" | "audio" | "video" | "screen" | "screenshot";

function localInput(d: Date) {
  const off = d.getTimezoneOffset() * 60000;
  return new Date(d.getTime() - off).toISOString().slice(0, 16);
}

function NewReceipt() {
  const v = useVault();
  const nav = useNavigate();
  const [mode, setMode] = useState<Mode>("file");
  const [file, setFile] = useState<File | Blob | null>(null);
  const [fileName, setFileName] = useState("");
  const [text, setText] = useState("");
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState<Category>("workplace");
  const [people, setPeople] = useState("");
  const [notes, setNotes] = useState("");
  const [when, setWhen] = useState(() => localInput(new Date()));
  const [saving, setSaving] = useState(false);
  const [recording, setRecording] = useState(false);
  const [captureBusy, setCaptureBusy] = useState(false);
  const rec = useRef<MediaRecorder | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const camRef = useRef<HTMLInputElement>(null);

  useEffect(() => () => {
    if (rec.current?.state === "recording") rec.current.stop();
    rec.current?.stream.getTracks().forEach((track) => track.stop());
  }, []);

  function pick(f: File | undefined) {
    if (!f) return;
    setFile(f);
    setFileName(f.name);
    if (!title) setTitle(f.name.replace(/\.[^.]+$/, ""));
  }

  async function startRec() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mr = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      mr.ondataavailable = (e) => chunks.push(e.data);
      mr.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunks, { type: mr.mimeType || "audio/webm" });
        const ext = blob.type.includes("mp4") ? "m4a" : "webm";
        setFile(blob);
        setFileName(`recording-${new Date().toISOString().replace(/[:.]/g, "-")}.${ext}`);
      };
      mr.start(1000);
      rec.current = mr;
      setRecording(true);
    } catch {
      toast.error("Microphone not available");
    }
  }

  function stopRec() {
    rec.current?.stop();
    setRecording(false);
  }

  async function save() {
    if (recording || captureBusy) return;
    const capturedFile = file;
    if (mode === "text" ? !text.trim() : !capturedFile) {
      toast.error("Add something to save first");
      return;
    }
    setSaving(true);
    try {
      const r = await v.addReceipt({
        title,
        category,
        people: people.split(",").map((p) => p.trim()).filter(Boolean),
        notes,
        incidentAt: new Date(when).getTime(),
        ...(mode === "text" ? { text } : capturedFile ? { file: capturedFile, fileName } : {}),
      });
      toast.success("Saved and encrypted. Backing up now.");
      nav({ to: "/r/$id", params: { id: r.id } });
    } catch (e) {
      toast.error((e as Error).message);
      setSaving(false);
    }
  }

  const tab = (m: Mode, Icon: typeof Type, label: string) => (
    <Button variant={mode === m ? "default" : "secondary"} size="sm" disabled={saving || recording || captureBusy} onClick={() => { setMode(m); setFile(null); }}>
      <Icon className="h-4 w-4" /> {label}
    </Button>
  );

  return (
    <main className="mx-auto max-w-2xl px-4 py-8">
      <h1 className="text-3xl">Add a receipt</h1>
      <p className="mt-1 text-sm text-muted-foreground">Saved exactly as-is. Originals are never compressed or altered.</p>

      <div className="mt-6 flex flex-wrap gap-2">
        {tab("file", FileUp, "Photo, video or file")}
        {tab("text", Type, "Paste text")}
        {tab("audio", Mic, "Record audio")}
        {tab("video", Video, "Record video")}
        {tab("screen", Monitor, "Record screen")}
        {tab("screenshot", Camera, "Screenshot")}
      </div>

      <div className="mt-4 rounded-md border bg-card p-4">
        {mode === "video" && <VideoCapture onBusy={setCaptureBusy} onReset={() => { setFile(null); setFileName(""); }} onCapture={(blob, name) => {
          setFile(blob);
          setFileName(name);
          if (!title) setTitle("Video recording");
        }} />}
        {(mode === "screen" || mode === "screenshot") && <ScreenCapture key={mode} mode={mode} onBusy={setCaptureBusy} onCapture={(blob, name) => {
          setFile(blob);
          setFileName(name);
          if (!title) setTitle(mode === "screen" ? "Screen recording" : "Screenshot");
        }} />}
        {mode === "file" && (
          <div className="space-y-3">
            <input ref={fileRef} type="file" hidden onChange={(e) => pick(e.target.files?.[0])} />
            <input ref={camRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => pick(e.target.files?.[0])} />
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" onClick={() => fileRef.current?.click()}><FileUp className="h-4 w-4" /> Choose file</Button>
              <Button variant="secondary" onClick={() => camRef.current?.click()}><Camera className="h-4 w-4" /> Take photo</Button>
            </div>
            <p className="text-xs text-muted-foreground">
              Screenshots, photos of a screen, exported chats, emails saved as .eml, PDFs, meeting recordings — any size.
            </p>
          </div>
        )}
        {mode === "text" && (
          <Textarea rows={8} placeholder="Paste the message, email or transcript exactly as written…" value={text} onChange={(e) => setText(e.target.value)} />
        )}
        {mode === "audio" && (
          <div className="space-y-3">
            <p className="text-xs text-muted-foreground">Check your local consent rules before recording other people.</p>
            {recording ? (
              <Button variant="destructive" onClick={stopRec}><Square className="h-4 w-4" /> Stop recording</Button>
            ) : (
              <Button variant="secondary" onClick={startRec}><Mic className="h-4 w-4" /> Start recording</Button>
            )}
          </div>
        )}
        {file && <p className="mt-3 text-sm">Ready: <span className="font-medium">{fileName}</span> ({(file.size / 1024).toFixed(0)} KB)</p>}
      </div>

      <div className="mt-6 grid gap-4 sm:grid-cols-2">
        <div className="space-y-2 sm:col-span-2">
          <Label htmlFor="t">Short title</Label>
          <Input id="t" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Manager yelled in 1:1 about leave request" />
        </div>
        <div className="space-y-2">
          <Label htmlFor="w">When it happened</Label>
          <Input id="w" type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="c">Category</Label>
          <select id="c" className="h-9 w-full rounded-md border bg-transparent px-3 text-sm" value={category} onChange={(e) => setCategory(e.target.value as Category)}>
            {CATEGORIES.map((c) => <option key={c.value} value={c.value} className="bg-card">{c.label}</option>)}
          </select>
        </div>
        <div className="space-y-2 sm:col-span-2">
          <Label htmlFor="p">People involved (comma separated)</Label>
          <Input id="p" value={people} onChange={(e) => setPeople(e.target.value)} placeholder="e.g. J. Smith, HR" />
        </div>
        <div className="space-y-2 sm:col-span-2">
          <Label htmlFor="n">What happened — in your own words</Label>
          <Textarea id="n" rows={4} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Who was there, what was said, how it affected you…" />
        </div>
      </div>

      <Button className="mt-6 w-full" size="lg" onClick={save} disabled={saving || recording || captureBusy}>
        {saving ? "Encrypting…" : "Save receipt"}
      </Button>
    </main>
  );
}
