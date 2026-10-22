# Receipts — Private, Tamper-Evident Evidence Locker on Nostr

## What it does
People save proof of abuse (texts, emails, screenshots, audio, video, meeting notes, transcripts) at full quality. Everything is encrypted on their own device before it leaves, stored across several independent servers, searchable only by them, and shareable only when they choose (for example with a lawyer, HR, or a court). Every item gets a provable "captured at" timestamp, so a record built up over months still holds up.

## Important guidance for users (built into onboarding)
- Capture on a **personal phone or computer**, not a work device or work Wi-Fi. Employers can legally monitor their own devices and networks, and getting around their security controls can create legal trouble for the victim. Receipts avoids that problem: it never needs to touch work systems.
- Record "the screen" safely: photograph a work screen with a personal phone, forward personal copies, or use the phone's share button to send items into Receipts.
- Recording laws differ by place (one-party vs. two-party consent). Show a short notice before audio and video capture.
- A "quick hide" mode and a neutral app icon/name option, for family-abuse situations where someone might check the phone.

## The stack

```text
 Personal device (installable web app, works offline)
 ┌───────────────────────────────────────────────┐
 │ Capture: camera, mic, files, paste, share     │
 │ Encrypt every file locally (AES-256-GCM)      │
 │ Local search index (decrypted only on device) │
 │ Optional on-device transcription / OCR        │
 └──────────────┬────────────────────┬───────────┘
                │ encrypted files    │ encrypted, signed records
                v                    v
      Blossom file servers     Nostr relays (several, user-chosen)
      (2-3 mirrors)            + OpenTimestamps proof (Bitcoin-anchored)
```

1. **Identity — Nostr keys.** A key is created on the device on first launch (no email, no account, nothing to subpoena from us). Supports existing Nostr signers (browser extension, remote "bunker" signer). Recovery phrase backup shown up front.
2. **Records — encrypted Nostr events.** Each receipt is a private event encrypted to the user's own key (NIP-44), wrapped so relays can't see type, date, or tags (NIP-59 gift wrap style). Holds: title, who/what/where, category (workplace, family, discrimination, failure to investigate), notes, the file's fingerprint (SHA-256) and decryption key.
3. **Files — Blossom.** Original full-resolution photos, audio, video, and email files (.eml) are encrypted in the browser, then uploaded to several Blossom servers. Servers only see random encrypted bytes. Large videos upload in chunks and resume after interruption.
4. **Proof it wasn't altered.** File fingerprint + Nostr signature + OpenTimestamps proof (NIP-03) gives independent evidence of when the item existed and that it hasn't changed since. Original metadata (EXIF, email headers) is preserved, never stripped.
5. **Search — on device only.** A local index (IndexedDB + full-text search) over notes, extracted email/text content, OCR of screenshots, and transcripts. Filter by person, category, date range, type. Timeline view to show patterns over time.
6. **Transcription / OCR — on device by default.** In-browser speech-to-text and text recognition so nothing is revealed. A cloud AI option may be offered later, clearly opt-in per item.
7. **Resilience against blocking.** Multiple relays and file servers on different domains; offline queue that syncs later from any network (home, mobile data); optional Tor-friendly relay addresses; one-tap encrypted full export file the user can keep anywhere.
8. **Selective sharing.** Pick items, then either:
   - share them encrypted to a lawyer's Nostr key, or
   - export an "evidence packet": a PDF timeline + original files + fingerprints + timestamp proofs, verifiable by anyone.
9. **No central server of our own.** No Lovable Cloud database — we deliberately hold nothing, which protects users and avoids being a target.

## MVP scope (first build)
- Onboarding: create/import key, recovery backup, safety and consent notices.
- Add receipt: upload/photograph/record/paste text, with category, people involved, date of incident, notes.
- Local encryption, upload to Blossom, publish encrypted record to relays, timestamp proof.
- Library with search, filters, and timeline.
- Item detail with integrity check ("verified unchanged since …").
- Export evidence packet; settings for relays/file servers; quick-hide.

Later: on-device transcription/OCR, share-to-lawyer, phone share-sheet import, email forwarding inbox, mobile app wrappers.

## Technical details
- TanStack Start app, installable as a PWA with offline service worker; mostly client-side.
- Libraries: `nostr-tools` (keys, NIP-44, signing, relay pool), Blossom upload via BUD-02 auth events, WebCrypto for AES-GCM and SHA-256, `idb` for local storage, `minisearch` for search, `opentimestamps` JS for NIP-03, `pdf-lib` for packets; later `@huggingface/transformers` (Whisper) and `tesseract.js`.
- Private key stored in IndexedDB encrypted with a user passcode (PBKDF2/Argon2); NIP-07/NIP-46 supported.
- Record events: replaceable kind with gift-wrap for metadata privacy; deletion via NIP-09 plus key destruction (crypto-shredding).
- Design: calm, serious, trustworthy — dark ink tones, legible serif headings, no playful gradients.
