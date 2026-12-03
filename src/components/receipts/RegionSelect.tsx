import { useRef, useState, type PointerEvent } from "react";
import { Crop, Maximize } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cropPng, type Region } from "@/lib/receipts/capture";

/** Drag over a captured screenshot to keep only one area, at full native resolution. */
export function RegionSelect({ src, full, onChoose }: {
  src: string;
  full: Blob;
  onChoose: (blob: Blob, label: string) => void;
}) {
  const img = useRef<HTMLImageElement>(null);
  const start = useRef<{ x: number; y: number } | null>(null);
  const [sel, setSel] = useState<Region | null>(null);
  const [using, setUsing] = useState("Full screenshot");
  const [error, setError] = useState("");

  function point(e: PointerEvent) {
    const box = img.current!.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(box.width, e.clientX - box.left)),
      y: Math.max(0, Math.min(box.height, e.clientY - box.top)),
    };
  }

  function move(e: PointerEvent) {
    if (!start.current) return;
    const p = point(e);
    const s = start.current;
    setSel({ x: Math.min(s.x, p.x), y: Math.min(s.y, p.y), width: Math.abs(p.x - s.x), height: Math.abs(p.y - s.y) });
  }

  async function useRegion() {
    const el = img.current;
    if (!el || !sel) return;
    setError("");
    const scale = el.naturalWidth / el.clientWidth;
    try {
      const native = { x: sel.x * scale, y: sel.y * scale, width: sel.width * scale, height: sel.height * scale };
      const blob = await cropPng(full, native);
      onChoose(blob, `Selected area (${Math.round(native.width)}×${Math.round(native.height)})`);
      setUsing(`Selected area (${Math.round(native.width)}×${Math.round(native.height)} px)`);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  const valid = !!sel && sel.width >= 4 && sel.height >= 4;

  return <div className="space-y-3">
    <p className="text-xs text-muted-foreground">Drag across the screenshot to keep only the part that matters. Pixels are copied exactly — nothing is resized.</p>
    <div
      className="relative touch-none select-none overflow-hidden rounded-md"
      onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); start.current = point(e); setSel(null); }}
      onPointerMove={move}
      onPointerUp={() => { start.current = null; }}
      data-testid="region-area"
    >
      <img ref={img} src={src} alt="Captured screenshot" draggable={false} className="block w-full cursor-crosshair" />
      {sel && <div
        className="pointer-events-none absolute border-2 border-seal shadow-[0_0_0_9999px_rgb(0_0_0/0.55)]"
        style={{ left: sel.x, top: sel.y, width: sel.width, height: sel.height }}
      />}
    </div>
    <div className="flex flex-wrap gap-2">
      <Button size="sm" variant="secondary" disabled={!valid} onClick={useRegion}><Crop className="h-4 w-4" />Use selected area</Button>
      <Button size="sm" variant="ghost" onClick={() => { setSel(null); onChoose(full, "Full screenshot"); setUsing("Full screenshot"); }}><Maximize className="h-4 w-4" />Use full screenshot</Button>
    </div>
    <p role="status" className="text-sm">Saving: <span className="font-medium">{using}</span></p>
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
  </div>;
}
