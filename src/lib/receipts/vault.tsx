import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { openDB, type IDBPDatabase } from "idb";
import { generateSecretKey, getPublicKey, nip19 } from "nostr-tools";
import MiniSearch from "minisearch";
import {
  aesDecrypt,
  aesEncrypt,
  decryptJson,
  deriveKey,
  encryptJson,
  fromB64,
  importFileKey,
  newFileKey,
  sha256Hex,
  toB64,
} from "./crypto";
import { stampDigest } from "./ots";
import { downloadBlob, fetchAttestations, publishAttestation, signAttestation, uploadBlob } from "./nostr";
import { DEFAULT_SETTINGS, kindFromMime, type Category, type Receipt, type Settings } from "./types";

type Status = "loading" | "new" | "locked" | "unlocked";

interface VaultMeta {
  salt: string;
  encSk: string;
}

let dbp: Promise<IDBPDatabase> | null = null;
function db() {
  dbp ??= openDB("receipts-vault", 1, {
    upgrade(d) {
      d.createObjectStore("meta");
      d.createObjectStore("records");
      d.createObjectStore("files");
    },
  });
  return dbp;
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
  addReceipt: (input: NewReceiptInput) => Promise<Receipt>;
  deleteReceipt: (id: string) => Promise<void>;
  resync: (id: string) => Promise<void>;
  getFile: (r: Receipt) => Promise<Uint8Array | null>;
  saveSettings: (s: Settings) => Promise<void>;
  restore: () => Promise<number>;
  search: (q: string) => string[] | null;
  exportNsec: () => string;
  wipe: () => Promise<void>;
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

  useEffect(() => {
    (async () => {
      const d = await db();
      const meta = await d.get("meta", "vault");
      const s = await d.get("meta", "settings");
      if (s) setSettings(s as Settings);
      setStatus(meta ? "locked" : "new");
    })();
  }, []);

  const loadAll = useCallback(async (key: CryptoKey) => {
    const d = await db();
    const blobs = (await d.getAll("records")) as Uint8Array[];
    const list = await Promise.all(blobs.map((b) => decryptJson<Receipt>(key, b)));
    list.sort((a, b) => b.incidentAt - a.incidentAt);
    setReceipts(list);
  }, []);

  const putRecord = useCallback(
    async (r: Receipt, key = mk) => {
      if (!key) throw new Error("locked");
      const d = await db();
      await d.put("records", await encryptJson(key, r), r.id);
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
    setSk(secret);
    setMk(key);
    setReceipts([]);
    setStatus("unlocked");
    return nip19.nsecEncode(secret);
  }, []);

  const unlock = useCallback(
    async (passcode: string) => {
      const meta = (await (await db()).get("meta", "vault")) as VaultMeta;
      try {
        const key = await deriveKey(passcode, fromB64(meta.salt));
        const secret = await aesDecrypt(key, fromB64(meta.encSk));
        setSk(secret);
        setMk(key);
        await loadAll(key);
        setStatus("unlocked");
        return true;
      } catch {
        return false;
      }
    },
    [loadAll],
  );

  const lock = useCallback(() => {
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
        const d = await db();
        const blob = (await d.get("files", r.file.encSha256)) as Uint8Array | undefined;
        let next = { ...r };
        if (blob) {
          const servers = await uploadBlob(secret, s.blossom, blob, r.file.encSha256);
          next.file = { ...next.file, servers: [...new Set([...r.file.servers, ...servers])] };
        }
        if (!next.otsB64) {
          const ots = await stampDigest(r.sha256);
          if (ots) next.otsB64 = toB64(ots);
        }
        const signed = signAttestation(secret, next);
        const relays = await publishAttestation(secret, signed, s.relays);
        next = { ...next, signedEvent: JSON.stringify(signed), relays };
        await putRecord(next, key);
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

  const addReceipt = useCallback(
    async (input: NewReceiptInput) => {
      if (!mk || !sk) throw new Error("locked");
      let bytes: Uint8Array;
      let name: string;
      let type: string;
      if (input.file) {
        bytes = new Uint8Array(await input.file.arrayBuffer());
        name = input.fileName ?? (input.file instanceof File ? input.file.name : "recording");
        type = input.file.type || "application/octet-stream";
      } else {
        bytes = new TextEncoder().encode(input.text ?? "");
        name = "message.txt";
        type = "text/plain";
      }
      const sha = await sha256Hex(bytes);
      const { key, raw } = await newFileKey();
      const enc = await aesEncrypt(key, bytes);
      const encSha = await sha256Hex(enc);
      await (await db()).put("files", enc, encSha);
      const kind = kindFromMime(type, name);
      let text = input.text;
      if (!text && (kind === "text" || kind === "email") && bytes.length < 2_000_000) {
        text = new TextDecoder().decode(bytes);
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
        sha256: sha,
        ...(text ? { text } : {}),
        file: { name, type, size: bytes.length, encSha256: encSha, keyB64: toB64(raw), servers: [] },
      };
      await putRecord(r);
      void sync(r, mk, sk, settings);
      return r;
    },
    [mk, sk, settings, putRecord, sync],
  );

  const resync = useCallback(
    async (id: string) => {
      const r = receipts.find((x) => x.id === id);
      if (r && mk && sk) await sync(r, mk, sk, settings);
    },
    [receipts, mk, sk, settings, sync],
  );

  const deleteReceipt = useCallback(async (id: string) => {
    const d = await db();
    const r = receipts.find((x) => x.id === id);
    await d.delete("records", id);
    if (r) await d.delete("files", r.file.encSha256);
    setReceipts((p) => p.filter((x) => x.id !== id));
  }, [receipts]);

  const getFile = useCallback(
    async (r: Receipt) => {
      const d = await db();
      let blob = (await d.get("files", r.file.encSha256)) as Uint8Array | undefined;
      if (!blob) {
        const fetched = await downloadBlob(
          [...new Set([...r.file.servers, ...settings.blossom])],
          r.file.encSha256,
        );
        if (!fetched || (await sha256Hex(fetched)) !== r.file.encSha256) return null;
        blob = fetched;
        await d.put("files", blob, r.file.encSha256);
      }
      return aesDecrypt(await importFileKey(fromB64(r.file.keyB64)), blob);
    },
    [settings],
  );

  const saveSettings = useCallback(async (s: Settings) => {
    await (await db()).put("meta", s, "settings");
    setSettings(s);
  }, []);

  const restore = useCallback(async () => {
    if (!sk || !mk) return 0;
    const found = await fetchAttestations(sk, settings.relays);
    const have = new Set(receipts.map((r) => r.id));
    let n = 0;
    for (const r of found) {
      if (have.has(r.id)) continue;
      await putRecord(r, mk);
      n++;
    }
    return n;
  }, [sk, mk, settings, receipts, putRecord]);

  const index = useMemo(() => {
    const ms = new MiniSearch<Receipt & { peopleText: string }>({
      fields: ["title", "notes", "text", "peopleText", "category", "fileName"],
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
    await Promise.all([d.clear("records"), d.clear("files"), d.clear("meta")]);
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
    addReceipt,
    deleteReceipt,
    resync,
    getFile,
    saveSettings,
    restore,
    search,
    exportNsec: () => (sk ? nip19.nsecEncode(sk) : ""),
    wipe,
  };

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
