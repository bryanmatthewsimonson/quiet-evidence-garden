import { useEffect, useRef, useState } from "react";
import { Mic, RotateCcw, Square } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";

function audioMime() {
  if (typeof MediaRecorder === "undefined") return "";
  for (const t of ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg"]) {
    if (MediaRecorder.isTypeSupported?.(t)) return t;
  }
  return "";
}

function micError(e: unknown) {
  const name = (e as { name?: string })?.name;
  if (name === "NotAllowedError") return "Microphone access was denied. Allow it in your browser settings to record.";
  if (name === "NotFoundError") return "No microphone was found on this device.";
  return (e as Error)?.message || "Microphone not available";
}

const fmt = (s: number) => `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;

export function AudioCapture({ onCapture, onBusy, onReset }: {
  onCapture: (file: Blob, name: string) => void;
  onBusy: (busy: boolean) => void;
  onReset: () => void;
}) {
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [active, setActive] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [level, setLevel] = useState(0);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState("");
  const stream = useRef<MediaStream | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const ctx = useRef<AudioContext | null>(null);
  const raf = useRef(0);
  const alive = useRef(true);
  const starting = useRef(false);

  function cleanup() {
    cancelAnimationFrame(raf.current);
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
    ctx.current?.close().catch(() => {});
    ctx.current = null;
    setLevel(0);
  }

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      if (recorder.current && recorder.current.state !== "inactive") recorder.current.stop();
      cleanup();
    };
  }, []);

  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  useEffect(() => {
    if (!active) return;
    const started = Date.now();
    const timer = window.setInterval(() => setElapsed(Math.floor((Date.now() - started) / 1000)), 1000);
    return () => window.clearInterval(timer);
  }, [active]);

  function meter(s: MediaStream) {
    try {
      const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      const ac = new AC();
      ctx.current = ac;
      const an = ac.createAnalyser();
      an.fftSize = 512;
      ac.createMediaStreamSource(s).connect(an);
      const buf = new Uint8Array(an.fftSize);
      const tick = () => {
        an.getByteTimeDomainData(buf);
        let sum = 0;
        for (const b of buf) { const x = (b - 128) / 128; sum += x * x; }
        setLevel(Math.min(1, Math.sqrt(sum / buf.length) * 4));
        raf.current = requestAnimationFrame(tick);
      };
      tick();
    } catch { /* meter is optional */ }
  }

  async function start() {
    if (!consent || starting.current || busy) return;
    starting.current = true;
    setBusy(true); onBusy(true); setError(""); setPreview(""); setElapsed(0); onReset();
    try {
      if (typeof MediaRecorder === "undefined") throw new Error("Audio recording is unavailable in this browser. Upload a recording instead.");
      if (!navigator.mediaDevices?.getUserMedia) throw new Error("Microphone access is unavailable in this browser.");
      const mic = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!alive.current) { mic.getTracks().forEach((t) => t.stop()); return; }
      stream.current = mic;
      meter(mic);
      const mime = audioMime();
      const mr = mime ? new MediaRecorder(mic, { mimeType: mime }) : new MediaRecorder(mic);
      const chunks: Blob[] = [];
      mr.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
      mr.onstop = () => {
        cleanup();
        recorder.current = null;
        if (!alive.current) return;
        setActive(false); setBusy(false); onBusy(false);
        const type = mr.mimeType || mime || "audio/webm";
        const blob = new Blob(chunks, { type });
        if (!blob.size) { setError("Nothing was recorded. Try again."); return; }
        const ext = type.includes("mp4") ? "m4a" : type.includes("ogg") ? "ogg" : "webm";
        setPreview(URL.createObjectURL(blob));
        onCapture(blob, `audio-recording-${new Date().toISOString().replace(/[:.]/g, "-")}.${ext}`);
      };
      mic.getTracks().forEach((t) => t.addEventListener("ended", () => { if (mr.state !== "inactive") mr.stop(); }));
      mr.start(1000);
      recorder.current = mr;
      setActive(true);
    } catch (e) {
      cleanup();
      if (alive.current) { setError(micError(e)); setBusy(false); onBusy(false); }
    } finally {
      starting.current = false;
    }
  }

  function stop() {
    if (recorder.current && recorder.current.state !== "inactive") recorder.current.stop();
  }

  const bars = 24;
  return (
    <div className="space-y-3">
      {!active && (
        <label className="flex items-start gap-2 text-sm">
          <Checkbox checked={consent} onCheckedChange={(c) => setConsent(c === true)} className="mt-0.5" />
          <span>I have checked applicable recording and consent requirements</span>
        </label>
      )}
      {active && (
        <div className="space-y-2 rounded-md border bg-background/50 p-3">
          <div className="flex items-center gap-2 text-sm" role="status">
            <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-destructive" />
            Recording • <span className="font-mono">{fmt(elapsed)}</span> • Microphone
          </div>
          <div className="flex h-10 items-end gap-0.5" aria-label="Microphone level" data-testid="audio-level">
            {Array.from({ length: bars }, (_, i) => {
              const h = Math.max(0.08, Math.min(1, level * (0.6 + 0.4 * Math.sin((i / bars) * Math.PI))));
              return <div key={i} className="flex-1 rounded-sm bg-primary transition-[height] duration-75" style={{ height: `${h * 100}%` }} />;
            })}
          </div>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {active ? (
          <Button variant="destructive" onClick={stop}><Square className="h-4 w-4" /> Stop recording</Button>
        ) : (
          <Button variant="secondary" onClick={start} disabled={!consent || busy}>
            {preview ? <><RotateCcw className="h-4 w-4" /> Record again</> : <><Mic className="h-4 w-4" /> Start recording</>}
          </Button>
        )}
      </div>
      {preview && !active && <audio controls src={preview} className="w-full" aria-label="Recorded audio preview" />}
      {error && <p className="text-sm text-destructive">{error}</p>}
      <p className="text-xs text-muted-foreground">Audio stays on this device and is encrypted before backup. Locking the vault stops recording.</p>
    </div>
  );
}
