# Capture evidence
- [x] Add a dedicated Record video tab with in-browser camera/audio recording and encrypted saving.
- [x] Verify video recording, permission errors, and cleanup on lock with tests and desktop/mobile checks (simulated camera/microphone; physical devices unverified).
- [x] Add screen recording with available system/tab audio and optional microphone.
- [x] Add native-resolution PNG screenshots and clear consent/platform limits.
- [x] Verify capture, saving, and cleanup with tests and desktop/mobile checks (simulated shared source; real Teams/OS audio unverified).- [x] Dedicated audio recorder with level meter, timer, playback review and cleanup on lock (simulated microphone).
- [x] Single .zip evidence dossier: report, manifest.json, SHA256SUMS.txt, originals, .ots proofs.
- [x] On-device OCR of images with search and "Text in image" snippets.- [x] Screenshot region selection (native-pixel crop).
- [x] Duress passcode opening a separate decoy vault.

# Brand and icons
- [x] Draw a brand mark (wax seal with a torn-edge receipt) and derive the browser tab icon, home-screen icon and install icons from it.
- [ ] Replace the header's generic shield glyph with the brand mark; needs the owner's call on the header layout.

# Offline and open source
- [x] Configure guarded offline installation with bundled fonts and OCR resources.
- [x] Add MIT license, deployment instructions, and Docker self-hosting.
- [x] Verify same-origin OCR, disconnected save/lock/unlock/search/export, and preview worker safeguards (29 tests passed).
- [ ] Verify generated production sw.js, offline reopening, and Docker deployment; blocked until production build artifacts are available (preview does not emit/register a worker).
- [ ] Publish source repository; requires the owner's repository connection and visibility choice.
