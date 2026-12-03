import { describe, expect, it } from "vitest";
import { buildTimeline, listCases } from "./cases";
import { isDoubleTap } from "./disguise";
import type { Receipt } from "./types";

const D = 86_400_000;
const r = (id: string, day: number, cases: string[], people: string[] = []): Receipt => ({
  id, createdAt: 0, incidentAt: day * D, title: id, category: "workplace", people, notes: "", kind: "text", sha256: "x",
  file: { name: "m.txt", type: "text/plain", size: 1, encSha256: "e", keyB64: "k", servers: [] }, cases,
});

describe("cases", () => {
  const all = [r("a", 10, ["Boss"], ["Pat"]), r("b", 3, ["Boss", "HR"], ["Pat", "Sam"]), r("c", 50, ["Boss"], ["Pat"]), r("d", 5, [])];
  it("lists each case with its receipt count", () => {
    expect(listCases(all).map((c) => [c.name, c.count])).toEqual([["Boss", 3], ["HR", 1]]);
  });
  it("orders a case oldest first with day gaps and most-named people", () => {
    const t = buildTimeline(all, "Boss");
    expect(t.entries.map((e) => [e.receipt.id, e.daysSincePrevious])).toEqual([["b", null], ["a", 7], ["c", 40]]);
    expect(t.people[0]).toEqual({ name: "Pat", count: 3 });
    expect(t.spanDays).toBe(47);
  });
});

describe("panic shortcut", () => {
  it("fires only for two presses close together", () => {
    expect(isDoubleTap(1000, 1500)).toBe(true);
    expect(isDoubleTap(1000, 2500)).toBe(false);
    expect(isDoubleTap(0, 100)).toBe(false);
  });
});
