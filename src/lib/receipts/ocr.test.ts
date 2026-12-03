import { describe, expect, it } from "vitest";
import { cleanOcrText, snippet } from "./ocr";
import { clampRegion } from "./capture";

describe("OCR text", () => {
  it("collapses noisy whitespace but keeps line breaks", () => {
    expect(cleanOcrText("  You   are\tfired  \n\n\n\nBoss  ")).toBe("You are fired\n\nBoss");
  });
  it("finds a snippet around a query word, case-insensitive", () => {
    expect(snippet("Meeting notes: Dana said DELETE the recording now", "delete", 10)).toBe("…Dana said DELETE the recor…");
    expect(snippet("nothing here", "missing")).toBeNull();
  });
});

describe("screenshot region", () => {
  it("keeps the selected area inside the image at whole native pixels", () => {
    expect(clampRegion({ x: -5, y: 10.4, width: 3000, height: 50.6 }, 1920, 1080)).toEqual({ x: 0, y: 10, width: 1920, height: 51 });
  });
});
