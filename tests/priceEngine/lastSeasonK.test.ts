import { describe, expect, it } from "vitest";

import { getBaseMagicNumber } from "@/lib/priceEngine/baseMagicNumber";
import { buildScaledRoundInputs } from "@/lib/priceEngine/buildScaledRoundInputs";
import { calculateScaledPlayerPrice } from "@/lib/priceEngine/calculateScaledPlayerPrice";
import { calculateScaledRoundPrices, roundPriceToNearest100 } from "@/lib/priceEngine/calculateScaledRoundPrices";
import { estimateScaledRoundContexts } from "@/lib/priceEngine/estimateScaledRoundContexts";
import { ACTUAL_K_BY_SEASON, lastSeasonK, preseasonKPath } from "@/lib/priceEngine/lastSeasonK";
import { getPlayers } from "@/lib/players";
import type { Player } from "@/types/player";

describe("2026's actual k", () => {
  it("matches the scaled model on the published 2026 prices, round by round", () => {
    // The tests load the 2026 data.
    const players = getPlayers();
    const mn = getBaseMagicNumber(2026)!;
    const stored = ACTUAL_K_BY_SEASON[2026].byRound;
    for (let round = 1; round <= 24; round++) {
      const inputs = buildScaledRoundInputs(players, round);
      const repriced = inputs.players.some((p) => p.category === "eligible");
      const k = calculateScaledRoundPrices({ players: inputs.players, baseMagicNumber: mn, anchorTotal: inputs.anchorTotal }).k;
      if (repriced) expect(stored[round], `Round ${round}`).toBeCloseTo(k, 6);
      else expect(stored[round], `Round ${round}`).toBeUndefined();
    }
  });

  it("is the most recent earlier season's", () => {
    expect(lastSeasonK(2027)?.season).toBe(2026);
    expect(lastSeasonK(2028)?.season).toBe(2026);
    expect(lastSeasonK(2026)).toBeNull();
  });
});

describe("the preseason k path", () => {
  const k26 = ACTUAL_K_BY_SEASON[2026].byRound;

  it("no Opening Round: Round 3 takes 2026's first change (Round 2), and so on to Round 24", () => {
    const path = preseasonKPath(2027, 1, 24);
    expect(path.has(1)).toBe(false);
    expect(path.has(2)).toBe(false);
    expect(path.get(3)).toBe(k26[2]);
    expect(path.get(13)).toBe(k26[12]);
    expect(path.get(24)).toBe(k26[23]);
    expect(path.size).toBe(22);
  });

  it("with an Opening Round the weeks line up round for round", () => {
    const path = preseasonKPath(2027, 0, 24);
    expect(path.get(2)).toBe(k26[2]);
    expect(path.get(24)).toBe(k26[24]);
  });

  it("no earlier season's k: empty (the estimate's own k is used)", () => {
    expect(preseasonKPath(2026, 0, 24).size).toBe(0);
  });
});

describe("a fixed k in the round estimate", () => {
  // 60 regulars at $470k, all projected 70: the formula's k is well away from 0.98.
  const players: Player[] = Array.from({ length: 60 }, (_, i) => ({
    id: i + 1, championDataId: null, name: `P${i}`, team: "CAR", teamName: "CAR", positions: ["MID"], price: 470_000,
    games: 0, average: 0, average3: 0, average5: 0, recentScores: [],
    history: [{ round: 0, score: null, price: 470_000, priceChange: null, games: 0, opponent: null, homeAway: null }],
    breakeven: 0, ownership: null, previousGames: 20, previousAverage: 70, active: true, availability: null,
  }));
  const base = { players, firstRound: 0, lastRound: 4, baseMagicNumber: 5412.15, teamHasGame: () => true, fallbackScore: () => 70 };
  const fixed = new Map([[2, 0.99], [3, 0.98], [4, 0.97]]);
  const formula = estimateScaledRoundContexts(base);
  const withFixed = estimateScaledRoundContexts({ ...base, fixedK: fixed });

  it("uses the fixed k where somebody is re-priced, and prices the league with it", () => {
    expect(withFixed.get(1)!.k).toBe(formula.get(1)!.k);
    expect(withFixed.get(1)!.kFromLastSeason).toBeUndefined();
    for (const round of [2, 3, 4]) {
      const c = withFixed.get(round)!;
      expect(c.k).toBe(fixed.get(round));
      expect(c.kFromLastSeason).toBe(true);
      expect(c.kGuarded).toBe(false);
      // The formula's own k is still reported.
      expect(c.rawK).not.toBe(c.k);
      expect(c.diagnostics.join(" ")).toMatch(/from last season's same week/);
    }
    expect(formula.get(2)!.k).not.toBeCloseTo(0.99, 3);
    expect(withFixed.get(2)!.rawK).toBe(formula.get(2)!.rawK);
    // Round 2's prices use 0.99, so Round 3's old prices follow from it.
    const raw = 0.75 * 470_000 + 0.25 * 5412.15 * 70;
    expect(withFixed.get(3)!.contributions.get(1)!.oldPrice).toBe(roundPriceToNearest100(0.99 * raw));
  });

  it("one player's scenario uses the fixed k as it is (his own score doesn't move it)", () => {
    const c = withFixed.get(2)!;
    const low = calculateScaledPlayerPrice({ context: c, playerId: 1, oldPrice: 470_000, previousScores: [70, 70], score: 0 });
    const high = calculateScaledPlayerPrice({ context: c, playerId: 1, oldPrice: 470_000, previousScores: [70, 70], score: 200 });
    expect(low.k).toBe(0.99);
    expect(high.k).toBe(0.99);
  });

  it("without a fixed k nothing changes", () => {
    for (const c of formula.values()) expect(c.kFromLastSeason).toBeUndefined();
  });
});
