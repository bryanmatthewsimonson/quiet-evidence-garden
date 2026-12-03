# Receipts

Private, local-first evidence collection. Capture originals, search screenshots
on-device, and export a verifiable evidence dossier. MIT licensed; you may use,
modify, redistribute and self-host it. Dependencies retain their own licenses
(including font OFL licenses and Tesseract's Apache-2.0 license).

## Privacy and safety

Evidence and keys are encrypted in the browser and stored in IndexedDB. Optional
backups send only ciphertext to Nostr relays and Blossom servers. OpenTimestamps
receives a digest, not the original. No central database, login service or private
API key is required. Do not add analytics that inspect evidence or passcodes.

Use a personal device. This cannot defeat employer device monitoring or malware.
Recording laws vary. A duress passcode is not protection against forensic access.
Timestamps and fingerprints support verification, not a guarantee of admissibility.

### Bitcoin timestamp verification

While unlocked and online, automatic timestamp checks retry unconfirmed items
about every 30 minutes and when connectivity returns. Disable them in Settings
on a watched network; manual **Check now** remains available. Calendars see proof
commitments, and Blockstream/mempool.space see block numbers; all see your network
connection, never evidence. No proxy or central evidence service is involved.

Proof paths are evaluated locally using `@vitrified/typescript-opentimestamps`.
The app checks the Bitcoin block header hash and Merkle root, and requires the
two public explorers to agree on the active-chain block. This relies on explorer
data and is **not** full-node chain verification. A confirmed block time proves
existence by that time, not the incident date. Pending proofs have no guaranteed
confirmation time. Restored proofs are reverified on the receiving device.

The library is LGPL-3.0-or-later, with its license in `public/licenses/` and source
at https://github.com/vitrified-glass/typescript-opentimestamps (version 0.2.2).
It is unmodified; self-hosters can replace/rebuild it from that source. Receipts'
own source remains MIT licensed; preserve dependency notices when redistributing.
Export review shows unconfirmed counts and lets you check before downloading;
the dossier includes completed proofs, block hashes/times and verification dates
for independent rechecking with OpenTimestamps tools.

## Large files

Saving, fingerprinting and encryption process files in 8 MiB chunks rather than
loading a multi-GB original into one browser buffer. Local preview, original
downloads, Blossom backup/restore and dossier creation use the same chunked
layout; existing whole-file encrypted receipts remain readable. Keep enough free
device storage for the encrypted local copy and any exported dossier.

Public Blossom servers can reject large files with their own size limits. The
backup badge distinguishes file-server and relay confirmations, so a saved local
receipt is never presented as a confirmed remote file backup when servers reject
it. OCR and speech transcription require contiguous decoded data and therefore
support originals up to 256 MiB; this does not limit saving, playback, download
or streaming ZIP export.

## Install and use offline

Open the **published or self-hosted HTTPS app** online once and allow its offline
resources to finish downloading (roughly 16 MB plus app files). The first visit
needs connectivity. Offline caching is deliberately disabled in editor previews,
development and embedded frames.

- Chrome/Edge and many Chromium browsers: use the browser's Install app command.
- iPhone/iPad Safari: Share → Add to Home Screen → Open as Web App.
- Firefox desktop: use it in a normal browser tab; native PWA installation is not
  generally available. Browser support for installation differs from offline use.

Once the worker has installed, reload once while online, then test reopening with
your network disabled before relying on it. Already visited pages can reopen
offline. Capture, local search (including English OCR), decryption and ZIP export
run on-device. Originals must be on this device to view/export offline; remote-only
files still need a connection. Backups and Bitcoin timestamp requests need a
connection; use Retry backup when online again. Capture availability depends on
browser/OS; phone browsers may not support screen capture.

Fonts, OCR worker, WASM engine and English model are served locally and precached,
not fetched from a third-party CDN. Offline app caching never stores plaintext
evidence; only the public shell and engine resources are cached.

Do not clear site storage: that deletes the local vault. Browsers can evict data
and private browsing may discard it. Keep your recovery key and encrypted remote
backups; an offline device is not a backup. Installation does not change that.
For troubleshooting, visit `/?sw=off` online to unregister the app worker.

## Development

Install Bun (the lockfile is committed), then:

```sh
bun install --frozen-lockfile
bun run dev
bun run test --maxWorkers=2
```

The app uses React, TanStack Start, Tailwind CSS, WebCrypto, IndexedDB,
nostr-tools, MiniSearch, fflate and Tesseract.js. Build-time helpers prepare OCR
resources automatically. No Lovable account is needed to run the source locally.

## Portable static hosting

```sh
bun install --frozen-lockfile
bun run build:static
test -f dist/client/index.html && test -f dist/client/sw.js
```

Serve **dist/client/** at the origin root, with unknown HTML routes falling back
to `index.html`. Keep missing asset URLs as 404s, not HTML. Use HTTPS, except for
`http://localhost`, which browsers treat as secure. A raw `file://` copy or plain
HTTP on another machine is not supported for capture/offline installation.
Host on Nginx, Caddy, a static host with an SPA fallback, or a local server. For
Caddy, use `try_files {path} /index.html` followed by `file_server`. On hosts that
require a redirects file, configure the fallback there; default GitHub Pages
doesn't provide an SPA fallback and is not a drop-in deployment target.

All built files, including icons, fonts, OCR, `manifest.webmanifest`, `sw.js` and
Workbox files, must be deployed together. Revalidate HTML, manifest and worker;
hashed assets may be immutable. The supplied Nginx config uses safe revalidation.
Deploy updates atomically; do not modify manifest id/start_url/scope for installed
users. Relays/Blossom endpoints must allow browser connections (CORS).

### Docker

```sh
docker build -t receipts .
docker run --rm -p 8080:8080 receipts
```

Open `http://localhost:8080`. For public access, place an HTTPS reverse proxy in
front of the container. The container serves only public app files: no evidence,
keys, volumes or central storage. Docker must have internet during dependency
installation, but the built image needs none for local capture/search/export.

### Existing managed hosting

`bun run build` keeps the project's existing managed deployment target; the
portable command skips it and exports the browser shell. Changes on Lovable go
live only after publishing.

## Publish the source

Connect your own GitHub repository through the project's GitHub settings, then
make that repository public (or publish it to another forge). Adding a license
does **not** automatically publish the source repository. Share the repository
URL with users so they can audit, fork and independently deploy it. Never include
vault data, secret recovery keys, `.env` files or browser profiles in source.

## Brand assets

The mark is a plain shield with a checkmark, drawn in the app's palette:
`public/brand/receipts-shield.svg` (transparent) and
`public/brand/receipts-shield-maskable.svg` (solid ink background for installed
apps). Derived icons are `public/favicon.svg` plus `public/favicon.png` (browser
tab), `public/icons/receipts-180.png` (home screen),
`public/icons/receipts-192.png`, `public/icons/receipts-512.png`
and `public/icons/receipts-maskable-512.png` (installed app). Regenerate them
from the mark after changing it, padding rather than stretching so the mark
keeps its proportions. Third-party font and engine licenses are in
`public/licenses/`.

See [LICENSE](LICENSE) for the MIT terms.
