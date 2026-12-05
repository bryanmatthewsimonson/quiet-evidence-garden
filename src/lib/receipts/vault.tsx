import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { openDB, type IDBPDatabase } from "idb";
import { generateSecretKey, getPublicKey, nip19 } from "nostr-tools";
import MiniSearch from "minisearch";
import {
  aesDecrypt,
  aesEncrypt,
  decryptFileFromBlob,
  decryptJson,
  deriveKey,
  encryptFileInChunks,
  encryptJson,
  fromB64,
  importFileKey,
  newFileKey,
  sha256Blob,
  toB64,
} from "./crypto";
import { stampDigest } from "./ots";
import { automaticChecksAllowed, checkTimestamp, shouldAutoCheck, timestampStatus } from "./timestamps";
import { normalizeCase } from "./cases";
import { assertInMemoryRead } from "./read-limit";
import { ocrImage, stopOcr } from "./ocr";
import { stopTranscriber, transcribe, type TranscribeProgress } from "./transcribe";
import { downloadBlob, fetchAttestations, publishAttestation, requestRelayDeletion, signAttestation, uploadBlob, type RelayDeletionResult } from "./nostr";
import { editIncidentDate } from "./dates";
import { acknowledgeTranscript, mergeTranscript, transcriptNeedsBackup, withTranscript } from "./transcript-sync";
import { DEFAULT_SETTINGS, kindFromMime, type Category, type Receipt, type Settings } from "./types";

type Status = "loading" | "new" | "locked" | "unlocked";

interface VaultMeta {
  salt: string;
  encSk: string;
}

interface ChunkManifest {
  storageId: string;
  chunkCount: number;
}

type StoredFile = Uint8Array | Blob | ChunkManifest;

function chunkKey(storageId: string, index: number) {
  return `${storageId}:${index}`;
}

function isChunkManifest(value: StoredFile | undefined): value is ChunkManifest {
    return !!value && !(value instanceof Blob) && !(value instanceof Uint8Array) && typeof value.storageId === "string";
}

async function storedFileBlob(d: IDBPDatabase, encSha256: string): Promise<Blob | null> {
  const stored = (await d.get("files", encSha256)) as StoredFile | undefined;
  if (stored instanceof Blob) return stored;
  if (stored instanceof Uint8Array) return new Blob([stored as BlobPart], { type: "application/octet-stream" });
  if (!isChunkManifest(stored)) return null;
  const parts: Blob[] = [];
  for (let index = 0; index < stored.chunkCount; index++) {
    const chunk = (await d.get("chunks", chunkKey(stored.storageId, index))) as Blob | Uint8Array | undefined;
    if (!chunk) return null;
    parts.push(chunk instanceof Blob ? chunk : new Blob([chunk as BlobPart]));
  }
  return new Blob(parts, { type: "application/octet-stream" });
}

async function deleteStoredFile(d: IDBPDatabase, encSha256: string) {
  const stored = (await d.get("files", encSha256)) as StoredFile | undefined;
  if (isChunkManifest(stored)) {
    await Promise.all(Array.from({ length: stored.chunkCount }, (_, index) => d.delete("chunks", chunkKey(stored.storageId, index))));
  }
  await d.delete("files", encSha256);
}

/** Real vault. A duress passcode opens a separate, fully working vault under DECOY. */
const MAIN = "receipts-vault";
const DECOY = "receipts-cache";
const dbs = new Map<string, Promise<IDBPDatabase>>();
function db(name = MAIN) {
  let p = dbs.get(name);
  if (!p) {
    p = openDB(name, 2, {
      upgrade(d) {
        if (!d.objectStoreNames.contains("meta")) d.createObjectStore("meta");
        if (!d.objectStoreNames.contains("records")) d.createObjectStore("records");
        if (!d.objectStoreNames.contains("files")) d.createObjectStore("files");
        if (!d.objectStoreNames.contains("chunks")) d.createObjectStore("chunks");
      },
    });
    dbs.set(name, p);
  }
  return p;
}

