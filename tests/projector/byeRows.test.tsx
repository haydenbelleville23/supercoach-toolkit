// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * A 2027 preseason whose fixtures have no Opening Round (Round 0), and a
 * Round 2 where some clubs don't play: Round 0 isn't shown at all, and
 * "BYE" only marks a club without a game in a round others play.
 */
vi.hoisted(() => {
  vi.stubEnv("DEBUG_SEASON", "2027");
  vi.stubEnv("PLAYERS_DATA_SEASON", "2027");
  vi.stubEnv("PLAYERS_ARE_SAMPLE", "true");
});

const { game } = vi.hoisted(() => ({
  game: (id: number, round: number, home: string, away: string) => ({
  id, season: "2027", round, kickoff: null, location: null,
  team1: { id, abbrev: home, name: home }, team2: { id: id + 100, abbrev: away, name: away },
  }),
}));

vi.mock("@/data/2026/fixtures-raw.json", () => ({
  default: {
    season: 2027,
    downloadedAt: "",
    sample: true,
    rounds: [
      { round: 0, response: [] },
      { round: 1, response: [game(1, 1, "CAR", "RIC"), game(2, 1, "GEE", "COL")] },
      // GEE and COL are off in Round 2.
      { round: 2, response: [game(3, 2, "CAR", "RIC")] },
      { round: 3, response: [game(4, 3, "CAR", "GEE"), game(5, 3, "COL", "RIC")] },
    ],
  },
}));

vi.mock("@/data/2026/players-normalised.json", async () => {
  const { readFileSync } = await import("node:fs");
  return { default: JSON.parse(readFileSync("data/2027/players-normalised.sample.json", "utf8")) };
});

import SeasonProjectionTable from "@/components/projector/SeasonProjectionTable";
import { CURRENT_COMPLETED_ROUND } from "@/data/season";
import { roundHasFixtures } from "@/lib/fixtures";
import { buildPlayerRows } from "@/lib/projector/buildPlayerRows";
import type { Player } from "@/types/player";

afterEach(cleanup);

const player = (team: string): Player => ({
  id: 9001, championDataId: null, name: "Test Player", team, teamName: team, positions: ["MID"], price: 300_000,
  games: 0, average: 0, average3: 0, average5: 0, recentScores: [], history: [],
  breakeven: null, ownership: null, previousGames: 20, previousAverage: 80, active: true, availability: null,
});

describe("projection rows and byes", () => {
  it("is the 2027 preseason with no Round 0 fixtures", () => {
    expect(CURRENT_COMPLETED_ROUND).toBe(-1);
    expect(roundHasFixtures(0)).toBe(false);
    expect(roundHasFixtures(2)).toBe(true);
  });

  it("leaves out a round with no fixtures at all, and marks a real bye", () => {
    const rows = buildPlayerRows(player("GEE"));
    expect(rows.map((row) => row.round).slice(0, 3)).toEqual([1, 2, 3]);
    const round2 = rows.find((row) => row.round === 2)!;
    expect(round2.played).toBe(false);
    expect(round2.noFixtures).toBeUndefined();

    render(<SeasonProjectionTable rows={rows} startingPrice={300_000} onScoreChange={() => {}} />);
    const text = screen.getAllByRole("row").map((row) => row.textContent ?? "");
    expect(text.some((t) => t.startsWith("R0"))).toBe(false);
    expect(text.find((t) => t.startsWith("R2"))).toContain("BYE");
    expect(text.find((t) => t.startsWith("R1"))).not.toContain("BYE");
    expect(text.filter((t) => t.includes("BYE"))).toHaveLength(1);
  });

  it("a club that plays every listed round has no BYE", () => {
    const rows = buildPlayerRows(player("CAR"));
    expect(rows.slice(0, 3).every((row) => row.played)).toBe(true);
  });
});
