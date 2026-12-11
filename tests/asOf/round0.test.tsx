// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Straight after Opening Round (round 0).
vi.hoisted(() => {
  vi.stubEnv("DEBUG_AS_OF_ROUND", "0");
});

import CashCowsPage from "@/app/cash-cows/page";
import DebugBanner from "@/components/layout/DebugBanner";
import DataFreshness from "@/components/layout/DataFreshness";
import { CURRENT_COMPLETED_ROUND, DEBUG_AS_OF_ROUND, IS_PRESEASON, PLAYERS_STATE } from "@/data/season";
import { parseAsOfRound } from "@/lib/asOf/parseAsOfRound";
import { calculateCashCowRows } from "@/lib/cashcows";
import { getFixtureDifficultyData } from "@/lib/fixtureDifficulty/pageData";
import { getPlayers } from "@/lib/players";
import { buildPlayerRows } from "@/lib/projector";
import { getScaledRoundContexts } from "@/lib/projector/getScaledRoundContexts";

beforeEach(() => {
  window.localStorage.clear();
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 503 })));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("parseAsOfRound", () => {
  it("accepts Opening Round (0) to Round 24", () => {
    expect(parseAsOfRound("0")).toBe(0);
    expect(parseAsOfRound(" 24 ")).toBe(24);
    expect(parseAsOfRound("")).toBeNull();
    expect(parseAsOfRound(undefined)).toBeNull();
  });

  it("rejects anything else", () => {
    for (const bad of ["-1", "25", "1.5", "ten"]) {
      expect(() => parseAsOfRound(bad)).toThrow("DEBUG_AS_OF_ROUND must be a round from 0 to 24");
    }
  });
});

describe("as of Opening Round (DEBUG_AS_OF_ROUND=0)", () => {
  const players = getPlayers();

  it("is locked at round 0, still before Round 1", () => {
    expect(DEBUG_AS_OF_ROUND).toBe(0);
    expect(CURRENT_COMPLETED_ROUND).toBe(0);
    expect(PLAYERS_STATE).toBe("beforeRound1");
    expect(IS_PRESEASON).toBe(false);
  });

  it("keeps nothing after round 0", () => {
    expect(players.length).toBeGreaterThan(700);
    for (const p of players) {
      expect(p.history.every((row) => row.round <= 0)).toBe(true);
      expect(p.games).toBeLessThanOrEqual(1);
    }
    const debutants = players.filter((p) => p.games === 1);
    expect(debutants.length).toBeGreaterThan(150);
  });

  it("lists Opening Round debutants and players yet to play on Cash Cows", () => {
    const rows = calculateCashCowRows(players, "projected", {}, getScaledRoundContexts(), { matchup: true });
    const listed = new Set(rows.map((r) => r.player.id));
    const debutants = players.filter((p) => p.games === 1);
    expect(debutants.filter((p) => !listed.has(p.id)).map((p) => p.name)).toEqual([]);
    expect(players.filter((p) => p.games === 0 && listed.has(p.id)).length).toBeGreaterThan(400);
    expect(rows.length).toBe(players.length);
  });

  it("shows the banner, the data note and the page", () => {
    render(
      <>
        <DebugBanner />
        <DataFreshness />
      </>,
    );
    expect(screen.getByText("Debug: viewing as of Round 0")).toBeInTheDocument();
    expect(screen.getByText("Prices as of Round 0")).toBeInTheDocument();
    cleanup();

    render(<CashCowsPage />);
    expect(screen.getByTestId("cash-cow-count")).toHaveTextContent(`Showing ${players.length} players`);
  });

  it("projects in the Projector and builds Fixture Difficulty", () => {
    const rows = buildPlayerRows(players.find((p) => p.games === 1)!, "projected");
    expect(rows.some((row) => row.round === 1 && row.score !== null)).toBe(true);

    const fd = getFixtureDifficultyData();
    expect(fd.asOfRound).toBe(0);
  });
});
