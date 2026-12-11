// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";

import { readFileSync } from "node:fs";

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(""),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => "/privacy",
}));

import PrivacyPage from "@/app/privacy/page";

afterEach(cleanup);

describe("privacy page", () => {
  it("lists the watchlist among what's saved on the device, and says what security reports keep", () => {
    render(<PrivacyPage />);
    expect(screen.getByText(/score overrides, watchlist and settings/)).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Security reports" })).toBeInTheDocument();
  });
});

describe(".env.example", () => {
  it("lists the debug and site settings by name only (no values)", () => {
    // Line endings normalised: a Windows checkout may have CRLF.
    const lines = readFileSync(".env.example", "utf8").split(/\r?\n/).filter((l) => /^[A-Z_]+=/.test(l));
    expect(lines.map((l) => l.split("=")[0])).toEqual(
      expect.arrayContaining(["DEBUG_AS_OF_ROUND", "DEBUG_SEASON", "SHOW_INTERNAL_PAGES", "NEXT_PUBLIC_SITE_URL"]),
    );
    for (const line of lines) expect(line).toMatch(/^[A-Z_]+=$/);
  });
});
