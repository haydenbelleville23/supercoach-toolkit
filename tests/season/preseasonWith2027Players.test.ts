import { describe, expect, it, vi } from "vitest";

// The 2027 preseason once data/2027/players-normalised.json exists (built
// from the list): DEBUG_SEASON=2027, the players import pointing at the
// 2027 file, and last season's players loaded beside it, as next.config.ts
// sets it up (previousPlayersSource).
vi.hoisted(() => {
  vi.stubEnv("DEBUG_SEASON", "2027");
  vi.stubEnv("PLAYERS_DATA_SEASON", "2027");
});

vi.mock("@/data/2026/players-normalised.json", async () => {
  const { readFileSync } = await import("node:fs");
  return { default: JSON.parse(readFileSync("data/2027/players-normalised.json", "utf8")) };
});
vi.mock("@/data/2026/fixtures-raw.json", async () => {
  const { readFileSync } = await import("node:fs");
  return { default: JSON.parse(readFileSync("data/2027/fixtures.sample.json", "utf8")) };
});
vi.mock("previous-season-players", async () => {
  const { readFileSync } = await import("node:fs");
  return { default: JSON.parse(readFileSync("data/2026/players-normalised.json", "utf8")) };
});

import { IS_PRESEASON, PLAYERS_DATA_SEASON, PLAYERS_STATE, SEASON_YEAR } from "@/data/season";
import { currentMatchup, DIFFICULTY_BASIS } from "@/lib/fixtureDifficulty/current";
import { getFixtureDifficultyData } from "@/lib/fixtureDifficulty/pageData";
import { playerRepository } from "@/lib/repository/PlayerRepository";
import { previousPlayersSource } from "@/lib/season/dataSource";

describe("2027 preseason with 2027 players in", () => {
  it("opens the tools (beforeRound1) with 2027's players", () => {
    expect(SEASON_YEAR).toBe(2027);
    expect(PLAYERS_DATA_SEASON).toBe(2027);
    expect(IS_PRESEASON).toBe(true);
    expect(PLAYERS_STATE).toBe("beforeRound1");
    expect(playerRepository.getAll()).toHaveLength(791);
  });

  it("keeps Fixture Difficulty on 2026's final data until 2027 completes a round", () => {
    expect(DIFFICULTY_BASIS).toEqual({ kind: "previous", season: 2026 });
    const data = getFixtureDifficultyData();
    expect(data.basis).toEqual({ kind: "previous", season: 2026 });
    expect(data.positions.reduce((n, row) => n + Object.keys(row.cells).length, 0)).toBeGreaterThan(0);
    expect(data.teamTotals.length).toBe(18);
  });

  it("gives 2027 players their matchup adjustments from it (by their 2027 club)", () => {
    const player = playerRepository.getAll().find((p) => p.positions.includes("MID") && p.team === "CAR")!;
    const values = Array.from({ length: 24 }, (_, i) => currentMatchup(player, i + 1)?.value ?? 0);
    expect(values.some((v) => v !== 0)).toBe(true);
  });

  it("loads last season's file only when this season's own players file is in", () => {
    const exists = (file: string) => file === "data/2026/players-normalised.json";
    expect(previousPlayersSource({ season: 2027, playersSeason: 2027, exists })).toBe("data/2026/players-normalised.json");
    // 2026's own file is already the one loaded: nothing extra.
    expect(previousPlayersSource({ season: 2027, playersSeason: 2026, exists })).toBe("lib/season/no-previous-players.json");
    // Production today (2026): there's no 2025 file, so nothing extra is bundled.
    expect(previousPlayersSource({ season: 2026, playersSeason: 2026, exists })).toBe("lib/season/no-previous-players.json");
  });
});
