/**
 * Last season's actual k, for the preseason estimate.
 *
 * Before a ball is kicked we can't know who plays, who's injured or whose
 * role changes, so the preseason projection doesn't try to derive k from
 * its own (fixed) projected scores. It follows the shape of the last real
 * season instead. Once a round is completed, the usual estimate (from the
 * squad's scores) takes over (lib/projector/getScaledRoundContexts.ts).
 *
 * Each value is k from the scaled model on that season's published prices
 * (calculateScaledRoundPrices via buildScaledRoundInputs, the 2026 replay);
 * tests/priceEngine/lastSeasonK.test.ts checks them against the data.
 * Rounds where nobody was re-priced have no value.
 */
export const ACTUAL_K_BY_SEASON: Readonly<Record<number, { firstRound: number; byRound: Readonly<Record<number, number>> }>> = {
  2026: {
    // 2026 opened with Round 0.
    firstRound: 0,
    byRound: {
      2: 0.99021,
      3: 0.984013,
      4: 0.980612,
      5: 0.982153,
      6: 0.98073,
      7: 0.980939,
      8: 0.979626,
      9: 0.977925,
      10: 0.977962,
      11: 0.978719,
      12: 0.972694,
      13: 0.977933,
      14: 0.97673,
      15: 0.977511,
      16: 0.973187,
      17: 0.97442,
      18: 0.97681,
      19: 0.973212,
      20: 0.972951,
      21: 0.972944,
      22: 0.973133,
      23: 0.97126,
      24: 0.968392,
    },
  },
};

/** The most recent season before `season` with actual k, or null. */
export function lastSeasonK(season: number) {
  const seasons = Object.keys(ACTUAL_K_BY_SEASON)
    .map(Number)
    .filter((s) => s < season)
    .sort((a, b) => b - a);
  return seasons.length === 0 ? null : { season: seasons[0], ...ACTUAL_K_BY_SEASON[seasons[0]] };
}

/**
 * Preseason k for this season's rounds: last season's k for the same week
 * of the season, counted from each season's first round. A season that
 * starts at Round 1 (no Opening Round) has its first price change at
 * Round 3, matched with last season's first (Round 2 of a season that
 * started at Round 0). Bye rounds aren't lined up; the shape is what's
 * borrowed.
 */
export function preseasonKPath(season: number, firstRound: number, lastRound: number): Map<number, number> {
  const last = lastSeasonK(season);
  const path = new Map<number, number>();
  if (!last) return path;
  for (let round = firstRound; round <= lastRound; round++) {
    const k = last.byRound[round - firstRound + last.firstRound];
    if (k !== undefined) path.set(round, k);
  }
  return path;
}
