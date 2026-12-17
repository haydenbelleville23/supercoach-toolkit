import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  vi.stubEnv("DEBUG_AS_OF_ROUND", "10");
});

import { CURRENT_COMPLETED_ROUND, FINAL_ROUND } from "@/data/season";
import { getFixtures } from "@/lib/fixtures";
import { createPriceProjector } from "@/lib/planner/pricePaths";
import { debutantProjection, priorSeasonProjection, projectScore } from "@/lib/planner/projectScore";

const POOL = 72;
import { getScaledRoundContexts } from "@/lib/projector/getScaledRoundContexts";
import { playerRepository } from "@/lib/repository/PlayerRepository";

import type { Player } from "@/types/player";

const realPlayers = JSON.parse(
  readFileSync(path.resolve("data/2026/players-normalised.json"), "utf8"),
) as Player[];

describe("Trade Planner under DEBUG_AS_OF_ROUND=10", () => {
  const players = playerRepository.getAll();
  const projector = createPriceProjector({
    players,
    contexts: getScaledRoundContexts(),
    fixtures: getFixtures(),
    completedRound: CURRENT_COMPLETED_ROUND,
    lastRound: FINAL_ROUND,
  });

  it("plans from Round 11 using only Rounds 0-10", () => {
    expect(projector.firstRound).toBe(11);

    for (const player of players.slice(0, 200)) {
      const real = realPlayers.find((p) => p.id === player.id)!;
      const realToRound10 = real.history.filter((h) => h.round <= 10 && h.games > 0);

      // Round 11 trades use the real Round 10 price.
      expect(projector.getPriceBefore(player.id, 11)).toBe(
        real.history.find((h) => h.round === 10)!.price,
      );

      // Projected scores use Rounds 0-10 only. (Fewer than 3 games: blended
      // with last season's shrunk average; no history at all: his price line.)
      const n = realToRound10.length;
      const average = n === 0 ? 0 : realToRound10.reduce((t, h) => t + (h.score as number), 0) / n;
      const prior = priorSeasonProjection(player, POOL);
      const expected =
        n === 0
          ? (prior ?? debutantProjection(player.price))
          : n >= 3 || prior === null
            ? average
            : (n / 3) * average + (1 - n / 3) * prior;
      expect(projectScore(player, 15, CURRENT_COMPLETED_ROUND, { poolAverage: POOL })).toBeCloseTo(expected, 9);
    }
  });

  it("cannot see players added after Round 10", () => {
    const draftee = realPlayers.find(
      (p) => p.history.find((h) => h.round === 10)?.price == null,
    )!;

    expect(projector.getPath(draftee.id)).toEqual([]);
    expect(projector.getPriceBefore(draftee.id, 11)).toBeNull();
  });
});
