import { describe, expect, it, vi } from "vitest";

/**
 * The 2027 preseason on the real 2027 fixtures (no Opening Round) and the
 * real 2027 players: the Trade Planner starts at Round 1, and skipping the
 * empty Round 0 changes no price, cash or squad.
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

import { CURRENT_COMPLETED_ROUND } from "@/data/season";
import {
  createPlanProjector,
  firstPlannerRound,
  PLANNER_FIRST_ROUND,
  PLANNER_MAX_ROUNDS,
  plannerFixtures,
  teamPlayersById,
} from "@/components/planner/plannerData";
import { evaluatePlan } from "@/lib/planner/evaluatePlan";
import { createEmptyTeam, createPlan } from "@/lib/planner/teamFile";
import { playerRepository } from "@/lib/repository/PlayerRepository";

describe("Trade Planner without an Opening Round (2027)", () => {
  it("starts at Round 1, with 24 rounds to plan", () => {
    expect(CURRENT_COMPLETED_ROUND).toBe(-1);
    expect(PLANNER_FIRST_ROUND).toBe(1);
    expect(PLANNER_MAX_ROUNDS).toBe(24);
  });

  it("the first round is the next one with fixtures", () => {
    expect(firstPlannerRound(-1, 24, (r) => r >= 1)).toBe(1);
    expect(firstPlannerRound(-1, 24, () => true)).toBe(0); // with an Opening Round, as in 2026
    expect(firstPlannerRound(5, 24, () => true)).toBe(6);
  });

  it("skipping the empty Round 0 changes nothing for Rounds 1-5", () => {
    const players = [...playerRepository.getAll()].sort((a, b) => b.price - a.price).slice(0, 30);
    const team = {
      ...createEmptyTeam(2027, -1),
      players: players.map((p) => ({ id: p.id, pin: null })),
      cashInBank: 500_000,
      tradesRemaining: 30,
      boostsRemaining: 5,
    };
    const plan = createPlan("Test");
    const args = { team, plan, playersById: teamPlayersById(team), projector: createPlanProjector(plan, team), fixtures: plannerFixtures, lastRound: 5 };

    const fromRound1 = evaluatePlan({ ...args, firstRound: PLANNER_FIRST_ROUND });
    const fromRound0 = evaluatePlan({ ...args, firstRound: 0 });
    expect(fromRound1.map((r) => r.round)).toEqual([1, 2, 3, 4, 5]);
    expect(fromRound0[0].round).toBe(0);
    expect(JSON.stringify(fromRound1)).toBe(JSON.stringify(fromRound0.slice(1)));
  });
});
