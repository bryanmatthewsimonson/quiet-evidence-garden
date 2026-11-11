import { useEffect, useRef, useState } from "react";
import { Square, Video } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { cameraError, recordingMime, requestCamera, stopStream } from "@/lib/receipts/capture";

export function VideoCapture({ onCapture, onBusy, onReset }: {
  onCapture: (file: Blob, name: string) => void;
  onBusy: (busy: boolean) => void;
  onReset: () => void;
}) {
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [active, setActive] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState("");
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const alive = useRef(true);
  const starting = useRef(false);

  function cleanup() {
    if (stream.current) stopStream(stream.current);
    stream.current = null;
    if (video.current) video.current.srcObject = null;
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

  async function start() {
    if (!consent || starting.current || busy) return;
    starting.current = true;
    setBusy(true);
    onBusy(true);
    setError("");
    setPreview("");
    onReset();
    try {
      if (typeof MediaRecorder === "undefined") throw new Error("Video recording is unavailable in this browser. Upload a video from your device instead.");
      const camera = await requestCamera();
      if (!alive.current) { stopStream(camera); return; }
      stream.current = camera;
      const element = video.current;
      if (!element) throw new Error("Camera preview is unavailable.");
      element.srcObject = camera;
      await element.play();
      if (!alive.current) { cleanup(); return; }
      if (!camera.getVideoTracks().some((track) => track.readyState === "live")) throw new Error("The camera stopped before recording started.");
      const mime = recordingMime();
      const mr = new MediaRecorder(camera, mime ? { mimeType: mime } : undefined);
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
        if (!blob.size) { setError("No video was captured. Please try again."); return; }
        setPreview(URL.createObjectURL(blob));
        onCapture(blob, `video-recording-${Date.now()}.${blob.type.includes("mp4") ? "mp4" : "webm"}`);
      };
      const stop = () => { if (mr.state !== "inactive") mr.stop(); cleanup(); };
      mr.onerror = () => {
        if (alive.current) setError("Recording was interrupted. Check the captured video before saving.");
        stop();
      };
      camera.getTracks().forEach((track) => track.addEventListener("ended", stop));
      mr.start(1000);
      setElapsed(0);
      setActive(true);
    } catch (e) {
      cleanup();
      if (alive.current) setError(cameraError(e));
    } finally {
      starting.current = false;
      if (alive.current && recorder.current?.state !== "recording") {
        setBusy(false);
        onBusy(false);
      }
    }
  }

  return <div className="space-y-4">
    <p className="text-sm text-muted-foreground">Use a personal device. Check applicable recording laws and consent requirements before recording.</p>
    <label className="flex items-start gap-3 text-sm"><Checkbox checked={consent} disabled={busy} onCheckedChange={(value) => setConsent(value === true)} />I have checked applicable recording and consent requirements.</label>
    <video ref={video} muted playsInline className={busy ? "aspect-video w-full rounded-md bg-background object-contain" : "hidden"} aria-label="Live camera preview" />
    {active && <p role="status" className="text-sm font-medium text-destructive">Recording • {Math.floor(elapsed / 60)}:{String(elapsed % 60).padStart(2, "0")} • Camera and microphone</p>}
    {active
      ? <Button variant="destructive" onClick={() => { if (recorder.current?.state === "recording") recorder.current.stop(); }}><Square className="h-4 w-4" />Stop recording</Button>
      : <Button variant="secondary" disabled={busy || !consent} onClick={start}><Video className="h-4 w-4" />{busy ? "Opening camera…" : "Start video recording"}</Button>}
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    {preview && <video src={preview} controls playsInline aria-label="Captured video recording" className="aspect-video w-full rounded-md object-contain" />}
  </div>;
}