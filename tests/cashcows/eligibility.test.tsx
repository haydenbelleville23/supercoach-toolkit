// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Mid-season (as of Round 10).
vi.hoisted(() => {
  vi.stubEnv("DEBUG_AS_OF_ROUND", "10");
});

import CashCowsPage from "@/app/cash-cows/page";
import { calculateCashCowRows, cashCowHiddenReason, hasBreakeven, isCashCowEligible } from "@/lib/cashcows";
import { CASH_COW_COLUMNS } from "@/lib/cashcows/columnLabels";
import { getScaledRoundContexts } from "@/lib/projector/getScaledRoundContexts";
import { playerRepository } from "@/lib/repository/PlayerRepository";

import { setViewportWidth } from "../helpers/viewport";

const players = playerRepository.getAll();
const listed = () =>
  new Set(calculateCashCowRows(players, "projected", {}, getScaledRoundContexts(), { matchup: true }).map((r) => r.player.id));

beforeEach(() => {
  window.localStorage.clear();
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 503 })));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Cash Cows eligibility (lib/cashcows/eligibility.ts)", () => {
  it("lists every player with at least one score this season (fails if a one-score player is hidden)", () => {
    const shown = listed();
    const oneScore = players.filter((p) => p.recentScores.length === 1);
    expect(oneScore.length).toBeGreaterThan(10);
    expect(oneScore.filter((p) => !shown.has(p.id)).map((p) => p.name)).toEqual([]);

    const scored = players.filter((p) => p.recentScores.length >= 1);
    expect(scored.filter((p) => !shown.has(p.id)).map((p) => p.name)).toEqual([]);
  });

  it("still hides mid-season players who haven't played, with the reason", () => {
    const shown = listed();
    const notPlayed = players.filter((p) => p.games === 0);
    expect(notPlayed.length).toBeGreaterThan(100);
    expect(notPlayed.filter((p) => shown.has(p.id))).toEqual([]);
    expect(new Set(notPlayed.map((p) => cashCowHiddenReason(p)))).toEqual(new Set(["not-played"]));
  });

  it("follows the rule round by round", () => {
    const p = (scores: number[], price = 200_000) => ({ price, games: scores.length, recentScores: scores });
    // Before Round 1 (nothing completed, or just Opening Round): everyone.
    expect(isCashCowEligible(p([]), -1)).toBe(true);
    expect(isCashCowEligible(p([]), 0)).toBe(true);
    expect(isCashCowEligible(p([88]), 0)).toBe(true);
    // From Round 1: one score is enough; none isn't.
    expect(isCashCowEligible(p([]), 1)).toBe(false);
    expect(isCashCowEligible(p([40]), 1)).toBe(true);
    expect(isCashCowEligible(p([40, 50]), 10)).toBe(true);
    // No price: never.
    expect(isCashCowEligible(p([40, 50], Number.NaN), 10)).toBe(false);
    expect(cashCowHiddenReason(p([40], Number.NaN), 10)).toBe("no-price");
    expect(cashCowHiddenReason(p([40, 50]), 10)).toBe("no-rounds-left");
  });

  it("has no breakeven until two scores", () => {
    expect(hasBreakeven({ recentScores: [] })).toBe(false);
    expect(hasBreakeven({ recentScores: [60] })).toBe(false);
    expect(hasBreakeven({ recentScores: [60, 70] })).toBe(true);
  });

  it("projects a one-game player like everyone else, with a BE dash", () => {
    setViewportWidth(1280);
    const one = players
      .filter((p) => p.recentScores.length === 1)
      .sort((a, b) => a.name.localeCompare(b.name))[0];

    render(<CashCowsPage />);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: one.name } });

    const row = within(screen.getByRole("table"))
      .getAllByRole("row")
      .find((r) => r.textContent?.includes(one.name))!;
    expect(row).toBeDefined();
    expect(row.querySelector("[data-hidden-reason]")).toBeNull();

    const cells = within(row).getAllByRole("cell");
    const headers = within(screen.getByRole("table")).getAllByRole("columnheader");
    const col = (name: string) => headers.findIndex((h) => h.textContent?.toLowerCase().startsWith(name.toLowerCase()));
    expect(cells[col("BE")].textContent).toBe("-");
    // Projected values exist (Proj and Peak $ are numbers, not dashes).
    expect(cells[col("Proj")].textContent).toMatch(/\d/);
    expect(cells[col("Peak $")].textContent).toMatch(/\d/);
  });

  it("says Peak $ assumes the player is selected every round", () => {
    expect(CASH_COW_COLUMNS.peakGain.info).toContain("Assumes the player is selected every round.");
  });
});
