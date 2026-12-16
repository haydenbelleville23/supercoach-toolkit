// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";

import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * npm run dev:2027 as at launch: DEBUG_SEASON=2027, no real 2027 players
 * file, so next.config.ts points the players import at the invented sample
 * (and the fixtures at the sample fixtures), with PLAYERS_ARE_SAMPLE set.
 */
vi.hoisted(() => {
  vi.stubEnv("DEBUG_SEASON", "2027");
  vi.stubEnv("PLAYERS_DATA_SEASON", "2027");
  vi.stubEnv("PLAYERS_ARE_SAMPLE", "true");
});

vi.mock("@/data/2026/fixtures-raw.json", async () => {
  const { readFileSync } = await import("node:fs");
  return { default: JSON.parse(readFileSync("data/2027/fixtures.sample.json", "utf8")) };
});

vi.mock("@/data/2026/players-normalised.json", async () => {
  const { readFileSync } = await import("node:fs");
  return { default: JSON.parse(readFileSync("data/2027/players-normalised.sample.json", "utf8")) };
});

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(""),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => "/",
}));

import Home from "@/app/page";
import CashCowsPage from "@/app/cash-cows/page";
import MyTeamPage from "@/app/my-team/page";
import ProjectorPage from "@/app/projector/page";
import TradePlannerPage from "@/app/trade-planner/page";
import DebugBanner from "@/components/layout/DebugBanner";
import { CURRENT_COMPLETED_ROUND, PLAYERS_ARE_SAMPLE, PLAYERS_STATE, SEASON_YEAR } from "@/data/season";
import { getPlayers } from "@/lib/players";
import { getScaledRoundContexts } from "@/lib/projector/getScaledRoundContexts";
import { playersSource, samplePlayersFile } from "@/lib/season/dataSource";

beforeEach(() => {
  window.localStorage.clear();
  vi.stubGlobal("fetch", vi.fn());
});

afterEach(cleanup);

describe("dev:2027 with the sample players (as at launch)", () => {
  it("is 2027 before Round 1, on the invented sample", () => {
    expect(SEASON_YEAR).toBe(2027);
    expect(PLAYERS_ARE_SAMPLE).toBe(true);
    expect(CURRENT_COMPLETED_ROUND).toBe(-1);
    expect(PLAYERS_STATE).toBe("beforeRound1");
    expect(getPlayers().some((p) => p.name.startsWith("Sample Rookie"))).toBe(true);
  });

  it("labels the sample on every page", () => {
    render(<DebugBanner />);
    expect(screen.getByRole("status")).toHaveTextContent("Sample 2027 data (invented, for testing)");
  });

  it.each([
    ["Price Projector", ProjectorPage],
    ["Cash Cows", CashCowsPage],
    ["Trade Planner", TradePlannerPage],
    ["My Team", MyTeamPage],
  ] as const)("%s shows the tool with the sample label and no blue note, not the preseason notice", (tool, Page) => {
    const { container } = render(<Page />);
    expect(screen.queryByRole("status", { name: `${tool} opens when AFL SuperCoach launches` })).toBeNull();
    expect(screen.getByRole("note")).toHaveTextContent("Sample 2027 data (invented, for testing)");
    expect(screen.queryByText(/Before Round 1: projections use last season's averages/)).toBeNull();
    expect(container.innerHTML).not.toContain("sky-500");
  });

  it("Cash Cows lists players with launch prices, marked as based on last season (for screen readers)", () => {
    render(<CashCowsPage />);
    const table = screen.getByRole("table");
    expect(within(table).getAllByRole("row").length).toBeGreaterThan(10);
    // In the cell's accessible text only; the PROJ tooltip explains it to everyone.
    const marks = within(table).getAllByText(/based on last season/);
    expect(marks.length).toBeGreaterThan(5);
    expect(marks.every((mark) => mark.className.includes("sr-only"))).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "About Proj" }));
    expect(screen.getByRole("tooltip")).toHaveTextContent("Before Round 1 this uses last season's average");
  });

  it("Cash Cows shows a 0-game rookie's breakeven for his third game, not a dash", () => {
    const rookie = getPlayers().find((p) => p.name.startsWith("Sample Rookie") && p.games === 0 && p.previousGames === 0)!;
    expect(rookie).toBeDefined();
    render(<CashCowsPage />);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: rookie.name } });
    const table = screen.getByRole("table");
    const headers = within(table).getAllByRole("columnheader").map((h) => (h.textContent ?? "").replace(/[↕▲▼]/g, "").trim());
    const beIndex = headers.indexOf("BE");
    expect(beIndex).toBeGreaterThan(0);
    const row = within(table).getAllByRole("row").find((r) => r.textContent?.includes(rookie.name))!;
    const be = within(row).getAllByRole("cell")[beIndex].textContent ?? "";
    expect(be).toMatch(/^-?\d+$/);
    expect(Number(be)).toBeGreaterThan(-200);
    expect(Number(be)).toBeLessThan(600);
  });

  it("the home page has no blue banner", () => {
    const { container } = render(<Home />);
    expect(screen.queryByText(/fixtures are in|prices are in|Before Round 1/)).toBeNull();
    expect(container.innerHTML).not.toContain("sky-500");
  });

  it("projects the first price changes (each player's third game) from launch prices", () => {
    const contexts = getScaledRoundContexts();
    expect(contexts.get(0)).toBeDefined();
    const firstChanges = [...contexts.values()].find((c) => c.poolRawSum > 0)!;
    expect(firstChanges.round).toBeLessThanOrEqual(4);
    expect(firstChanges.k).toBeGreaterThan(0.8);
    expect(firstChanges.k).toBeLessThan(1.2);
  });
});

describe("the sample players never load in production", () => {
  const exists = (files: string[]) => (file: string) => files.includes(file);

  it("are only chosen with DEBUG_SEASON for that season and no real players file", () => {
    const sample = samplePlayersFile(2027);
    const real2026 = "data/2026/players-normalised.json";
    expect(playersSource({ season: 2027, debugSeason: 2027, exists: exists([sample, real2026]) })).toEqual({ file: sample, season: 2027, sample: true });
    // Production: no DEBUG_SEASON, so last season's real file.
    expect(playersSource({ season: 2027, debugSeason: null, exists: exists([sample, real2026]) })).toEqual({ file: real2026, season: 2026, sample: false });
    // A real 2027 file always wins.
    expect(playersSource({ season: 2027, debugSeason: 2027, exists: exists([sample, "data/2027/players-normalised.json"]) })?.sample).toBe(false);
    expect(playersSource({ season: 2026, debugSeason: 2027, exists: exists([sample, real2026]) })?.sample).toBe(false);
  });

  it("are named by no app code except the data-source module", () => {
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const file = path.join(dir, name);
        if (statSync(file).isDirectory()) walk(file);
        else if (/\.(ts|tsx|mjs)$/.test(name) && /players-normalised\.sample/.test(readFileSync(file, "utf8"))) offenders.push(file);
      }
    };
    for (const dir of ["app", "components", "lib", "data"]) walk(dir);
    expect(offenders.map((f) => f.replace(/\\/g, "/"))).toEqual(["lib/season/dataSource.ts"]);
    expect(readFileSync("lib/season/dataSource.ts", "utf8")).toContain("players-normalised.sample.json");
    // next.config only passes the flag on; it never sets DEBUG_SEASON.
    expect(readFileSync("next.config.ts", "utf8")).toMatch(/PLAYERS_ARE_SAMPLE: players\.sample \? "true" : ""/);
  });
});
