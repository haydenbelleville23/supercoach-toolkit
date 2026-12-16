/**
 * Settings for projecting a player who hasn't played enough this season
 * (lib/planner/projectScore.ts). Change them here only.
 */

/**
 * Last season's average is shrunk toward last season's pool average by
 * games played last season: w = prevGames / (prevGames + PRIOR_SEASON_SHRINK_GAMES),
 * projection = w x prevAverage + (1 - w) x poolAverage.
 * (scripts/backtest-prior-season.ts compares this with the alternatives.)
 */
export const PRIOR_SEASON_SHRINK_GAMES = 8;

/**
 * What last season's average is shrunk toward, by the season being
 * projected:
 * - "pool": last season's pool average (2026's rule, chosen by
 *   scripts/backtest-prior-season.ts);
 * - a number: that score. 2027 uses 50, the unplayed-rookie default, so a
 *   returning player with few games last season isn't lifted toward the
 *   pool's ~72 (a 1-game player at 24 projects about 47, not about 67).
 * A season not listed uses DEFAULT_PRIOR_SEASON_SHRINK_TARGET.
 */
export type PriorShrinkTarget = "pool" | number;
export const PRIOR_SEASON_SHRINK_TARGET: Readonly<Record<number, PriorShrinkTarget>> = {
  2026: "pool",
  2027: 50,
};
export const DEFAULT_PRIOR_SEASON_SHRINK_TARGET: PriorShrinkTarget = "pool";

export function priorShrinkTarget(season: number): PriorShrinkTarget {
  return PRIOR_SEASON_SHRINK_TARGET[season] ?? DEFAULT_PRIOR_SEASON_SHRINK_TARGET;
}

/**
 * From this many games this season, the current-season average takes over
 * completely. With fewer, it's blended with the last-season projection in
 * proportion to games played (1 game: one third current, 2 games: two thirds).
 */
export const CURRENT_SEASON_FULL_GAMES = 3;

/** Projected score for a player with no history at all (no games this season or last). */
export const PRE_DEBUT_ROOKIE_SCORE = 50;
