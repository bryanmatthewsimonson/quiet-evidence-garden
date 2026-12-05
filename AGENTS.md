<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->

## Architecture
- Incident-date corrections change only encrypted metadata, with an edit revision for restore; original bytes, capture time and timestamp proofs are immutable.
- Relay deletion uses NIP-09 signed by a per-receipt HMAC-derived gift-wrap key plus encrypted self-addressed deletion markers and local encrypted exclusions; legacy random-key wraps cannot be physically deleted, and relay acceptance never proves erasure.
- Receipts is client-only and zero-knowledge: all data is encrypted in the browser (src/lib/receipts) and stored in IndexedDB, Nostr relays (gift-wrapped NIP-44 self-encrypted events) and Blossom servers — never add a central database or send plaintext to any server, because users' safety depends on nobody else holding their evidence.
- The vault UI is mounted under <ClientOnly> in __root; routes read state via useVault(), since IndexedDB/WebCrypto don't exist during SSR.
- Screen capture uses browser permission prompts, native-size PNG frames, and MediaRecorder; capture streams and audio mixing are released on stop/unmount so locking the vault ends capture. Captured files enter the existing local-encryption pipeline, never a central service.
- Camera video capture uses getUserMedia and MediaRecorder in a dedicated client-only capture component; release camera/microphone tracks on stop or unmount, including late permission results, so locking the vault ends capture and recordings use the existing encrypted-file pipeline.
- Evidence export is one client-side .zip (fflate) with report.html, manifest.json, SHA256SUMS.txt, evidence/ (stored uncompressed, byte-identical) and proofs/*.ots — browsers block multi-file download bursts and lawyers need one verifiable bundle.
- Multi-GB files use 8 MiB AES-GCM chunks and incremental SHA-256; IndexedDB stores chunk Blobs/manifests, and backup, restore, preview and ZIP export stream Blob slices rather than whole-file array buffers. Keep legacy whole-file decryption readable; OCR/transcription are capped at 256 MiB.
- OCR runs on-device with tesseract.js using same-origin engine/model files prepared at build time; results live in Receipt.ocrText for local search and the worker is terminated on lock, so offline recognition never needs a CDN.
- Speech transcription runs on-device (Whisper via @huggingface/transformers in src/lib/receipts/transcribe.worker.ts) with the ONNX engine served same-origin from public/asr (copied at build); only public model weights are fetched once and browser-cached, results live in Receipt.transcript, and the worker is terminated on lock — audio never leaves the device.
- Duress passcode opens a separate, fully working decoy vault in its own IndexedDB ("receipts-cache") with its own key; unlock always runs two key derivations so timing doesn't reveal whether one exists, and nothing in the decoy UI mentions the real vault.
- Screenshot region selection crops the captured PNG pixel-for-pixel at native resolution (no scaling) before it enters the encryption pipeline.
- App-shell offline support uses vite-plugin-pwa generateSW and only src/lib/pwa.ts may register it; dev, editor previews, frames and ?sw=off unregister it to prevent stale previews.
- Portable deployment uses TanStack's prerendered SPA shell in dist/client and an HTML fallback; it needs no vault server because evidence stays browser-encrypted.
- SafetyEffects handles notification dismissal on lock and the double-Escape quick-hide shortcut outside Gate so safety cleanup also runs on the locked screen.
- Cases are names stored on each Receipt (`cases`), so they're encrypted and backed up with the receipt and survive restore; case timelines/exports derive from receipts in src/lib/receipts/cases.ts rather than a separate store.
- Restore tracks the relays that actually returned each gift-wrap and merges confirmations into existing receipts; backup status treats file and record confirmations independently to avoid claiming partial backups are local-only.
- Donations are a plain link to the maintainer's Buy Me a Coffee page (src/components/receipts/Donate.tsx); never load the vendor's embed script, because a third-party CDN call from every page leaks visitor traffic and breaks offline use.
- Timestamp proofs are parsed/evaluated with the browser-safe open-source OTS library; only allowlisted calendars and two agreeing Bitcoin explorers are contacted, and block-header hashes/Merkle roots are checked locally — never treat a submitted or remotely claimed proof as confirmed.
- Automatic timestamp jobs only run unlocked/online with the privacy setting enabled, back off per receipt, and abort on lock/disable/unmount; upgraded proofs are encrypted and relay-backed up, while verification claims stay local and are discarded on restore so another device verifies independently.
- Library and case dossier exports share a timestamp review dialog and include block details plus the completed .ots bytes; report proof dates as existence bounds, not incident dates, because the two are not equivalent.
- Imported and on-device transcripts share encrypted transcript revisions and record-only Nostr backup; local relay acknowledgements are excluded from publication, pending revisions retry unlocked/online, and restore merges transcript revisions independently of date/proof changes. Long audio is transcribed in 10-minute windows to bound memory.
- Nostr records whose gift wrap exceeds 30 KB are split into signed-record parts (relay.primal.net rejects larger gift wraps, nos.lol ~128 KB), and a relay counts as a backup only after it returns every part on read-back, because relay.damus.io answers OK to gift wraps without serving them.
