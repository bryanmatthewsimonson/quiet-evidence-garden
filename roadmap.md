# Capture evidence
- [x] Make arbitrary-file saving explicit; emails, documents, PDFs and unknown file types saved, verified and downloaded byte-identically in Chromium (12 targeted tests passed).
- [x] Fix multi-GB file saving with chunked reading, encryption, local storage and backup (600 MB save verified in Chromium; a real 3 GB file in Edge unverified).
- [x] Add a dedicated Record video tab with in-browser camera/audio recording and encrypted saving.
- [x] Verify video recording, permission errors, and cleanup on lock with tests and desktop/mobile checks (simulated camera/microphone; physical devices unverified).
- [x] Add screen recording with available system/tab audio and optional microphone.
- [x] Add native-resolution PNG screenshots and clear consent/platform limits.
- [x] Verify capture, saving, and cleanup with tests and desktop/mobile checks (simulated shared source; real Teams/OS audio unverified).- [x] Dedicated audio recorder with level meter, timer, playback review and cleanup on lock (simulated microphone).
- [x] Single .zip evidence dossier: report, manifest.json, SHA256SUMS.txt, originals, .ots proofs.
- [x] On-device OCR of images with search and "Text in image" snippets.- [x] Screenshot region selection (native-pixel crop).
- [x] Duress passcode opening a separate decoy vault.
- [x] On-device transcription of audio/video with timestamped transcripts, search snippets and dossier export.

# Safety and cases
- [x] Repair transcript record-only backup/retry and cross-device restore for imported and app-generated transcripts; 88 tests passed, TXT/VTT/SRT imports restored from real default relays in fresh and existing mobile-size profiles. Physical iPhone and the user's long transcripts remain unverified.
- [x] Long transcripts: split records into relay-sized parts and confirm backups by reading them back (Damus accepts but never returns gift wraps; Primal caps them at 32 KB). A 3-hour, 151 KB transcript restored intact from nos.lol and Primal. Physical iPhone restore of the user's transcripts remains unverified.
- [x] Edit incident dates without changing originals/proofs; corrected 2024 date restored from default relays after local-only deletion.
- [x] Request relay deletion with encrypted restore exclusions; same-device and fresh-device restore tested against default relays, desktop/mobile warnings verified, 82 tests passed. Relay erasure remains unprovable; legacy wraps cannot be physically removed and Blossom files are unchanged.
- [x] Automatic OpenTimestamps upgrades, on-device Bitcoin verification, manual checks and privacy switch (two agreeing public block services; not full-node validation).
- [x] Timestamp status on the receipt page only, plus filter and pre-export checking with verified proof details in dossiers (library and case timeline rows carry no timestamp status).
- [x] Stronger gold donation accents; public historical proof verified against live Bitcoin services, pending/automatic/offline checks, lock/unlock, library/case ZIP exports and mobile layouts.
- [x] Correct restored Nostr backup status and refresh relay confirmations for previously restored receipts.
- [x] Remove disguise/camouflage; restore standard passcode locking for all devices while preserving quick hide and Cases.
- [x] Case builder: add receipts to named cases, oldest-first timeline with gaps, people and trend, one-file case dossier export.

# Brand and icons
- [x] Use the plain shield-with-checkmark as the brand mark everywhere: header, browser tab icon, home-screen icon and install icons.
- [x] Optional donation link to the maintainer's Buy Me a Coffee page in Settings and the library footer, as a plain link with no third-party embed script.

# Offline and open source
- [x] Configure guarded offline installation with bundled fonts and OCR resources.
- [x] Add MIT license, deployment instructions, and Docker self-hosting.
- [x] Verify same-origin OCR, disconnected save/lock/unlock/search/export, and preview worker safeguards (29 tests passed).
- [ ] Verify generated production sw.js, offline reopening, and Docker deployment; blocked until production build artifacts are available (preview does not emit/register a worker).
- [ ] Publish source repository; requires the owner's repository connection and visibility choice.

# Large-file verification
- [ ] Retry the 6 GiB encrypted save and on-device read-back in a persistent browser profile with progress logging and the maximum one-hour window; the private test profile hit its storage quota, and remote file-server backup is not covered.
