import { describe, expect, it } from "vitest";
import { parseTranscript } from "./transcript-import";

describe("parseTranscript", () => {
  it("reads WebVTT with speaker voice tags", () => {
    const vtt = "WEBVTT\n\n1\n00:00:01.000 --> 00:00:04.000\n<v Tracy>You never listen.</v>\n\n00:01:05.500 --> 00:01:07.000\n<v Olga>Let's move on.</v>\n";
    expect(parseTranscript(vtt)).toBe("[00:01] Tracy: You never listen.\n[01:05] Olga: Let's move on.");
  });
  it("reads SRT, including hours", () => {
    const srt = "1\n01:02:03,000 --> 01:02:05,000\nSpeaker 1: Hello\nthere\n";
    expect(parseTranscript(srt)).toBe("[1:02:03] Speaker 1: Hello there");
  });
  it("reads plain timestamped lines and keeps other lines", () => {
    expect(parseTranscript("[00:12] Shauna: Noted\nUntimed note")).toBe("[00:12] Shauna: Noted\nUntimed note");
  });
});
