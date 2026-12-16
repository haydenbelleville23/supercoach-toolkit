import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { difficultyBand } from "@/lib/fixtureDifficulty/colour";
import { LOW_SAMPLE_N, POSITION_GROUPS } from "@/lib/fixtureDifficulty/config";
import * as difficulty from "@/lib/fixtureDifficulty/positionDifficulty";
import { buildFixturePlayerList, playerListCsv } from "@/lib/fixtureDifficulty/playerList";
import type { Player } from "@/types/player";

const players = JSON.parse(readFileSync("data/2026/players-normalised.json", "utf8")) as Player[];
const asOfRound = 24;
const list = buildFixturePlayerList(players, { season: 2026, asOfRound, module: difficulty });

describe("the Fixture Difficulty player list (npm run docs:fixture-players)", () => {
  it("matches the calculation's own counts", () => {
    const grid = difficulty.computePositionDifficulty(players, asOfRound);
    for (const group of POSITION_GROUPS) {
      // Every listed player's games against an opponent are that cell's player-games.
      const listedGames = list.byGroup[group].reduce((t, p) => {
        const source = players.find((q) => q.name === p.name && q.team === p.team)!;
        return t + difficulty.includedPlayer(source, asOfRound)!.games.filter((g) => g.opponent).length;
      }, 0);
      const cellGames = [...grid.values()].reduce((t, cells) => t + (cells[group]?.n ?? 0), 0);
      expect(listedGames).toBe(cellGames);
    }
    // The included-player count is the calculation's filter applied to every player.
    expect(list.includedPlayers).toBe(players.filter((p) => difficulty.includedPlayer(p, asOfRound)).length);
    const distinct = new Set(POSITION_GROUPS.flatMap((g) => list.byGroup[g].map((p) => `${p.name}|${p.team}`)));
    expect(distinct.size).toBe(list.includedPlayers);
    expect(list.cells).toHaveLength(72);
    expect(list.cells.every((c) => c.n === grid.get(c.opponent)?.[c.group]?.n && c.lowSample === c.n < LOW_SAMPLE_N)).toBe(true);
  });

  it("lists by average, marks dual-position players, and agrees with the CSV", () => {
    for (const group of POSITION_GROUPS) {
      const averages = list.byGroup[group].map((p) => p.average);
      expect(averages).toEqual([...averages].sort((a, b) => b - a));
    }
    const dual = POSITION_GROUPS.flatMap((g) => list.byGroup[g]).filter((p) => p.dual);
    expect(dual.every((p) => p.groups.length === 2)).toBe(true);
    const csvRows = playerListCsv(list).trim().split("\n").length - 1;
    expect(csvRows).toBe(POSITION_GROUPS.reduce((t, g) => t + list.byGroup[g].length, 0));
    // Near misses are never included players.
    expect(list.nearMisses.every((m) => !list.byGroup.MID.concat(list.byGroup.DEF, list.byGroup.RUC, list.byGroup.FWD).some((p) => p.name === m.name && p.team === m.team))).toBe(true);
  });

  it("matches the committed docs (regenerate with npm run docs:fixture-players)", () => {
    // Line endings ignored (Git may check the files out with CRLF on Windows).
    const read = (file: string) => readFileSync(file, "utf8").replace(/\r\n/g, "\n");
    const md = read("docs/fixture-difficulty-players.md");
    expect(md).toContain(`Included players: ${list.includedPlayers}. By group: ${POSITION_GROUPS.map((g) => `${g} ${list.byGroup[g].length}`).join(", ")}.`);
    expect(md).toContain("Season of data: **2026**");
    expect(read("docs/fixture-difficulty-players.csv")).toBe(playerListCsv(list));
  });

  it("refuses to run without the calculation's shared filter", () => {
    expect(() => buildFixturePlayerList(players, { season: 2026, asOfRound, module: {} })).toThrow(/Refusing to run/);
    expect(() =>
      buildFixturePlayerList(players, { season: 2026, asOfRound, module: { computePositionDifficulty: difficulty.computePositionDifficulty } }),
    ).toThrow(/includedPlayer/);
    // The script imports the filter rather than copying the thresholds.
    const script = readFileSync("scripts/fixture-players.ts", "utf8");
    expect(script).toContain('await import("../lib/fixtureDifficulty/positionDifficulty")');
    expect(script).toContain("module: difficulty");
    expect(script).not.toMatch(/MIN_SEASON_AVG|MIN_GAMES|\b80\b/);
  });

  it("leaves the calculation unchanged (2026 cells as documented)", () => {
    const values = list.cells.map((c) => difficulty.computePositionDifficulty(players, asOfRound).get(c.opponent)![c.group]!.value);
    expect(Math.min(...values).toFixed(1)).toBe("-13.2");
    expect(Math.max(...values).toFixed(1)).toBe("23.7");
    const bands = values.map((v) => difficultyBand(v));
    expect([bands.filter((b) => b === "hard").length, bands.filter((b) => b === "neutral").length, bands.filter((b) => b === "easy").length]).toEqual([28, 22, 22]);
  });
});
