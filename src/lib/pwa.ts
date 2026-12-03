/** The only app-shell worker registrar. Never cache an editor preview. */
export function refuseOfflineWorker(hostname: string, production: boolean, framed: boolean, search: string): boolean {
  const host = hostname.toLowerCase();
  const label = host.split(".")[0] ?? "";
  const platform = /\.(lovable\.app|gpt-eng\.com|gptengineer\.run)$/.test(host);
  return !production || framed || new URLSearchParams(search).get("sw") === "off"
    || (platform && (/^(?:id-preview|preview)(?:-[a-z0-9]+)?--.+$/.test(label) || /^project--.+-dev$/.test(label)))
    || ["lovableproject.com", "lovableproject-dev.com", "beta.lovable.dev"].some((domain) => host === domain || host.endsWith(`.${domain}`));
}

export async function initializeOffline() {
  if (!("serviceWorker" in navigator)) return;
  if (refuseOfflineWorker(window.location.hostname, import.meta.env.PROD, window.self !== window.top, window.location.search)) {
    const registrations = await navigator.serviceWorker.getRegistrations();
    await Promise.all(registrations.filter((r) => [r.active, r.waiting, r.installing].some((w) => w && new URL(w.scriptURL).pathname === "/sw.js")).map((r) => r.unregister()));
    return;
  }
  const registration = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
  await navigator.serviceWorker.ready;
  // TanStack emits no index.html by default. Seed the current public shell in
  // Workbox's navigation cache so the first visit can reopen offline, too.
  if (!window.location.pathname.startsWith("/~oauth")) {
    const cache = await caches.open(`workbox-runtime-${registration.scope}`);
    if (!(await cache.match(window.location.pathname))) {
      await cache.add(window.location.pathname).catch(() => undefined);
    }
  }
}