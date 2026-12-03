import { useEffect, useRef, useState } from "react";
import { Camera, Monitor, Square } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { RegionSelect } from "./RegionSelect";
import { captureError, recordingMime, requestScreen, screenshotPng, stopStream } from "@/lib/receipts/capture";

export function ScreenCapture({ mode, onCapture, onBusy }: {
  mode: "screen" | "screenshot";
  onCapture: (file: Blob, name: string) => void;
  onBusy: (busy: boolean) => void;
}) {
  const [consent, setConsent] = useState(false);
  const [mic, setMic] = useState(false);
  const [busy, setBusy] = useState(false);
  const [active, setActive] = useState(false);
  const [error, setError] = useState("");
  const [audioStatus, setAudioStatus] = useState("");
  const [elapsed, setElapsed] = useState(0);
  const [preview, setPreview] = useState("");
  const [shot, setShot] = useState<{ blob: Blob; at: number } | null>(null);
  const video = useRef<HTMLVideoElement>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const streams = useRef<MediaStream[]>([]);
  const audioContext = useRef<AudioContext | null>(null);
  const alive = useRef(true);

  function cleanup() {
    streams.current.forEach(stopStream);
    streams.current = [];
    void audioContext.current?.close();
    audioContext.current = null;
    if (video.current) video.current.srcObject = null;
  }

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      if (recorder.current?.state === "recording") recorder.current.stop();
      cleanup();
    };
  }, []);

  useEffect(() => {
    if (!active) return;
    const started = Date.now();
    const timer = window.setInterval(() => setElapsed(Math.floor((Date.now() - started) / 1000)), 1000);
    return () => window.clearInterval(timer);
  }, [active]);

  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  async function start() {
    setError("");
    setPreview("");
    setBusy(true);
    onBusy(true);
    try {
      if (mode === "screen" && typeof MediaRecorder === "undefined") throw new Error("Recording is unavailable in this browser.");
      const display = await requestScreen(mode === "screen");
      if (!alive.current) { stopStream(display); return; }
      streams.current.push(display);
      const element = video.current;
      if (!element) throw new Error("Screen preview is unavailable.");
      element.srcObject = display;
      await element.play();
      if (!alive.current) { cleanup(); return; }
      if (mode === "screenshot") {
        const blob = await screenshotPng(element);
        cleanup();
        if (alive.current) {
          const at = Date.now();
          setShot({ blob, at });
          setPreview(URL.createObjectURL(blob));
          onCapture(blob, `screenshot-${at}.png`);
        }
        return;
      }

      const systemTracks = display.getAudioTracks();
      const recorded = new MediaStream(display.getVideoTracks());
      let microphone: MediaStream | undefined;
      if (mic) {
        microphone = await navigator.mediaDevices.getUserMedia({ audio: true });
        if (!alive.current) { stopStream(microphone); cleanup(); return; }
        streams.current.push(microphone);
      }
      if (microphone && systemTracks.length) {
        const context = new AudioContext();
        audioContext.current = context;
        await context.resume();
        if (!alive.current) { cleanup(); return; }
        const destination = context.createMediaStreamDestination();
        context.createMediaStreamSource(new MediaStream(systemTracks)).connect(destination);
        context.createMediaStreamSource(microphone).connect(destination);
        destination.stream.getAudioTracks().forEach((track) => recorded.addTrack(track));
      } else {
        (microphone?.getAudioTracks() ?? systemTracks).forEach((track) => recorded.addTrack(track));
      }
      streams.current.push(recorded);
      if (display.getVideoTracks()[0]?.readyState !== "live") throw new Error("Screen sharing ended before recording started.");
      setAudioStatus(systemTracks.length
        ? `Shared audio included${mic ? " • Microphone included" : ""}`
        : `No system/tab audio supplied${mic ? " • Microphone only" : " • Silent recording"}`);
      const mime = recordingMime();
      const mr = new MediaRecorder(recorded, mime ? { mimeType: mime } : undefined);
      recorder.current = mr;
      const chunks: Blob[] = [];
      mr.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
      mr.onstop = () => {
        cleanup();
        if (!alive.current) return;
        setActive(false);
        setBusy(false);
        onBusy(false);
        const blob = new Blob(chunks, { type: mr.mimeType || "video/webm" });
        if (!blob.size) { setError("No recording was captured. Please try again."); return; }
        setPreview(URL.createObjectURL(blob));
        onCapture(blob, `screen-recording-${Date.now()}.${blob.type.includes("mp4") ? "mp4" : "webm"}`);
      };
      mr.onerror = () => {
        setError("Recording was interrupted. Check the captured video before saving.");
        if (mr.state === "recording") mr.stop();
        cleanup();
      };
      display.getVideoTracks()[0]?.addEventListener("ended", () => { if (mr.state === "recording") mr.stop(); });
      mr.start(1000);
      setElapsed(0);
      setActive(true);
    } catch (e) {
      cleanup();
      if (alive.current) setError(captureError(e));
    } finally {
      if (alive.current && recorder.current?.state !== "recording") {
        setBusy(false);
        onBusy(false);
      }
    }
  }

  return <div className="space-y-4">
    <p className="text-sm text-muted-foreground">
      Use a personal device. Capture cannot bypass employer restrictions or protected content.
      {mode === "screen" && " Recording laws and consent requirements vary; check what applies before recording."}
    </p>
    {mode === "screen" && <>
      <p className="text-xs text-muted-foreground">Desktop Chrome or Edge is usually the best option. Tab audio is commonly available; whole-system audio depends on your browser, operating system and chosen source. Enable audio in the browser’s sharing prompt when offered. Phones may require their built-in screen recorder instead.</p>
      <label className="flex items-start gap-3 text-sm"><Checkbox checked={consent} disabled={busy} onCheckedChange={(value) => setConsent(value === true)} />I have checked applicable recording and consent requirements.</label>
      <label className="flex items-start gap-3 text-sm"><Checkbox checked={mic} disabled={busy} onCheckedChange={(value) => setMic(value === true)} />Include my microphone</label>
    </>}
    {mode === "screenshot" && <p className="text-xs text-muted-foreground">Desktop screen sharing is required. On a phone, upload a screenshot taken on your device.</p>}
    <video ref={video} muted playsInline className={active ? "aspect-video w-full rounded-md bg-background object-contain" : "hidden"} aria-label="Live screen preview" />
    {active && <div role="status" className="space-y-1 text-sm">
      <p className="font-medium text-destructive">Recording • {Math.floor(elapsed / 60)}:{String(elapsed % 60).padStart(2, "0")}</p>
      <p className={audioStatus.startsWith("No") ? "text-destructive" : "text-success"}>{audioStatus}</p>
    </div>}
    {active
      ? <Button variant="destructive" onClick={() => { if (recorder.current?.state === "recording") recorder.current.stop(); }}><Square className="h-4 w-4" />Stop recording</Button>
      : <Button variant="secondary" disabled={busy || (mode === "screen" && !consent)} onClick={start}>{mode === "screenshot" ? <Camera className="h-4 w-4" /> : <Monitor className="h-4 w-4" />}{busy ? "Opening capture…" : mode === "screenshot" ? "Capture screenshot" : "Start screen recording"}</Button>}
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    {preview && (mode === "screenshot"
      ? shot && <RegionSelect key={preview} src={preview} full={shot.blob} onChoose={(blob, label) =>
          onCapture(blob, label === "Full screenshot" ? `screenshot-${shot.at}.png` : `screenshot-${shot.at}-region.png`)} />
      : <video src={preview} controls playsInline aria-label="Captured screen recording" className="aspect-video w-full rounded-md object-contain" />)}
  </div>;
}