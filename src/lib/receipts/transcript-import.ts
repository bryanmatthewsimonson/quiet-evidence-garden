import { clock } from "./transcribe";

const TS = /(?:(\d+):)?(\d{1,2}):(\d{2})(?:[.,]\d+)?/;

function secs(m: RegExpMatchArray): number {
  return Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Number(m[3]);
}

/**
 * Turn an imported transcript (WebVTT, SRT, or plain "[00:01:02] Speaker: words" text)
 * into the app's "[mm:ss] words" lines. Speaker labels are kept as written.
 */
export function parseTranscript(raw: string): string {
  const text = raw.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const cue = /-->/.test(text);
  if (!cue) {
    return text
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean)
      .map((l) => {
        const m = l.match(new RegExp("^[\\[(]?" + TS.source + "[\\])]?\\s*[-–:]?\\s*(.*)$"));
        return m ? `[${clock(secs(m))}] ${m[4]!.trim()}` : l;
      })
      .join("\n");
  }
  const out: string[] = [];
  for (const block of text.split(/\n{2,}/)) {
    const lines = block.split("\n").map((l) => l.trim()).filter(Boolean);
    const at = lines.findIndex((l) => l.includes("-->"));
    if (at < 0) continue;
    const m = lines[at]!.match(TS);
    if (!m) continue;
    let words = lines.slice(at + 1).join(" ");
    // WebVTT voice tags: <v Speaker>words</v>
    words = words.replace(/<v(?:\.[^ >]*)?\s+([^>]+)>/g, "$1: ").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
    if (words) out.push(`[${clock(secs(m))}] ${words}`);
  }
  return out.join("\n");
}
