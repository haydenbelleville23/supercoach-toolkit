import { describe, expect, it, vi } from "vitest";

/**
 * Unplayed debutants project from their starting price on a line
 * ($99,100 -> 40, $203,500 -> 75; 40 to 80), not a flat 50. The 2027
 * preseason on the real 2027 players and fixtures.
 */
vi.hoisted(() => {
  vi.stubEnv("DEBUG_SEASON", "2027");
  vi.stubEnv("PLAYERS_DATA_SEASON", "2027");
});

vi.mock("@/data/2026/fixtures-raw.json", async () => {
  const { readFileSync } = await import("node:fs");
  return { default: JSON.parse(readFileSync("data/2027/fixtures-raw.json", "utf8")) };
});

vi.mock("@/data/2026/players-normalised.json", async () => {
  const { readFileSync } = await import("node:fs");
  return { default: JSON.parse(readFileSync("data/2027/players-normalised.json", "utf8")) };
});

import { createPlanProjector } from "@/components/planner/plannerData";
import { CURRENT_COMPLETED_ROUND } from "@/data/season";
import { calculateCashCowRow } from "@/lib/cashcows/calculateCashCowRows";
import { placeholderToPlayer } from "@/lib/planner/placeholders";
import {
  DEBUTANT_HIGH_ANCHOR,
  DEBUTANT_LOW_ANCHOR,
  DEBUTANT_SCORE_CAP,
  DEBUTANT_SCORE_FLOOR,
  debutantProjection,
} from "@/lib/planner/projectionConfig";
import { isPreDebutRookie, projectionBasis, projectScore } from "@/lib/planner/projectScore";
import { createEmptyTeam, createPlan } from "@/lib/planner/teamFile";
import { buildPlayerRows } from "@/lib/projector/buildPlayerRows";
import { getProjectedScore } from "@/lib/projector/getProjectedScore";
import { playerRepository } from "@/lib/repository/PlayerRepository";
import type { Player } from "@/types/player";

describe("the debutant line", () => {
  it.each([
    [99_100, "40.0"],
    [125_000, "48.7"],
    [150_000, "57.1"],
    [175_000, "65.4"],
    [203_500, "75.0"],
    [260_000, "80.0"], // the cap
  ])("$%i projects %s", (price, expected) => {
    expect(debutantProjection(price).toFixed(1)).toBe(expected);
  });

  it("has its anchors, floor and cap as named settings", () => {
    expect(DEBUTANT_LOW_ANCHOR).toEqual({ price: 99_100, score: 40 });
    expect(DEBUTANT_HIGH_ANCHOR).toEqual({ price: 203_500, score: 75 });
    expect([DEBUTANT_SCORE_FLOOR, DEBUTANT_SCORE_CAP]).toEqual([40, 80]);
  });

  it("never goes below the floor or above the cap", () => {
    expect(debutantProjection(50_000)).toBe(40);
    expect(debutantProjection(99_099)).toBe(40);
    expect(debutantProjection(220_000)).toBeCloseTo(80, 9); // the line reaches 80 at about $218,000
    expect(debutantProjection(1_000_000)).toBe(80);
  });

  it("a placeholder at $99,100 projects 40; a typed price moves it along the line", () => {
    const placeholder = placeholderToPlayer({ id: -1, position: "MID", team: null });
    expect(projectScore(placeholder, 1, -1)).toBe(40);
    expect(projectScore({ ...placeholder, price: 175_000 }, 1, -1)!.toFixed(1)).toBe("65.4");
  });
});

describe("every page's shared path (2027 preseason, real players)", () => {
  // The dearest true debutant: no games this season or last.
  const debutant = [...playerRepository.getAll()]
    .filter((p) => isPreDebutRookie(p, CURRENT_COMPLETED_ROUND))
    .sort((a, b) => b.price - a.price)[0];
  const line = debutantProjection(debutant.price);

  it("is a true debutant whose line isn't 50", () => {
    expect(CURRENT_COMPLETED_ROUND).toBe(-1);
    expect(projectionBasis(debutant, -1)).toBe("debutant");
    expect(Math.round(line)).not.toBe(50);
  });

  it("Projector, Cash Cows, Watchlist and My Team (getProjectedScore and buildPlayerRows)", () => {
    for (const mode of ["projected", "season-average", "three-round-average", "five-round-average"] as const) {
      expect(getProjectedScore({ player: debutant, round: 1, completedRound: -1, mode, matchup: true })).toBe(Math.round(line));
    }
    const rows = buildPlayerRows(debutant, "projected", {}, { matchup: true }).filter((r) => r.score !== null);
    expect(rows.length).toBeGreaterThan(10);
    expect(rows.every((r) => r.score === Math.round(line))).toBe(true);
    // No matchup adjustment for a debutant yet to play.
    expect(rows.every((r) => r.matchupAdjustment === null)).toBe(true);
  });

  it("Cash Cows rows", () => {
    const row = calculateCashCowRow(debutant, "projected", {}, undefined, { matchup: true })!;
    expect(row.projectedRounds.length).toBeGreaterThan(10);
    expect(row.projectedRounds.every((r) => r.score === Math.round(line))).toBe(true);
    expect(row.projectedAverage).toBe(Math.round(line));
  });

  it("Trade Planner", () => {
    const team = { ...createEmptyTeam(2027, -1), players: [{ id: debutant.id, pin: null }] };
    const path = createPlanProjector(createPlan("Test"), team).getPath(debutant.id).filter((r) => !r.onBye);
    expect(path.slice(0, 5).every((r) => r.score === line)).toBe(true);
  });
});

describe("after his debut", () => {
  const debutant = (scores: number[], price = 200_000): Player =>
    ({
      ...playerRepository.getAll()[0],
      id: 999_002,
      price,
      previousGames: 0,
      previousAverage: 0,
      games: scores.length,
      history: scores.map((score, i) => ({ round: i + 1, score, price, priceChange: 0, games: 1, opponent: "COL", homeAway: "H" })),
    }) as Player;

  it("one game: his own average takes over (whatever his price)", () => {
    expect(projectScore(debutant([62]), 2, 1)).toBe(62);
    expect(projectScore(debutant([62], 99_100), 2, 1)).toBe(62);
    expect(projectScore(debutant([62, 90]), 3, 2)).toBe(76);
    expect(projectionBasis(debutant([62]), 1)).toBe("current");
  });
});
