import { describe, expect, it, vi } from "vitest";

/**
 * The 2027 preseason (no Opening Round): the app's round estimates follow
 * 2026's actual k from Round 3. In season they don't (see the in-season
 * test below).
 */
vi.hoisted(() => {
  vi.stubEnv("DEBUG_SEASON", "2027");
  vi.stubEnv("PLAYERS_DATA_SEASON", "2027");
  vi.stubEnv("PLAYERS_ARE_SAMPLE", "true");
});

const { game, TEAMS } = vi.hoisted(() => ({
  TEAMS: ["ADE", "BRL", "CAR", "COL", "ESS", "FRE", "GCS", "GEE", "GWS", "HAW", "MEL", "NTH", "PTA", "RIC", "STK", "SYD", "WBD", "WCE"],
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
      ...Array.from({ length: 24 }, (_, i) => ({
        round: i + 1,
        response: Array.from({ length: 9 }, (_, g) => game((i + 1) * 100 + g, i + 1, TEAMS[2 * g], TEAMS[2 * g + 1])),
      })),
    ],
  },
}));

vi.mock("@/data/2026/players-normalised.json", async () => {
  const { readFileSync } = await import("node:fs");
  return { default: JSON.parse(readFileSync("data/2027/players-normalised.sample.json", "utf8")) };
});

import { CURRENT_COMPLETED_ROUND, IS_PRESEASON } from "@/data/season";
import { calculateScaledPlayerPrice } from "@/lib/priceEngine/calculateScaledPlayerPrice";
import { ACTUAL_K_BY_SEASON } from "@/lib/priceEngine/lastSeasonK";
import { getScaledRoundContexts, preseasonK } from "@/lib/projector/getScaledRoundContexts";
import { playerRepository } from "@/lib/repository/PlayerRepository";

const k26 = ACTUAL_K_BY_SEASON[2026].byRound;

describe("preseason k", () => {
  it("is the 2027 preseason", () => {
    expect(IS_PRESEASON).toBe(true);
    expect(CURRENT_COMPLETED_ROUND).toBe(-1);
  });

  it("follows 2026's k from Round 3 (2026's Round 2) to Round 24", () => {
    const contexts = getScaledRoundContexts();
    expect(preseasonK().get(3)).toBe(k26[2]);
    for (let round = 3; round <= 24; round++) {
      const c = contexts.get(round)!;
      expect(c.k, `Round ${round}`).toBe(k26[round - 1]);
      expect(c.kFromLastSeason).toBe(true);
    }
    // Before anybody's third game nothing is re-priced.
    expect(contexts.get(1)!.k).toBe(1);
    expect(contexts.get(2)!.kFromLastSeason).toBeUndefined();
  });

  it("declines like 2026: under 1 from the first change and lower by the end", () => {
    const contexts = getScaledRoundContexts();
    expect(contexts.get(3)!.k).toBeLessThan(1);
    expect(contexts.get(24)!.k).toBeLessThan(contexts.get(3)!.k);
  });

  it("a player's own scenario uses that k, whatever he scores", () => {
    const c = getScaledRoundContexts().get(5)!;
    const p = playerRepository.getAll()[0];
    for (const score of [0, 80, 200]) {
      expect(calculateScaledPlayerPrice({ context: c, playerId: p.id, oldPrice: p.price, previousScores: [80, 80], score }).k).toBe(k26[4]);
    }
  });
});