async function tryOpen(passcode: string, meta: VaultMeta) {
  try {
    const key = await deriveKey(passcode, fromB64(meta.salt));
    return { key, secret: await aesDecrypt(key, fromB64(meta.encSk)) };
  } catch {
    return null;
  }
}

export interface NewReceiptInput {
  title: string;
  category: Category;
  people: string[];
  notes: string;
  incidentAt: number;
  file?: File | Blob;
  fileName?: string;
  text?: string;
}

interface VaultCtx {
  status: Status;
  npub: string;
  receipts: Receipt[];
  settings: Settings;
  syncing: Set<string>;
  create: (passcode: string, nsec?: string) => Promise<string>;
  unlock: (passcode: string) => Promise<boolean>;
  lock: () => void;
  quickHide: () => void;
  /** Replace the cases a receipt belongs to; re-backs it up in the background. */
  setCases: (id: string, cases: string[]) => Promise<void>;
  addReceipt: (input: NewReceiptInput, onProgress?: (complete: number, total: number) => void) => Promise<Receipt>;
  deleteReceipt: (id: string) => Promise<void>;
  deleteFromRelays: (id: string) => Promise<RelayDeletionResult>;
  setIncidentDate: (id: string, incidentAt: number) => Promise<void>;
  resync: (id: string) => Promise<void>;
  getFile: (r: Receipt) => Promise<Uint8Array | null>;
  getFileBlob: (r: Receipt) => Promise<Blob | null>;
  saveSettings: (s: Settings) => Promise<void>;
  restore: () => Promise<{ added: number; updated: number }>;
  search: (q: string) => string[] | null;
  exportNsec: () => string;
  wipe: () => Promise<void>;
  reading: Set<string>;
  readText: (id: string) => Promise<void>;
  /** Replace a recording's transcript with one the user provides, then back up the record. */
  setTranscript: (id: string, transcript: string) => Promise<boolean>;
  backupTranscript: (id: string) => Promise<boolean>;
  /** Live progress of on-device transcription, by receipt id */
  transcribing: Map<string, TranscribeProgress>;
  checkingTimestamps: Set<string>;
  checkTimestamps: (ids: string[]) => Promise<Receipt[]>;
  hasDuress: boolean;
  setDuress: (passcode: string | null) => Promise<void>;
}

const Ctx = createContext<VaultCtx | null>(null);

export function useVault() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useVault outside VaultProvider");
  return v;
}

