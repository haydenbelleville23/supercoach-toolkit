import { existsSync, readdirSync, readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { NEXT_ROUNDS, POSITION_GROUPS, SEASON_WEIGHTS } from "@/lib/fixtureDifficulty/config";
import {
  currentMatchupValue,
  currentPositionDifficulty,
  currentTeamDifficulty,
  DIFFICULTY_BASIS,
  DIFFICULTY_CAPTION,
  LAST_SEASON_SWITCH_AVAILABLE,
} from "@/lib/fixtureDifficulty/current";
import { buildFixtureRows } from "@/lib/fixtureDifficulty/fixtureDifficulty";
import { matchupAdjustment } from "@/lib/fixtureDifficulty/matchup";
import { getFixtureDifficultyData } from "@/lib/fixtureDifficulty/pageData";
import { computePositionDifficulty } from "@/lib/fixtureDifficulty/positionDifficulty";
import {
  blendPositionCells,
  blendTeamDifficulty,
  buildSeasonCellsFile,
  sampleLine,
  type SeasonCellsFile,
} from "@/lib/fixtureDifficulty/seasonCells";
import { SEASON_CELLS_FILES } from "@/lib/fixtureDifficulty/seasonCellsFiles";
import { computeTeamDifficulty } from "@/lib/fixtureDifficulty/teamDifficulty";
import { getFixtures } from "@/lib/fixtures";
import type { Player, PlayerHistoryRow } from "@/types/player";

const players2026 = JSON.parse(readFileSync("data/2026/players-normalised.json", "utf8")) as Player[];

describe("2026 mode with no 2027 games: identical to the 2026-only values", () => {
  // Today's values, straight from the players (the calculation before the blend).
  const today = computePositionDifficulty(players2026, 24);
  const todayTeams = computeTeamDifficulty(players2026, 24);

  it("uses 2026 alone, with no switch and no caption", () => {
    expect(DIFFICULTY_BASIS).toEqual({ kind: "current", season: 2026 });
    expect(LAST_SEASON_SWITCH_AVAILABLE).toBe(false);
    expect(DIFFICULTY_CAPTION).toBeNull();
    expect(getFixtureDifficultyData().lastSeasonSwitch).toBe(false);
    expect(getFixtureDifficultyData().lastSeasonOff).toBeUndefined();
  });

  it("gives exactly today's cells (value and n), whatever the switch says", () => {
    for (const include of [true, false]) {
      const blended = currentPositionDifficulty(include);
      expect([...blended.keys()].sort()).toEqual([...today.keys()].sort());
      for (const [team, cells] of today) {
        for (const group of POSITION_GROUPS) {
          const a = cells[group];
          const b = blended.get(team)?.[group];
          expect(b?.value, `${team} ${group}`).toBe(a?.value);
          expect(b?.n).toBe(a?.n);
        }
      }
    }
  });

  it("gives exactly today's Teams view", () => {
    const strip = (rows: typeof todayTeams) => rows.map(({ team, games, pointsFor, pointsAgainst, net }) => ({ team, games, pointsFor, pointsAgainst, net }));
    expect(strip(currentTeamDifficulty(true))).toEqual(strip(todayTeams));
    expect(strip(currentTeamDifficulty(false))).toEqual(strip(todayTeams));
  });

  it("gives exactly today's page numbers (every fixture cell, Rest and Next 5)", () => {
    const data = getFixtureDifficultyData();
    expect(data.rounds).toEqual(Array.from({ length: 25 }, (_, r) => r)); // 2026 has an Opening Round
    for (const position of POSITION_GROUPS) {
      const before = buildFixtureRows({ fixtures: getFixtures(), difficulty: today, position, asOfRound: 24, fromRound: 0, lastRound: 24, teams: data.teams });
      const after = data.fixtures[position];
      expect(after.map((r) => [r.team, r.rest, r.next5])).toEqual(before.map((r) => [r.team, r.rest, r.next5]));
      expect(after.flatMap((r) => r.cells.map((c) => [c.round, c.opponent, c.homeAway, c.bye, c.value, c.n]))).toEqual(
        before.flatMap((r) => r.cells.map((c) => [c.round, c.opponent, c.homeAway, c.bye, c.value, c.n])),
      );
    }
    expect(data.positions.map((p) => [p.team, POSITION_GROUPS.map((g) => p.cells[g]?.value ?? null)])).toEqual(
      data.teams.map((team) => [team, POSITION_GROUPS.map((g) => today.get(team)?.[g]?.value ?? null)]),
    );
  });

  it("gives exactly today's matchup adjustment for every player and round (so every projection)", () => {
    const fixtures = getFixtures();
    let checked = 0;
    for (const player of players2026) {
      for (let round = 0; round <= 24; round++) {
        const expected = matchupAdjustment(player, round, fixtures, today)?.value ?? null;
        expect(currentMatchupValue(player, round, true)).toBe(expected);
        expect(currentMatchupValue(player, round, false)).toBe(expected);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(10_000);
  });

  it("adds a Sample line to the tooltip (2026 only)", () => {
    const cell = currentPositionDifficulty().get("COL")!.MID!;
    expect(sampleLine(cell.samples)).toBe(`Sample: ${cell.n} 2026 player-games`);
  });
});

const sums = (positions: SeasonCellsFile["positions"], teams: SeasonCellsFile["teams"] = {}) => ({ positions, teams });

describe("the blend (synthetic)", () => {
  it("a cell: 10 player-games in 2027 at +8 and 20 in 2026 at -2 -> 3.00", () => {
    const blended = blendPositionCells([
      { season: 2027, weight: SEASON_WEIGHTS.current, ...sums({ COL: { MID: { sum: 10 * 8, games: 10 } } }) },
      { season: 2026, weight: SEASON_WEIGHTS.previous, ...sums({ COL: { MID: { sum: 20 * -2, games: 20 } } }) },
    ]);
    const cell = blended.get("COL")!.MID!;
    // (10 x 1.0 x 8 + 20 x 0.5 x -2) / (10 x 1.0 + 20 x 0.5)
    expect(cell.value.toFixed(2)).toBe("3.00");
    expect(cell.value).toBeCloseTo((10 * 1.0 * 8 + 20 * 0.5 * -2) / (10 * 1.0 + 20 * 0.5), 10);
    // Low sample uses the weighted count: 20 games from 2026 count as 10.
    expect(cell.n).toBe(20);
    expect(sampleLine(cell.samples)).toBe("Sample: 10 2027 and 20 2026 player-games");
  });

  it("the weights are 1.0 and 0.5", () => {
    expect(SEASON_WEIGHTS).toEqual({ current: 1.0, previous: 0.5 });
  });

  it("a team: 10 games in 2027 at For 1600 / Against 1700, 20 in 2026 at For 1700 / Against 1500", () => {
    const [row] = blendTeamDifficulty([
      { season: 2027, weight: 1.0, ...sums({}, { COL: { scoredSum: 10 * 1600, concededSum: 10 * 1700, games: 10 } }) },
      { season: 2026, weight: 0.5, ...sums({}, { COL: { scoredSum: 20 * 1700, concededSum: 20 * 1500, games: 20 } }) },
    ]);
    // For (10 x 1600 + 0.5 x 20 x 1700) / 20 = 1650; Against (10 x 1700 + 0.5 x 20 x 1500) / 20 = 1600.
    expect(row.pointsFor).toBeCloseTo(1650, 10);
    expect(row.pointsAgainst).toBeCloseTo(1600, 10);
    expect(row.net.toFixed(2)).toBe("-50.00");
    expect(row.games).toBe(20);
  });

  it("matches opponents by club code across seasons (a club in one season only keeps its own value)", () => {
    const blended = blendPositionCells([
      { season: 2027, weight: 1.0, ...sums({ COL: { MID: { sum: 50, games: 10 } } }) },
      { season: 2026, weight: 0.5, ...sums({ CAR: { MID: { sum: -30, games: 10 } } }) },
    ]);
    expect(blended.get("COL")!.MID!.value).toBe(5);
    expect(blended.get("CAR")!.MID!.value).toBe(-3);
    expect(blended.get("CAR")!.MID!.n).toBe(5);
  });
});

describe("the inclusion filter, per season", () => {
  const history = (opponent: string, scores: number[]): PlayerHistoryRow[] =>
    scores.map((score, i) => ({ round: i + 1, score, price: 300_000, priceChange: 0, games: 1, opponent, homeAway: "H" }) as PlayerHistoryRow);
  const player = (positions: string[], scores: number[]): Player =>
    ({ ...players2026[0], id: 1, team: "ADE", positions, history: history("COL", scores) }) as unknown as Player;

  it("qualifies in 2027 only (2026 average under 80), with each season's own position", () => {
    const in2026 = player(["DEF"], [70, 72, 74, 76, 78, 70]); // average 73.3: out
    const in2027 = player(["MID"], [90, 95, 85, 100, 80, 90]); // average 90: in
    const f2026 = buildSeasonCellsFile([in2026], 2026, 24);
    const f2027 = buildSeasonCellsFile([in2027], 2027, 6);
    expect(f2026.positions).toEqual({});
    expect(Object.keys(f2027.positions.COL!)).toEqual(["MID"]);
    expect(f2027.positions.COL!.MID!.games).toBe(6);
  });

  it("qualifies in 2026 only (4 games in 2027)", () => {
    const in2026 = player(["DEF"], [90, 90, 90, 90, 90, 100]);
    const in2027 = player(["DEF"], [120, 120, 120, 120]);
    expect(buildSeasonCellsFile([in2026], 2026, 24).positions.COL!.DEF!.games).toBe(6);
    expect(buildSeasonCellsFile([in2027], 2027, 4).positions).toEqual({});
  });
});

describe("the per-season files (npm run fixture-cells)", () => {
  const seasons = readdirSync("data").filter((d) => /^\d{4}$/.test(d) && existsSync(`data/${d}/players-normalised.json`)).map(Number);

  it("every season with a players file has its file, listed in seasonCellsFiles.ts", () => {
    expect(seasons).toContain(2026);
    for (const season of seasons) {
      expect(existsSync(`data/${season}/fixture-difficulty-cells.json`), `${season}`).toBe(true);
      expect(SEASON_CELLS_FILES[season]?.season).toBe(season);
    }
  });

  it("the committed files are up to date (rebuilt from the players, same sums)", () => {
    for (const season of seasons) {
      const file = SEASON_CELLS_FILES[season];
      const players = JSON.parse(readFileSync(`data/${season}/players-normalised.json`, "utf8")) as Player[];
      expect(file).toEqual(buildSeasonCellsFile(players, season, file.asOfRound));
    }
    expect(SEASON_CELLS_FILES[2026].asOfRound).toBe(24);
  });

  it("hold sums only: no player names, ids or raw feed fields", () => {
    for (const season of seasons) {
      const text = readFileSync(`data/${season}/fixture-difficulty-cells.json`, "utf8");
      expect(Object.keys(JSON.parse(text)).sort()).toEqual(["asOfRound", "positions", "rule", "season", "teams"]);
      expect(text).not.toMatch(/"name"|"id"|"price"|token|key/i);
    }
  });

  it("Next 5 still counts NEXT_ROUNDS rounds", () => {
    expect(NEXT_ROUNDS).toBe(5);
  });
});
