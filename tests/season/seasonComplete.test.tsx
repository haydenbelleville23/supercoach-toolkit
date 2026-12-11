// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";

import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The real 2026 data with no debug lock: every round played (the off-season
// state on production once DEBUG_AS_OF_ROUND is removed).
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(""),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => "/",
}));

import Home from "@/app/page";
import CashCowsPage from "@/app/cash-cows/page";
import LivePage from "@/app/live/page";
import MyTeamPage from "@/app/my-team/page";
import ProjectorPage from "@/app/projector/page";
import TradePlannerPage from "@/app/trade-planner/page";
import { IS_SEASON_COMPLETE, SEASON_YEAR } from "@/data/season";
import { homeBannerText } from "@/lib/season/homeBanner";

const DORMANT = { updatedAt: null, status: "DORMANT", fixtures: [], players: [] };

function saveTeam() {
  window.localStorage.setItem(
    "footynomics.my-team.v1",
    JSON.stringify({
      version: 1, season: 2026, asOfRound: 24, players: [], cashInBank: 0, tradesRemaining: 0,
      boostsRemaining: 0, plans: [], activePlanId: null, updatedAt: "2026-09-01T00:00:00Z",
    }),
  );
}

const expectCompleteNotice = (tool: string) => {
  const notice = screen.getByRole("status", { name: `${tool}: the ${SEASON_YEAR} season is complete` });
  expect(within(notice).getByRole("link", { name: "See the results" })).toHaveAttribute("href", "/live/results");
  expect(within(notice).getByRole("link", { name: "See Fixture Difficulty" })).toHaveAttribute("href", "/fixture-difficulty");
  return notice;
};

beforeEach(() => {
  window.localStorage.clear();
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => DORMANT })));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("a completed season", () => {
  it("is the state of the real 2026 data", () => {
    expect(IS_SEASON_COMPLETE).toBe(true);
  });

  it("Cash Cows says the season is complete, not that no players match the filters", () => {
    render(<CashCowsPage />);
    expectCompleteNotice("Cash Cows");
    expect(screen.queryByText(/No players match/)).toBeNull();
  });

  it("the Trade Planner never mentions DEBUG_AS_OF_ROUND to visitors", () => {
    saveTeam();
    render(<TradePlannerPage />);
    expectCompleteNotice("Trade Planner");
    expect(document.body.textContent).not.toMatch(/DEBUG_AS_OF_ROUND/);
  });

  it("the Trade Planner's developer hint appears only in development", () => {
    saveTeam();
    vi.stubEnv("NODE_ENV", "development");
    render(<TradePlannerPage />);
    expect(screen.getByText(/Developer note: the data is complete to Round 24/)).toBeInTheDocument();
  });

  it("the Projector keeps the season so far, with the notice", () => {
    render(<ProjectorPage />);
    expectCompleteNotice("Price Projector");
    expect(screen.getByRole("heading", { level: 1, name: "Price Projector" })).toBeInTheDocument();
  });

  it("Live Scores says the season is complete, not 'check back when the next round starts'", async () => {
    render(<LivePage />);
    await screen.findByRole("status", { name: `Live Scores: the ${SEASON_YEAR} season is complete` });
    expect(screen.queryByText(/next round starts/)).toBeNull();
  });

  it("the home page says the season is complete and links to the results", () => {
    render(<Home />);
    const banner = screen.getByText(`The ${SEASON_YEAR} season is complete. See how it finished in the results archive.`).closest("p")!;
    expect(within(banner).getByRole("link", { name: "See the results" })).toHaveAttribute("href", "/live/results");
  });

  it("My Team has no wording about future rounds or debug settings", () => {
    render(<MyTeamPage />);
    expect(document.body.textContent).not.toMatch(/DEBUG_|next round starts|No rounds left/);
  });

  it("the banner text: complete, live (none), and the earlier states unchanged", () => {
    expect(homeBannerText({ season: 2026, playersState: "live", hasFixtures: true, seasonComplete: true })).toMatch(/season is complete/);
    expect(homeBannerText({ season: 2026, playersState: "live", hasFixtures: true })).toBeNull();
    expect(homeBannerText({ season: 2027, playersState: "none", hasFixtures: false })).toBe(
      "Fixtures are coming. Prices and players open when AFL SuperCoach launches.",
    );
  });
});
