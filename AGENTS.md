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
- Receipts is client-only and zero-knowledge: all data is encrypted in the browser (src/lib/receipts) and stored in IndexedDB, Nostr relays (gift-wrapped NIP-44 self-encrypted events) and Blossom servers — never add a central database or send plaintext to any server, because users' safety depends on nobody else holding their evidence.
- The vault UI is mounted under <ClientOnly> in __root; routes read state via useVault(), since IndexedDB/WebCrypto don't exist during SSR.
- Screen capture uses browser permission prompts, native-size PNG frames, and MediaRecorder; capture streams and audio mixing are released on stop/unmount so locking the vault ends capture. Captured files enter the existing local-encryption pipeline, never a central service.
- Camera video capture uses getUserMedia and MediaRecorder in a dedicated client-only capture component; release camera/microphone tracks on stop or unmount, including late permission results, so locking the vault ends capture and recordings use the existing encrypted-file pipeline.
- Evidence export is one client-side .zip (fflate) with report.html, manifest.json, SHA256SUMS.txt, evidence/ (stored uncompressed, byte-identical) and proofs/*.ots — browsers block multi-file download bursts and lawyers need one verifiable bundle.
