import { useSyncExternalStore } from "react";

export type Look = "off" | "notes";
const KEY = "nt.view";
const EVT = "nt-view";

export function getLook(): Look {
  try {
    return localStorage.getItem(KEY) === "list" ? "notes" : "off";
  } catch {
    return "off";
  }
}

export function setLook(look: Look) {
  if (look === "notes") localStorage.setItem(KEY, "list");
  else localStorage.removeItem(KEY);
  window.dispatchEvent(new Event(EVT));
}

function subscribe(cb: () => void) {
  window.addEventListener(EVT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(EVT, cb);
    window.removeEventListener("storage", cb);
  };
}

/** Only call from client-only components (the vault UI is mounted under ClientOnly). */
export function useLook() {
  return useSyncExternalStore(subscribe, getLook, () => "off" as Look);
}

export const NOTES_TITLE = "Notes";
export const NOTES_ICON =
  "data:image/svg+xml," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect x="10" y="6" width="44" height="52" rx="6" fill="#f5c542"/><rect x="10" y="6" width="44" height="12" rx="6" fill="#e0a800"/><path d="M18 28h28M18 36h28M18 44h18" stroke="#6b5200" stroke-width="3" stroke-linecap="round"/></svg>',
  );

/** True when two Escape presses land within the window: the panic shortcut. */
export function isDoubleTap(prev: number, now: number, windowMs = 800) {
  return prev > 0 && now - prev <= windowMs;
}
