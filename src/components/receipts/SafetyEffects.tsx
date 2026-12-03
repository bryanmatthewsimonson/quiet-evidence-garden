import { useEffect, useRef } from "react";
import { toast } from "sonner";
import { useVault } from "@/lib/receipts/vault";

/** Keep the existing panic shortcut and clear notifications when the vault locks. */
export function SafetyEffects() {
  const { status, quickHide } = useVault();
  const last = useRef<number | null>(null);

  useEffect(() => {
    // Retire the old disguise preference, including on devices that enabled it.
    try { localStorage.removeItem("nt.view"); } catch { /* Storage may be unavailable. */ }
  }, []);

  useEffect(() => {
    last.current = null;
    if (status === "locked") toast.dismiss();
    if (status !== "unlocked") return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      const now = Date.now();
      if (last.current !== null && now - last.current <= 800) {
        last.current = null;
        quickHide();
      } else last.current = now;
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [status, quickHide]);

  return null;
}