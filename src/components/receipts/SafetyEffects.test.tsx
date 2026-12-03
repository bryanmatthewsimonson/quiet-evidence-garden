import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SafetyEffects } from "./SafetyEffects";

const state = vi.hoisted(() => ({ status: "unlocked", quickHide: vi.fn(), dismiss: vi.fn() }));
vi.mock("@/lib/receipts/vault", () => ({ useVault: () => state }));
vi.mock("sonner", () => ({ toast: { dismiss: state.dismiss } }));

beforeEach(() => { state.status = "unlocked"; vi.clearAllMocks(); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); localStorage.clear(); });

describe("normal locking safety", () => {
  it("retires an enabled disguise preference", () => {
    localStorage.setItem("nt.view", "list");
    render(<SafetyEffects />);
    expect(localStorage.getItem("nt.view")).toBeNull();
  });
  it("dismisses evidence notifications on normal lock", () => {
    state.status = "locked";
    render(<SafetyEffects />);
    expect(state.dismiss).toHaveBeenCalledOnce();
    fireEvent.keyDown(window, { key: "Escape" });
    fireEvent.keyDown(window, { key: "Escape" });
    expect(state.quickHide).not.toHaveBeenCalled();
  });
  it("preserves quick hide for two Escape presses within 800ms", () => {
    const clock = vi.spyOn(Date, "now");
    render(<SafetyEffects />);
    clock.mockReturnValue(1000);
    fireEvent.keyDown(window, { key: "Escape" });
    clock.mockReturnValue(1800);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(state.quickHide).toHaveBeenCalledOnce();
  });
  it("does not quick hide for Escape presses more than 800ms apart", () => {
    const clock = vi.spyOn(Date, "now");
    render(<SafetyEffects />);
    clock.mockReturnValue(1000);
    fireEvent.keyDown(window, { key: "Escape" });
    clock.mockReturnValue(1801);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(state.quickHide).not.toHaveBeenCalled();
  });
});