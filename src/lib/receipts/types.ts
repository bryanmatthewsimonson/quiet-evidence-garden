export const CATEGORIES = [
  { value: "workplace", label: "Workplace" },
  { value: "family", label: "Family" },
  { value: "discrimination", label: "Discrimination" },
  { value: "no-investigation", label: "Failure to investigate" },
  { value: "other", label: "Other" },
] as const;

export type Category = (typeof CATEGORIES)[number]["value"];
export type ReceiptKind = "text" | "image" | "audio" | "video" | "email" | "file";

export interface TimestampCheck { at: number; status: "checked" | "offline" | "error" }
export interface BitcoinVerification {
  height: number;
  blockHash: string;
  blockTime: number;
  verifiedAt: number;
  sources: string[];
  proofSha256: string;
}

export const CHUNKED_FILE_FORMAT = "aes-gcm-chunked-v1" as const;

export interface ReceiptFile {
  name: string;
  type: string;
  size: number;
  /** sha256 of the encrypted blob — its address on Blossom servers */
  encSha256: string;
  /** base64 AES-256 key for this file */
  keyB64: string;
  /** Blossom servers that confirmed the upload */
  servers: string[];
  /** New files are encrypted in bounded chunks; absent means the legacy whole-file layout. */
  format?: typeof CHUNKED_FILE_FORMAT;
  chunkSize?: number;
  chunkCount?: number;
  /** IndexedDB chunk group on the device that originally encrypted the file. */
  chunkStoreId?: string;
}

export interface Receipt {
  id: string;
  createdAt: number;
  incidentAt: number;
  /** Time of the latest user correction; the original file and capture time never change. */
  incidentUpdatedAt?: number;
  title: string;
  category: Category;
  people: string[];
  notes: string;
  kind: ReceiptKind;
  /** sha256 fingerprint of the original, unmodified content */
  sha256: string;
  file: ReceiptFile;
  /** Extracted searchable text (local only, never published) */
  text?: string;
  /** Text read from an image by on-device OCR (local search only) */
  ocrText?: string;
  /** "[mm:ss] words" lines, transcribed on device or imported; included in the encrypted Nostr record */
  transcript?: string;
  /** Encrypted transcript revision shared by imports and speech recognition. */
  transcriptUpdatedAt?: number;
  /** Local acknowledgement of the transcript revision accepted by a relay. Never published. */
  transcriptSyncedAt?: number;
  /** Local: a relay returned that revision when read back, not just answered "OK". Never published. */
  transcriptReadBack?: boolean;
  /** base64 .ots proof */
  otsB64?: string;
  /** Local verification only: never trust a remote claim of confirmation. */
  otsVerification?: BitcoinVerification;
  otsCheck?: TimestampCheck;
  /** Signed Nostr attestation event (JSON) */
  signedEvent?: string;
  relays?: string[];
  /** Names of the cases this receipt belongs to */
  cases?: string[];
}

export interface Settings {
  relays: string[];
  blossom: string[];
  automaticTimestamps?: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  automaticTimestamps: true,
  relays: ["wss://relay.damus.io", "wss://nos.lol", "wss://relay.primal.net"],
  blossom: ["https://blossom.primal.net", "https://nostr.download", "https://blossom.band"],
};

export function kindFromMime(type: string, name: string): ReceiptKind {
  if (type.startsWith("image/")) return "image";
  if (type.startsWith("audio/")) return "audio";
  if (type.startsWith("video/")) return "video";
  if (type === "message/rfc822" || name.toLowerCase().endsWith(".eml")) return "email";
  if (type.startsWith("text/")) return "text";
  return "file";
}
