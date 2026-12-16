// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";

import { readFileSync } from "node:fs";

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Launch day: ACTIVE_SEASON changed to 2027 in code, with no DEBUG_*
 * variable (production). Before the real fixtures are committed,
 * next.config.ts points the fixtures import at lib/season/no-fixtures.json
 * and the players import at 2026's file (no 2027 players-normalised.json).
 */
vi.mock("@/lib/season/seasonYear", () => ({
  ACTIVE_SEASON: 2027,
  DEBUG_SEASON: null,
  SEASON_YEAR: 2027,
  parseDebugSeason: () => null,
}));

vi.mock("@/data/2026/fixtures-raw.json", () => ({
  default: JSON.parse(readFileSync("lib/season/no-fixtures.json", "utf8")),
}));

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(""),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => "/",
}));

import Home from "@/app/page";
import ResultsPage from "@/app/live/results/page";
import DebugBanner from "@/components/layout/DebugBanner";
import { CURRENT_COMPLETED_ROUND, PLAYERS_DATA_SEASON, PLAYERS_STATE, SEASON_PHASE, SEASON_YEAR } from "@/data/season";
import { FIXTURES_SEASON } from "@/lib/fixtures";
import { getFixtureDifficultyData } from "@/lib/fixtureDifficulty/pageData";
import { seasonsWithGames } from "@/lib/games/read";
import { getBaseMagicNumber } from "@/lib/priceEngine/baseMagicNumber";
import { getScaledRoundContexts } from "@/lib/projector/getScaledRoundContexts";
import { myTeamKey } from "@/lib/planner/useMyTeam";
import { watchlistKey } from "@/lib/watchlist/watchlist";

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn());
});

afterEach(cleanup);

describe("ACTIVE_SEASON = 2027 in production, before the fixtures are committed", () => {
  it("is the 2027 preseason on 2026's players, with no debug banner", () => {
    expect(SEASON_YEAR).toBe(2027);
    expect(FIXTURES_SEASON).toBeNull();
    expect(PLAYERS_DATA_SEASON).toBe(2026);
    expect(CURRENT_COMPLETED_ROUND).toBe(-1);
    expect(SEASON_PHASE).toBe("preseason");
    expect(PLAYERS_STATE).toBe("none");
    expect(DebugBanner()).toBeNull();
  });

  it("keeps the 2026 results archive readable", async () => {
    expect(seasonsWithGames()[0]).toBe(2026);
    render(await ResultsPage({ searchParams: Promise.resolve({}) }));
    expect(document.body.textContent).toMatch(/Round 24/);
  });

  it("Fixture Difficulty has 2026's data ready, but no 2027 fixtures to show yet", () => {
    const data = getFixtureDifficultyData();
    expect(data.season).toBe(2027);
    expect(data.noFixtures).toBe(true);
  });

  it("the home page says the fixtures are coming (not that they're in), and keeps its tiles", () => {
    render(<Home />);
    expect(screen.getByText(/Fixtures are coming\. Prices and players open when AFL SuperCoach launches\./)).toBeInTheDocument();
    expect(screen.queryByText(/fixtures are in/)).toBeNull();
    expect(screen.getAllByRole("heading", { name: "Fixture Difficulty" }).length).toBeGreaterThan(0);
  });

  it("projections use 2027's own baseMN from its base-mn.json (2026's while it has none)", () => {
    // data/2027/base-mn.json holds the launch-price estimate since the 2027 launch data.
    const file = JSON.parse(readFileSync("data/2027/base-mn.json", "utf8"));
    expect(getBaseMagicNumber(2027)).toBe(file.baseMagicNumber ?? null);
    expect(getScaledRoundContexts()).toBeInstanceOf(Map);
  });

  it("saved data is per season: 2026 keeps its keys, 2027 gets new ones", () => {
    expect(myTeamKey(2026)).toBe("footynomics.my-team.v1");
    expect(myTeamKey(2027)).toBe("footynomics.my-team.v1.2027");
    expect(watchlistKey(2027)).toBe("footynomics.watchlist.2027");
  });
});
