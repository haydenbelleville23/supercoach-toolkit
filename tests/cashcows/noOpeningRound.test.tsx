// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";

import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The 2027 preseason on the real 2027 fixtures, which start at Round 1
 * (no Opening Round): Cash Cows has no Round 0 column, and the +1R / +3R
 * / +5R windows count Rounds 1, 1-3 and 1-5, not Round 0.
 */
vi.hoisted(() => {
  vi.stubEnv("DEBUG_SEASON", "2027");
  vi.stubEnv("PLAYERS_DATA_SEASON", "2027");
  vi.stubEnv("PLAYERS_ARE_SAMPLE", "true");
});

vi.mock("@/data/2026/fixtures-raw.json", async () => {
  const { readFileSync } = await import("node:fs");
  return { default: JSON.parse(readFileSync("data/2027/fixtures-raw.json", "utf8")) };
});

vi.mock("@/data/2026/players-normalised.json", async () => {
  const { readFileSync } = await import("node:fs");
  return { default: JSON.parse(readFileSync("data/2027/players-normalised.sample.json", "utf8")) };
});

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(""),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => "/cash-cows",
}));

import CashCowsPage from "@/app/cash-cows/page";
import { CURRENT_COMPLETED_ROUND } from "@/data/season";
import { getWindowRise, type CashCowProjectedRound } from "@/lib/cashcows";
import { isListedRound, roundHasFixtures } from "@/lib/fixtures";

import { setViewportWidth } from "../helpers/viewport";

beforeEach(() => {
  window.localStorage.clear();
  vi.stubGlobal("fetch", vi.fn());
});

afterEach(cleanup);

describe("Cash Cows without an Opening Round (2027 fixtures)", () => {
  it("is the 2027 preseason with no Round 0 games", () => {
    expect(CURRENT_COMPLETED_ROUND).toBe(-1);
    expect(roundHasFixtures(0)).toBe(false);
    expect(isListedRound(0)).toBe(false);
    expect(isListedRound(1)).toBe(true);
  });

  it("counts the windows from Round 1", () => {
    // $10,000 a game from Round 1; a bye in Round 3.
    const rounds: CashCowProjectedRound[] = [1, 2, 4, 5, 6].map((round, i) => ({
      round, score: 80, price: 300_000 + (i + 1) * 10_000, priceChange: 10_000,
    }));
    expect(getWindowRise(rounds, 300_000, 1, -1, 24)).toEqual({ value: 10_000, games: 1, rounds: 1 });
    expect(getWindowRise(rounds, 300_000, 3, -1, 24)).toEqual({ value: 20_000, games: 2, rounds: 3 });
    expect(getWindowRise(rounds, 300_000, 5, -1, 24)).toEqual({ value: 40_000, games: 4, rounds: 5 });
    // Every round listed (a season with an Opening Round): Round 0 counts, as before.
    expect(getWindowRise(rounds, 300_000, 1, -1, 24, () => true)).toEqual({ value: null, games: 0, rounds: 1 });
  });

  it("has no Round 0 column, and no bye dots in Rounds 1-5 (no club has a bye there)", () => {
    setViewportWidth(1280);
    render(<CashCowsPage />);
    const table = screen.getByRole("table");
    const headers = within(table).getAllByRole("columnheader").map((h) => (h.textContent ?? "").replace(/[↕▲▼]/g, "").trim());
    expect(headers).not.toContain("R0");
    expect(headers).toContain("R1");
    const rows = within(table).getAllByRole("row").slice(1);
    const cells = (header: string) => rows.map((row) => within(row).getAllByRole("cell")[headers.indexOf(header)]);
    // Round 1 is everyone's first game: no price change yet, a plain dash.
    expect(cells("+1R").every((cell) => cell.textContent === "-")).toBe(true);
    // Round 3 is the third game: the first price changes.
    expect(cells("+3R").some((cell) => /\$/.test(cell.textContent ?? ""))).toBe(true);
    for (const header of ["+1R", "+3R", "+5R"]) {
      expect(cells(header).every((cell) => cell.querySelector("[data-bye-window]") === null)).toBe(true);
    }
  });
});
