import { describe, expect, it } from "vitest";
import { clock, formatTranscript, toMono } from "./transcribe";

describe("transcript formatting", () => {
  it("stamps each spoken segment with its time and drops silence markers", () => {
    expect(
      formatTranscript([
        { start: 0, end: 4, text: "  Delete the   recording. " },
        { start: 4, end: 9, text: "[BLANK_AUDIO]" },
        { start: 65.4, end: 70, text: "Don't tell HR." },
      ]),
    ).toBe("[00:00] Delete the recording.\n[01:05] Don't tell HR.");
  });
  it("formats hours for long meetings", () => {
    expect(clock(3725)).toBe("1:02:05");
  });
  it("mixes channels so neither speaker is lost", () => {
    expect(Array.from(toMono([new Float32Array([1, 0]), new Float32Array([0, 1])]))).toEqual([0.5, 0.5]);
  });
});

import { resampleTo16k } from "./transcribe";
describe("resampleTo16k", () => {
  it("keeps duration when downsampling 48 kHz", () => {
    expect(resampleTo16k(new Float32Array(48000), 48000).length).toBe(16000);
  });
});
