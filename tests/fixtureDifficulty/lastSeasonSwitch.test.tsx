// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * 2027 in season: the real 2027 fixtures, and invented 2027 games for
 * Rounds 1-6 (one MID per club, scoring more against some opponents), so
 * Round 6 is completed. 2026 comes from its committed sums file.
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
  const fixtures = JSON.parse(readFileSync("data/2027/fixtures-raw.json", "utf8")) as {
    rounds: { round: number; response: { team1: { abbrev: string }; team2: { abbrev: string } }[] }[];
  };
  const base = JSON.parse(readFileSync("data/2027/players-normalised.json", "utf8"))[0];
  const teams = [...new Set(fixtures.rounds.flatMap((r) => r.response.flatMap((g) => [g.team1.abbrev, g.team2.abbrev])))].sort();
  // Opponents early in the alphabet concede more.
  const bonus = (opponent: string) => 20 - teams.indexOf(opponent) * 2;
  return {
    default: teams.map((team, i) => {
      const history = fixtures.rounds
        .filter((r) => r.round >= 1 && r.round <= 6)
        .flatMap((r) =>
          r.response
            .filter((g) => g.team1.abbrev === team || g.team2.abbrev === team)
            .map((g) => {
              const home = g.team1.abbrev === team;
              const opponent = home ? g.team2.abbrev : g.team1.abbrev;
              return { round: r.round, score: 100 + bonus(opponent), price: 500_000, priceChange: 0, games: 1, opponent, homeAway: home ? "H" : "A" };
            }),
        );
      return { ...base, id: 900_000 + i, name: `Test Player ${i}`, team, positions: ["MID"], games: history.length, history };
    }),
  };
});

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(""),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => "/fixture-difficulty",
}));

import FixtureDifficultyTool from "@/components/fixtureDifficulty/FixtureDifficultyTool";
import { CURRENT_COMPLETED_ROUND } from "@/data/season";
import { SEASON_WEIGHTS } from "@/lib/fixtureDifficulty/config";
import {
  currentMatchupValue,
  currentPositionDifficulty,
  DIFFICULTY_CAPTION,
  LAST_SEASON_SWITCH_AVAILABLE,
} from "@/lib/fixtureDifficulty/current";
import { matchupAdjustment } from "@/lib/fixtureDifficulty/matchup";
import { getFixtureDifficultyData } from "@/lib/fixtureDifficulty/pageData";
import { computePositionDifficulty, computePositionIngredients } from "@/lib/fixtureDifficulty/positionDifficulty";
import { blendPositionCells } from "@/lib/fixtureDifficulty/seasonCells";
import { SEASON_CELLS_FILES } from "@/lib/fixtureDifficulty/seasonCellsFiles";
import { includeLastSeasonKey } from "@/lib/fixtureDifficulty/useIncludeLastSeason";
import { getFixtures } from "@/lib/fixtures";
import { buildPlayerRows } from "@/lib/projector/buildPlayerRows";
import { playerRepository } from "@/lib/repository/PlayerRepository";

const players = playerRepository.getAll();
const only2027 = computePositionDifficulty(players, 6);
const blend = blendPositionCells([
  { season: 2027, weight: SEASON_WEIGHTS.current, positions: computePositionIngredients(players, 6), teams: {} },
  { season: 2026, weight: SEASON_WEIGHTS.previous, positions: SEASON_CELLS_FILES[2026].positions, teams: {} },
]);

beforeEach(() => window.localStorage.clear());
afterEach(cleanup);

describe("Include last season, 2027 from Round 1", () => {
  it("is offered once 2027 has a completed round, with no caption", () => {
    expect(CURRENT_COMPLETED_ROUND).toBe(6);
    expect(LAST_SEASON_SWITCH_AVAILABLE).toBe(true);
    expect(DIFFICULTY_CAPTION).toBeNull();
  });

  it("off equals 2027 only; on equals the blend (2027 x 1.0, 2026 x 0.5)", () => {
    const off = currentPositionDifficulty(false);
    const on = currentPositionDifficulty(true);
    for (const [team, cells] of only2027) {
      expect(off.get(team)!.MID!.value).toBe(cells.MID!.value);
      expect(off.get(team)!.DEF).toBeUndefined(); // no 2027 defenders qualified
    }
    for (const [team, cells] of blend) {
      expect(on.get(team)!.MID!.value).toBeCloseTo(cells.MID!.value, 12);
      expect(on.get(team)!.DEF!.value).toBeCloseTo(cells.DEF!.value, 12);
    }
    expect(on.get("ADE")!.MID!.value).not.toBeCloseTo(off.get("ADE")!.MID!.value, 3);
  });

  it("the projections follow the same setting", () => {
    const player = players.find((p) => p.team === "COL")!;
    const fixtures = getFixtures();
    expect(currentMatchupValue(player, 7, false)).toBe(matchupAdjustment(player, 7, fixtures, only2027)!.value);
    expect(currentMatchupValue(player, 7, true)).toBeCloseTo(matchupAdjustment(player, 7, fixtures, blend)!.value, 12);
    const row = (include: boolean) =>
      buildPlayerRows(player, "projected", {}, { matchup: true, includeLastSeason: include }).find((r) => r.round === 7)!;
    expect(row(false).matchupAdjustment).toBe(currentMatchupValue(player, 7, false));
    expect(row(true).matchupAdjustment).toBe(currentMatchupValue(player, 7, true));
  });

  it("the page: the switch is on by default, and off shows 2027 only (saved per season)", () => {
    const data = getFixtureDifficultyData();
    expect(data.lastSeasonSwitch).toBe(true);
    render(<FixtureDifficultyTool data={data} />);
    fireEvent.click(screen.getByRole("tab", { name: "Positions" }));

    const switchButton = screen.getByRole("switch", { name: "Include last season" });
    expect(switchButton).toHaveAttribute("aria-checked", "true");
    const defCells = () =>
      within(screen.getByRole("table"))
        .getAllByRole("row")
        .slice(1)
        .map((r) => within(r).getAllByRole("cell")[1].textContent);
    expect(defCells().every((t) => t !== "-")).toBe(true); // 2026 defenders, blended in

    fireEvent.click(switchButton);
    expect(screen.getByRole("switch", { name: "Include last season" })).toHaveAttribute("aria-checked", "false");
    expect(window.localStorage.getItem(includeLastSeasonKey(2027))).toBe("off");
    expect(defCells().every((t) => t === "-")).toBe(true); // 2027 only: no defenders yet
  });

  it("a Sample line in the cell tooltip: the 2027 and 2026 player-games", () => {
    render(<FixtureDifficultyTool data={getFixtureDifficultyData()} />);
    fireEvent.click(screen.getByRole("tab", { name: "Positions" }));
    const cell = blend.get("ADE")!.MID!;
    const games = Object.fromEntries(cell.samples!.map((s) => [s.season, s.games]));
    expect(document.querySelector(`[title*="Sample: ${games[2027]} 2027 and ${games[2026]} 2026 player-games"]`)).not.toBeNull();
  });
});
