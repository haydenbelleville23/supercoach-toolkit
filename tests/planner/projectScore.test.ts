import { describe, expect, it, vi } from "vitest";

// Needs debutants who haven't played yet, so it runs as of Round 10.
vi.hoisted(() => {
  vi.stubEnv("DEBUG_AS_OF_ROUND", "10");
});

import { placeholderToPlayer } from "@/lib/planner/placeholders";
import { getPlayers } from "@/lib/players";
import {
  debutantProjection,
  priorSeasonPoolAverage,
  priorSeasonProjection,
  projectScore,
} from "@/lib/planner/projectScore";
import { getProjectedScore } from "@/lib/projector/getProjectedScore";
import type { Player } from "@/types/player";

import { plannerSetup } from "./plannerHelpers";

const { players, makeTeam, run } = plannerSetup();

const synthetic = (
  previousGames: number,
  scores: number[],
  previousAverage = previousGames > 0 ? 95 : 0,
): Player => ({
  id: 999_001,
  championDataId: null,
  name: "Test Player",
  team: "MEL",
  teamName: "Melbourne",
  positions: ["MID"],
  price: 200_000,
  games: scores.length,
  average: 0,
  average3: 0,
  average5: 0,
  recentScores: scores,
  history: scores.map((score, i) => ({
    round: i + 1,
    score,
    price: 200_000,
    priceChange: 0,
    games: 1,
    opponent: null,
    homeAway: null,
  })),
  breakeven: 0,
  ownership: null,
  previousGames,
  previousAverage,
  active: true,
  availability: null,
});

describe("projectScore", () => {
  it("gives a debutant yet to play his price-line score (not a flat 50)", () => {
    // $200,000 on the line: 40 + 100,900 x 35 / 104,400 = 73.83.
    expect(projectScore(synthetic(0, []), 11, 10)).toBe(debutantProjection(200_000));
    expect(projectScore(synthetic(0, []), 11, 10)).toBeCloseTo(73.83, 2);
  });

  it("gives anyone else with no games yet last season's average, shrunk toward the pool", () => {
    // w = 18 / (18 + 8); pool 70.
    // Pinned to 2026, whose target is the pool average (PRIOR_SEASON_SHRINK_TARGET).
    expect(projectScore(synthetic(18, [], 110.86), 11, 10, { poolAverage: 70, season: 2026 })).toBeCloseTo((18 / 26) * 110.86 + (8 / 26) * 70, 9);
    // Preseason: nothing completed, so every player uses last season.
    expect(projectScore(synthetic(22, [], 88), 0, -1, { poolAverage: 70, season: 2026 })).toBeCloseTo((22 / 30) * 88 + (8 / 30) * 70, 9);
    // Played last season but no average on record: a debutant, on the price line.
    expect(projectScore(synthetic(3, [], 0), 11, 10)).toBe(debutantProjection(200_000));
  });

  it("uses the season average once he has played", () => {
    expect(projectScore(synthetic(0, [30, 70]), 11, 10)).toBe(50);
    expect(projectScore(synthetic(0, [90, 110]), 11, 10)).toBe(100);
    expect(projectScore(synthetic(22, [80, 100, 120]), 11, 10)).toBe(100);
  });

  it("never projects a real player as nothing", () => {
    for (const p of players) {
      expect(projectScore(p, 11, 10)).toBeGreaterThan(0);
    }
  });

  it("only counts games up to the completed round", () => {
    // Games in rounds 1-3; completed round 1 means only the first counts.
    expect(projectScore(synthetic(0, [40, 80, 120]), 5, 1)).toBe(40);
    // Completed round 0: no games yet, so the debutant rule (price line) applies.
    expect(projectScore(synthetic(0, [40, 80, 120]), 5, 0)).toBe(debutantProjection(200_000));
  });

  it("projects Rookie (TBC) placeholders on the debutant line at their price ($99,100: 40)", () => {
    const placeholder = placeholderToPlayer({ id: -1, position: "MID", team: null });
    expect(placeholder.previousGames).toBe(0);
    expect(projectScore(placeholder, 11, 10)).toBe(40);
    // A typed price: the projection follows it on the same line.
    expect(projectScore({ ...placeholder, price: 150_000 }, 11, 10)!.toFixed(1)).toBe("57.1");
  });
});

describe("planner price path for a debutant yet to play", () => {
  // A real 2026 debutant with no games by Round 10 whose team plays 11-13.
  const debutant = players.find(
    (p) => p.previousGames === 0 && p.history.every((h) => h.games === 0),
  )!;

  it("projects his price-line score a round and moves his price after three projected games", () => {
    expect(debutant).toBeDefined();
    const { projector } = run(makeTeam([debutant]), { id: "p", name: "P", rounds: {}, scoreOverrides: {} }, 24);
    const path = projector.getPath(debutant.id);
    const played = path.filter((r) => !r.onBye);

    expect(played.slice(0, 3).every((r) => r.score === debutantProjection(debutant.price))).toBe(true);
    expect(debutantProjection(debutant.price)).not.toBe(50);
    // No price change until his third game (two earlier scores needed).
    expect(played[0].priceAfter).toBe(debutant.price);
    expect(played[1].priceAfter).toBe(debutant.price);
    expect(played[2].priceAfter).not.toBe(debutant.price);
  });
});

describe("Projector suggested score", () => {
  it("uses last season's shrunk average in every mode until he has played", () => {
    const injured = { ...synthetic(22, [], 110.86), games: 0 };
    const expected = Math.round(priorSeasonProjection(injured, priorSeasonPoolAverage(getPlayers()))!);
    expect(expected).toBeLessThan(111);
    for (const mode of ["projected", "season-average", "three-round-average", "five-round-average"] as const) {
      expect(getProjectedScore({ player: injured, round: 11, completedRound: 10, mode })).toBe(expected);
    }
  });
});
