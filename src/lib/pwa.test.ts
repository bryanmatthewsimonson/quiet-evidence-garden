import { describe, expect, it } from "vitest";
import { refuseOfflineWorker } from "./pwa";

describe("offline worker boundaries", () => {
  it.each(["id-preview--738d06bd-97f6-47ab-82c2-b27a18264d60.lovable.app", "preview-v2--test.gpt-eng.com", "project--test-dev.lovable.app", "a.lovableproject.com", "lovableproject-dev.com", "beta.lovable.dev"])("refuses production preview %s", (host) => {
    expect(refuseOfflineWorker(host, true, false, "")).toBe(true);
  });
  it("allows published and independent hosts", () => {
    expect(refuseOfflineWorker("getreceipts.work", true, false, "")).toBe(false);
    expect(refuseOfflineWorker("quiet-evidence-garden.lovable.app", true, false, "")).toBe(false);
    expect(refuseOfflineWorker("preview-v2--shop.example.com", true, false, "")).toBe(false);
    expect(refuseOfflineWorker("localhost", true, false, "")).toBe(false);
  });
  it("refuses development, frames, and the emergency off switch", () => {
    expect(refuseOfflineWorker("getreceipts.work", false, false, "")).toBe(true);
    expect(refuseOfflineWorker("getreceipts.work", true, true, "")).toBe(true);
    expect(refuseOfflineWorker("getreceipts.work", true, false, "?sw=off")).toBe(true);
  });
});