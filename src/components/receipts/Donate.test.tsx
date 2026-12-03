import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { DONATE_URL, DonateButton, SupportSection } from "./Donate";

afterEach(cleanup);

describe("donation support", () => {
  it("points at the maintainer's Buy Me a Coffee page", () => {
    expect(DONATE_URL).toBe("https://www.buymeacoffee.com/BryanMatthewSimonson");
  });

  it("opens the donation page in a new tab without leaking the referrer", () => {
    render(<DonateButton />);
    const link = document.querySelector("a");
    expect(link).not.toBeNull();
    expect(link?.getAttribute("href")).toBe(DONATE_URL);
    expect(link?.getAttribute("target")).toBe("_blank");
    expect(link?.getAttribute("rel")).toContain("noopener");
  });

  it("never injects a third-party donation script", () => {
    render(<SupportSection />);
    expect(document.querySelector("script")).toBeNull();
  });
});
