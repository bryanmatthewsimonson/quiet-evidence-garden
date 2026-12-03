// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - TanStack devtools (dev-only, first), tanstackStart, viteReact, tailwindcss, tsConfigPaths,
//     nitro (build-only using cloudflare as a default target), VITE_* env injection, @ path alias,
//     React/TanStack dedupe, error logger plugins, and sandbox detection (port/host/strictPort).
// You can pass additional config via defineConfig({ vite: { ... }, etc... }) if needed.
import { defineConfig } from "@lovable.dev/vite-tanstack-config";
import { VitePWA } from "vite-plugin-pwa";
import "./scripts/prepare-offline-assets.mjs";

export default defineConfig({
  ...(process.env["RECEIPTS_STATIC"] === "1" ? { nitro: false as const } : {}),
  plugins: [VitePWA({
    strategies: "generateSW",
    outDir: "dist/client",
    filename: "sw.js",
    injectRegister: null,
    registerType: "autoUpdate",
    devOptions: { enabled: false },
    manifest: {
      id: "/", name: "Receipts", short_name: "Receipts",
      description: "Private, encrypted evidence on your device.",
      start_url: "/", scope: "/", display: "standalone",
      theme_color: "#1c1f26", background_color: "#1c1f26",
      icons: [
        { src: "/icons/receipts-192.png", sizes: "192x192", type: "image/png" },
        { src: "/icons/receipts-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
        { src: "/icons/receipts-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
      ],
    },
    workbox: {
      navigateFallback: null,
      maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
      globPatterns: ["**/*.{js,css,woff2,png,ico,svg,webmanifest}", "ocr/*.gz"],
      globIgnores: ["**/*.map"],
      runtimeCaching: [
        {
          urlPattern: ({ request, url }) => request.mode === "navigate" && url.origin === self.location.origin && !url.pathname.startsWith("/~oauth") && !url.pathname.startsWith("/api/"),
          handler: "NetworkFirst", options: { networkTimeoutSeconds: 3 },
        },
        {
          urlPattern: ({ url }) => url.origin === self.location.origin && /\/assets\/[^/]+-[a-zA-Z0-9_-]{8,}\.(js|css|woff2)$/.test(url.pathname),
          handler: "CacheFirst", options: { cacheName: "receipts-hashed-assets" },
        },
      ],
    },
  })],
  tanstackStart: {
    // Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
    // nitro/vite builds from this
    server: { entry: "server" },
    spa: { enabled: true, prerender: { outputPath: "/index.html" } },
  },
});