export function VaultProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>("loading");
  const [sk, setSk] = useState<Uint8Array | null>(null);
  const [mk, setMk] = useState<CryptoKey | null>(null);
  const [receipts, setReceipts] = useState<Receipt[]>([]);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [syncing, setSyncing] = useState<Set<string>>(new Set());
  const [reading, setReading] = useState<Set<string>>(new Set());
  const backupRecordRef = useRef<((id: string) => Promise<boolean>) | null>(null);
  const recordJobs = useRef(new Map<string, CryptoKey>());
  const [transcribing, setTranscribing] = useState<Map<string, TranscribeProgress>>(new Map());
  const asrUsed = useRef(false);
  const [duressSet, setDuressSet] = useState(false);
  const [checkingTimestamps, setCheckingTimestamps] = useState<Set<string>>(new Set());
  const timestampJobs = useRef(new Map<string, AbortController>());
  const timestampGeneration = useRef(0);
  const receiptsRef = useRef(receipts);
  receiptsRef.current = receipts;
  const syncingRef = useRef(syncing);
  syncingRef.current = syncing;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const space = useRef(MAIN);
  const mkRef = useRef<CryptoKey | null>(null);
  const store = () => db(space.current);

  useEffect(() => {
    (async () => {
      const d = await db();
      const meta = await d.get("meta", "vault");
      const s = await d.get("meta", "settings");
      if (s) setSettings({ ...DEFAULT_SETTINGS, ...s as Settings });
      setDuressSet(!!(await d.get("meta", "duress")));
      setStatus(meta ? "locked" : "new");
    })();
  }, []);

  const loadAll = useCallback(async (key: CryptoKey) => {
    const d = await store();
    const blobs = (await d.getAll("records")) as Uint8Array[];
    const list = await Promise.all(blobs.map((b) => decryptJson<Receipt>(key, b)));
    list.sort((a, b) => b.incidentAt - a.incidentAt);
    receiptsRef.current = list;
    setReceipts(list);
  }, []);

  const putRecord = useCallback(
    async (r: Receipt, key = mk) => {
      if (!key) throw new Error("locked");
      // Work finishing after lock (or in the other vault) must not leak back in.
      if (key !== mkRef.current) return;
      const d = await store();
      const encrypted = await encryptJson(key, r);
      if (key !== mkRef.current) return;
      await d.put("records", encrypted, r.id);
      if (key !== mkRef.current) return;
      receiptsRef.current = [r, ...receiptsRef.current.filter((p) => p.id !== r.id)];
      setReceipts((prev) => {
        const next = [r, ...prev.filter((p) => p.id !== r.id)];
        next.sort((a, b) => b.incidentAt - a.incidentAt);
        return next;
      });
    },
    [mk],
  );

  const create = useCallback(async (passcode: string, nsec?: string) => {
    let secret: Uint8Array;
    if (nsec) {
      const dec = nip19.decode(nsec.trim());
      if (dec.type !== "nsec") throw new Error("That isn't an nsec key");
      secret = dec.data;
    } else secret = generateSecretKey();
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const key = await deriveKey(passcode, salt);
    const meta: VaultMeta = { salt: toB64(salt), encSk: toB64(await aesEncrypt(key, secret)) };
    await (await db()).put("meta", meta, "vault");
    space.current = MAIN;
    mkRef.current = key;
    setSk(secret);
    setMk(key);
    setReceipts([]);
    setStatus("unlocked");
    return nip19.nsecEncode(secret);
  }, []);

  const unlock = useCallback(
    async (passcode: string) => {
      const d = await db();
      const meta = (await d.get("meta", "vault")) as VaultMeta;
      const duress = (await d.get("meta", "duress")) as VaultMeta | undefined;
      // Always run two key derivations so timing doesn't reveal whether a duress passcode exists.
      const [real, fake] = await Promise.all([tryOpen(passcode, meta), tryOpen(passcode, duress ?? meta)]);
      const hit = real ?? (duress ? fake : null);
      if (!hit) return false;
      space.current = real ? MAIN : DECOY;
      mkRef.current = hit.key;
      setSk(hit.secret);
      setMk(hit.key);
      await loadAll(hit.key);
      setStatus("unlocked");
      return true;
    },
    [loadAll],
  );

  const lock = useCallback(() => {
    mkRef.current = null;
    timestampGeneration.current++;
    for (const job of timestampJobs.current.values()) job.abort();
    timestampJobs.current.clear();
    setCheckingTimestamps(new Set());
    receiptsRef.current = [];
    space.current = MAIN;
    void stopOcr();
    stopTranscriber();
    setReading(new Set());
    setTranscribing(new Map());
    setSk(null);
    setMk(null);
    setReceipts([]);
    setStatus("locked");
  }, []);

  const quickHide = useCallback(() => {
    lock();
    window.location.replace("https://www.google.com/search?q=weather+today");
  }, [lock]);

  const sync = useCallback(
    async (r: Receipt, key: CryptoKey, secret: Uint8Array, s: Settings) => {
      setSyncing((p) => new Set(p).add(r.id));
      try {
        const d = await store();
        const blob = await storedFileBlob(d, r.file.encSha256);
        let next = { ...r };
        if (blob) {
          const servers = await uploadBlob(secret, s.blossom, blob, r.file.encSha256);
          next.file = { ...next.file, servers: [...new Set([...r.file.servers, ...servers])] };
        }
        if (key !== mkRef.current) return next;
        if (!next.otsB64 && settingsRef.current.automaticTimestamps !== false && !timestampJobs.current.has(r.id)) {
          const controller = new AbortController();
          timestampJobs.current.set(r.id, controller);
          const ots = await stampDigest(r.sha256, controller.signal).catch(() => null);
          if (timestampJobs.current.get(r.id) === controller) timestampJobs.current.delete(r.id);
          if (ots) next.otsB64 = toB64(ots);
        }
        if (key !== mkRef.current) return next;
        const current = receiptsRef.current.find((x) => x.id === r.id);
        if (!current) return next;
        next = { ...current, file: next.file, ...(current.otsB64 ? { otsB64: current.otsB64 } : next.otsB64 ? { otsB64: next.otsB64 } : {}) };
        const signed = signAttestation(secret, next);
        const relays = await publishAttestation(secret, signed, s.relays);
        const latest = receiptsRef.current.find((x) => x.id === r.id);
        if (!latest || key !== mkRef.current) return next;
        next = { ...acknowledgeTranscript(latest, next, relays), file: next.file, ...(latest.otsB64 ? {} : next.otsB64 ? { otsB64: next.otsB64 } : {}), ...(relays.length ? { signedEvent: JSON.stringify(signed) } : {}), relays: [...new Set([...(latest.relays ?? []), ...relays])] };
        await putRecord(next, key);
        return next;
      } finally {
        setSyncing((p) => {
          const n = new Set(p);
          n.delete(r.id);
          return n;
        });
      }
    },
    [putRecord],
  );

  const checkTimestamps = useCallback(async (ids: string[]) => {
    const key = mkRef.current;
    const generation = timestampGeneration.current;
    if (!key || !sk) return [];
    const results: Receipt[] = [];
    for (const id of [...new Set(ids)]) {
      if (key !== mkRef.current || generation !== timestampGeneration.current) break;
      const r = receiptsRef.current.find((x) => x.id === id);
      if (!r || timestampJobs.current.has(id)) continue;
      const controller = new AbortController();
      timestampJobs.current.set(id, controller);
      setCheckingTimestamps((p) => new Set(p).add(id));
      try {
        let input = r;
        if (!navigator.onLine) throw new Error("offline");
        if (!input.otsB64) {
          const proof = await stampDigest(input.sha256, controller.signal);
          if (!proof) throw new Error("No calendar reached");
          const otsB64 = toB64(proof);
          const latest = receiptsRef.current.find((x) => x.id === id);
          if (!latest || key !== mkRef.current || controller.signal.aborted) continue;
          input = { ...latest, otsB64 };
          await putRecord(input, key);
        }
        const result = await checkTimestamp(input, controller.signal);
        const latest = receiptsRef.current.find((x) => x.id === id);
        if (!latest || key !== mkRef.current || controller.signal.aborted) continue;
        const { otsVerification: _old, ...rest } = latest;
        const next: Receipt = { ...rest, ...result };
        await putRecord(next, key);
        results.push(next);
        if (next.otsB64 !== r.otsB64) {
          // Back up the upgraded proof without uploading the unchanged file again.
          const signed = signAttestation(sk, next);
          void publishAttestation(sk, signed, settingsRef.current.relays).then(async (relays) => {
            const current = receiptsRef.current.find((x) => x.id === id);
            if (!current || key !== mkRef.current) return;
            if (!relays.length) return;
            await putRecord({ ...acknowledgeTranscript(current, next, relays), signedEvent: JSON.stringify(signed), relays: [...new Set([...(current.relays ?? []), ...relays])] }, key);
          }).catch(() => undefined);
        }
      } catch {
        const latest = receiptsRef.current.find((x) => x.id === id);
        if (latest && key === mkRef.current && !controller.signal.aborted) {
          const next: Receipt = { ...latest, otsCheck: { at: Date.now(), status: navigator.onLine ? "error" : "offline" } };
          await putRecord(next, key);
          results.push(next);
        }
      } finally {
        if (timestampJobs.current.get(id) === controller) {
          timestampJobs.current.delete(id);
          setCheckingTimestamps((p) => { const next = new Set(p); next.delete(id); return next; });
        }
      }
    }
    return results;
  }, [sk, putRecord]);

  useEffect(() => () => {
    timestampGeneration.current++;
    for (const job of timestampJobs.current.values()) job.abort();
    timestampJobs.current.clear();
  }, []);

  useEffect(() => {
    if (status !== "unlocked" || settings.automaticTimestamps === false) return;
    const run = (force = false) => {
      if (!automaticChecksAllowed(settingsRef.current, !!mkRef.current, navigator.onLine)) return;
      const ids = receiptsRef.current.filter((r) => !syncingRef.current.has(r.id) && (force ? timestampStatus(r) !== "confirmed" : shouldAutoCheck(r, Date.now()))).map((r) => r.id);
      void checkTimestamps(ids);
    };
    const onOnline = () => run(true);
    const timer = setTimeout(() => run(), 2000);
    const interval = setInterval(() => run(), 60000);
    window.addEventListener("online", onOnline);
    return () => {
      clearTimeout(timer);
      clearInterval(interval);
      window.removeEventListener("online", onOnline);
      timestampGeneration.current++;
      for (const job of timestampJobs.current.values()) job.abort();
      timestampJobs.current.clear();
      setCheckingTimestamps(new Set());
    };
  }, [status, settings.automaticTimestamps, checkTimestamps]);

  const addReceipt = useCallback(
    async (input: NewReceiptInput, onProgress?: (complete: number, total: number) => void) => {
      if (!mk || !sk) throw new Error("locked");
      const source = input.file ?? new Blob([input.text ?? ""], { type: "text/plain" });
      const name = input.file ? input.fileName ?? (input.file instanceof File ? input.file.name : "recording") : "message.txt";
      const type = input.file ? input.file.type || "application/octet-stream" : "text/plain";
      const { key, raw } = await newFileKey();
      const chunkStoreId = crypto.randomUUID();
      const d = await store();
      const enc = await encryptFileInChunks(key, source, async (index, chunk) => {
        if (mkRef.current !== mk) throw new Error("Vault locked during save");
        await d.put("chunks", chunk, chunkKey(chunkStoreId, index));
      }, onProgress);
      const manifest: ChunkManifest = { storageId: chunkStoreId, chunkCount: enc.chunkCount };
      await d.put("files", manifest, enc.encSha256);
      const kind = kindFromMime(type, name);
      let text = input.text;
      if (!text && (kind === "text" || kind === "email") && source.size < 2_000_000) {
        text = await source.text();
      }
      const r: Receipt = {
        id: crypto.randomUUID(),
        createdAt: Date.now(),
        incidentAt: input.incidentAt,
        title: input.title.trim() || name,
        category: input.category,
        people: input.people,
        notes: input.notes,
        kind,
        sha256: enc.sha256,
        ...(text ? { text } : {}),
        file: {
          name, type, size: enc.size, encSha256: enc.encSha256, keyB64: toB64(raw), servers: [],
          format: enc.format, chunkSize: enc.chunkSize, chunkCount: enc.chunkCount, chunkStoreId,
        },
      };
      await putRecord(r);
      const vaultKey = mk;
      void sync(r, mk, sk, settings)
        .catch(() => r)
        .then((next) => runOcr(next, vaultKey));
      return r;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [mk, sk, settings, putRecord, sync],
  );

  const setCases = useCallback(
    async (id: string, cases: string[]) => {
      const r = receipts.find((x) => x.id === id);
      if (!r || !mk || !sk) return;
      const clean = [...new Set(cases.map(normalizeCase).filter(Boolean))];
      const next: Receipt = { ...r, cases: clean };
      await putRecord(next, mk);
      void sync(next, mk, sk, settings).catch(() => undefined);
    },
    [receipts, mk, sk, settings, putRecord, sync],
  );

  const resync = useCallback(
    async (id: string) => {
      const r = receipts.find((x) => x.id === id);
      if (r && mk && sk) await sync(r, mk, sk, settings);
    },
    [receipts, mk, sk, settings, sync],
  );

  const deleteReceipt = useCallback(async (id: string) => {
    const d = await store();
    const r = receipts.find((x) => x.id === id);
    receiptsRef.current = receiptsRef.current.filter((x) => x.id !== id);
    setReceipts((p) => p.filter((x) => x.id !== id));
    timestampJobs.current.get(id)?.abort();
    await d.delete("records", id);
    if (r) await deleteStoredFile(d, r.file.encSha256);
    receiptsRef.current = receiptsRef.current.filter((x) => x.id !== id);
    setReceipts((p) => p.filter((x) => x.id !== id));
  }, [receipts]);

  const deleteFromRelays = useCallback(async (id: string) => {
    const key = mkRef.current;
    const r = receiptsRef.current.find((item) => item.id === id);
    if (!key || !sk || !r) throw new Error("Unlock the receipt first.");
    if (syncingRef.current.has(id)) throw new Error("Wait for the current backup to finish, then try again.");
    const d = await store();
    const result = await requestRelayDeletion(sk, id, [...new Set([...settingsRef.current.relays, ...(r.relays ?? [])])]);
    if (key !== mkRef.current) throw new Error("Vault locked. Unlock and retry to remove the local copy.");
    const encrypted = await d.get("meta", "deleted-receipts") as Uint8Array | undefined;
    const ids = encrypted ? await decryptJson<string[]>(key, encrypted) : [];
    await d.put("meta", await encryptJson(key, [...new Set([...ids, id])]), "deleted-receipts");
    await deleteReceipt(id);
    return result;
  }, [sk, deleteReceipt]);

  const getFileBlob = useCallback(
    async (r: Receipt) => {
      const d = await store();
      let blob = await storedFileBlob(d, r.file.encSha256);
      if (!blob) {
        const fetched = await downloadBlob(
          [...new Set([...r.file.servers, ...settings.blossom])],
          r.file.encSha256,
        );
        if (!fetched || (await sha256Blob(fetched)) !== r.file.encSha256) return null;
        blob = fetched;
        await d.put("files", blob, r.file.encSha256);
      }
      return decryptFileFromBlob(await importFileKey(fromB64(r.file.keyB64)), blob, r.file);
    },
    [settings],
  );

  // OCR and audio decoding require contiguous memory; preview and ZIP export do not.
  const getFile = useCallback(
    async (r: Receipt) => {
      assertInMemoryRead(r.file.size);
      const blob = await getFileBlob(r);
      return blob ? new Uint8Array(await blob.arrayBuffer()) : null;
    },
    [getFileBlob],
  );

  /** Read text out of an image on this device and store it for local search only. */
  const runOcr = useCallback(
    async (r: Receipt, key: CryptoKey, manual = false) => {
      const speech = r.kind === "audio" || r.kind === "video";
      if ((r.kind !== "image" && !speech) || key !== mkRef.current) return;
      // Transcribe new recordings automatically only once the speech model has been fetched by choice.
      if (speech && !manual && !asrUsed.current) return;
      setReading((p) => new Set(p).add(r.id));
      try {
        const bytes = await getFile(r);
        if (!bytes || key !== mkRef.current) return;
        if (speech) {
          asrUsed.current = true;
          const transcript = await transcribe(bytes, (p) => {
            if (key === mkRef.current) setTranscribing((m) => new Map(m).set(r.id, p));
          });
          const latest = receiptsRef.current.find((x) => x.id === r.id);
          if (latest && key === mkRef.current) {
            await putRecord(withTranscript(latest, transcript), key);
            void backupRecordRef.current?.(r.id);
          }
        } else {
          const ocrText = await ocrImage(bytes, r.file.type);
          const latest = receiptsRef.current.find((x) => x.id === r.id);
          if (latest) await putRecord({ ...latest, ocrText }, key);
        }
      } catch (e) {
        // Best-effort; the evidence itself is already saved. Report it only when asked for directly.
        if (manual && key === mkRef.current) throw e;
      } finally {
        setReading((p) => {
          const n = new Set(p);
          n.delete(r.id);
          return n;
        });
        setTranscribing((m) => {
          const n = new Map(m);
          n.delete(r.id);
          return n;
        });
      }
    },
    [getFile, putRecord],
  );

  /** Re-publish only the encrypted record (e.g. a new transcript) without re-uploading the file. */
  const backupRecord = useCallback(async (id: string): Promise<boolean> => {
    const key = mkRef.current;
    const r = receiptsRef.current.find((x) => x.id === id);
    if (!key || !sk || !r || !navigator.onLine || recordJobs.current.get(id) === key) return false;
    recordJobs.current.set(id, key);
    setSyncing((p) => new Set(p).add(id));
    try {
      const signed = signAttestation(sk, r);
      const relays = await publishAttestation(sk, signed, settingsRef.current.relays);
      const current = receiptsRef.current.find((x) => x.id === id);
      if (!current || key !== mkRef.current || !relays.length) return false;
      await putRecord({ ...acknowledgeTranscript(current, r, relays), signedEvent: JSON.stringify(signed), relays: [...new Set([...(current.relays ?? []), ...relays])] }, key);
      return !transcriptNeedsBackup(receiptsRef.current.find((x) => x.id === id) ?? current);
    } catch { return false; }
    finally {
      if (recordJobs.current.get(id) === key) {
        recordJobs.current.delete(id);
        if (key === mkRef.current) setSyncing((p) => { const next = new Set(p); next.delete(id); return next; });
      }
    }
  }, [sk, putRecord]);
  backupRecordRef.current = backupRecord;

  useEffect(() => {
    if (status !== "unlocked") return;
    let stopped = false;
    const run = async () => {
      const key = mkRef.current;
      if (!key || !navigator.onLine) return;
      for (const r of receiptsRef.current) {
        if (stopped || key !== mkRef.current || !navigator.onLine) break;
        if (transcriptNeedsBackup(r) && !syncingRef.current.has(r.id)) await backupRecord(r.id);
      }
    };
    const onOnline = () => { void run(); };
    const timer = setTimeout(onOnline, 2000);
    const interval = setInterval(onOnline, 60000);
    window.addEventListener("online", onOnline);
    return () => { stopped = true; clearTimeout(timer); clearInterval(interval); window.removeEventListener("online", onOnline); };
  }, [status, backupRecord, settings.relays]);

  const setIncidentDate = useCallback(async (id: string, incidentAt: number) => {
    const key = mkRef.current;
    const r = receiptsRef.current.find((item) => item.id === id);
    if (!key || !r) throw new Error("Unlock the receipt first.");
    await putRecord(editIncidentDate(r, incidentAt), key);
    void backupRecord(id);
  }, [putRecord, backupRecord]);

  const setTranscript = useCallback(async (id: string, transcript: string) => {
    const key = mkRef.current;
    const r = receiptsRef.current.find((x) => x.id === id);
    if (!key || !r) throw new Error("Unlock the receipt first.");
    await putRecord(withTranscript(r, transcript), key);
    return backupRecord(id);
  }, [putRecord, backupRecord]);

  const readText = useCallback(
    async (id: string) => {
      const r = receipts.find((x) => x.id === id);
      if (r && mk) await runOcr(r, mk, true);
    },
    [receipts, mk, runOcr],
  );

  const setDuress = useCallback(async (passcode: string | null) => {
    // Inside the decoy vault this is a silent no-op so the screen behaves normally.
    if (space.current !== MAIN) return;
    const d = await db();
    const decoy = await db(DECOY);
    await Promise.all([decoy.clear("records"), decoy.clear("files"), decoy.clear("chunks")]);
    if (passcode === null) {
      await d.delete("meta", "duress");
      setDuressSet(false);
      return;
    }
    if (await tryOpen(passcode, (await d.get("meta", "vault")) as VaultMeta)) {
      throw new Error("The duress passcode must be different from your real passcode.");
    }
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const key = await deriveKey(passcode, salt);
    const meta: VaultMeta = { salt: toB64(salt), encSk: toB64(await aesEncrypt(key, generateSecretKey())) };
    await d.put("meta", meta, "duress");
    setDuressSet(true);
  }, []);

  const saveSettings = useCallback(async (s: Settings) => {
    await (await db()).put("meta", s, "settings");
    setSettings(s);
  }, []);

  const restore = useCallback(async () => {
    if (!sk || !mk) return { added: 0, updated: 0 };
    const d = await store();
    const encrypted = await d.get("meta", "deleted-receipts") as Uint8Array | undefined;
    const excluded = new Set(encrypted ? await decryptJson<string[]>(mk, encrypted) : []);
    const found = await fetchAttestations(sk, settings.relays, excluded);
    let n = 0;
    let updated = 0;
    for (const r of found) {
      if (mk !== mkRef.current) break;
      const existing = receiptsRef.current.find((item) => item.id === r.id);
      if (existing) {
        // Repair older restored receipts without replacing local notes/text/cases.
        const relays = [...new Set([...(existing.relays ?? []), ...(r.relays ?? [])])];
        const remoteTime = r.signedEvent ? (JSON.parse(r.signedEvent) as { created_at: number }).created_at : 0;
        const localTime = existing.signedEvent ? (JSON.parse(existing.signedEvent) as { created_at: number }).created_at : 0;
        const newProof = r.otsB64 && r.otsB64 !== existing.otsB64 && remoteTime >= localTime;
        const dated = (r.incidentUpdatedAt ?? 0) > (existing.incidentUpdatedAt ?? 0)
          ? { ...existing, incidentAt: r.incidentAt, incidentUpdatedAt: r.incidentUpdatedAt ?? 0 }
          : existing;
        const corrected = mergeTranscript(dated, r, true);
        if (newProof || corrected.transcript !== existing.transcript || corrected.incidentAt !== existing.incidentAt) updated++;
        if (newProof && r.otsB64) {
          const { otsVerification: _v, otsCheck: _c, ...rest } = corrected;
          await putRecord({ ...rest, otsB64: r.otsB64, signedEvent: r.signedEvent ?? existing.signedEvent ?? "", relays }, mk);
        } else if (corrected !== existing || relays.length > (existing.relays?.length ?? 0)) {
          await putRecord({ ...corrected, relays }, mk);
        }
        continue;
      }
      await putRecord(r, mk);
      n++;
    }
    return { added: n, updated };
  }, [sk, mk, settings, receipts, putRecord]);

  const index = useMemo(() => {
    const ms = new MiniSearch<Receipt & { peopleText: string }>({
      fields: ["title", "notes", "text", "ocrText", "transcript", "peopleText", "category", "fileName"],
      extractField: (doc, field) =>
        field === "fileName" ? doc.file.name : (doc as unknown as Record<string, string>)[field],
      searchOptions: { prefix: true, fuzzy: 0.2, boost: { title: 2, peopleText: 2 } },
    });
    ms.addAll(receipts.map((r) => ({ ...r, peopleText: r.people.join(" ") })));
    return ms;
  }, [receipts]);

  const search = useCallback(
    (q: string) => (q.trim() ? index.search(q).map((h) => h.id as string) : null),
    [index],
  );

  const wipe = useCallback(async () => {
    const d = await db();
    const decoy = await db(DECOY);
    await Promise.all([d.clear("records"), d.clear("files"), d.clear("chunks"), d.clear("meta"), decoy.clear("records"), decoy.clear("files"), decoy.clear("chunks")]);
    mkRef.current = null;
    for (const job of timestampJobs.current.values()) job.abort();
    timestampJobs.current.clear();
    setCheckingTimestamps(new Set());
    receiptsRef.current = [];
    space.current = MAIN;
    setDuressSet(false);
    setSk(null);
    setMk(null);
    setReceipts([]);
    setStatus("new");
  }, []);

  const value: VaultCtx = {
    status,
    npub: sk ? nip19.npubEncode(getPublicKey(sk)) : "",
    receipts,
    settings,
    syncing,
    create,
    unlock,
    lock,
    quickHide,
    setCases,
    addReceipt,
    deleteReceipt,
    deleteFromRelays,
    setIncidentDate,
    resync,
    getFile,
    getFileBlob,
    saveSettings,
    restore,
    search,
    exportNsec: () => (sk ? nip19.nsecEncode(sk) : ""),
    wipe,
    reading,
    readText,
    setTranscript,
    backupTranscript: backupRecord,
    transcribing,
    checkingTimestamps,
    checkTimestamps,
    hasDuress: duressSet && space.current === MAIN,
    setDuress,
  };

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
