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
 * - a number: that score. 2027 uses 50 (what an unplayed rookie projected
 *   when this was set), so a returning player with few games last season
 *   isn't lifted toward the pool's ~72 (a 1-game player at 24 projects
 *   about 47, not about 67). Not tied to the debutant line below.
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

/**
 * A true debutant (no games this season and none last season) projects
 * from his starting price, on a straight line through two anchors:
 * $99,100 -> 40 and $203,500 -> 75, clamped to DEBUTANT_SCORE_FLOOR..CAP.
 * Change the line here only (debutantProjection uses these).
 */
export const DEBUTANT_LOW_ANCHOR = { price: 99_100, score: 40 } as const;
export const DEBUTANT_HIGH_ANCHOR = { price: 203_500, score: 75 } as const;
/** No debutant projects below this... */
export const DEBUTANT_SCORE_FLOOR = 40;
/** ...or above this. */
export const DEBUTANT_SCORE_CAP = 80;

/**
 * A true debutant's projected score from his starting price:
 * 40 + (price - 99,100) x (75 - 40) / (203,500 - 99,100), clamped to 40..80.
 * E.g. $125,000 -> 48.7, $150,000 -> 57.1, $260,000 -> 80 (the cap).
 * It replaces the flat 50, everywhere projections are made, through
 * projectScore. After his first game this season, his own average takes over.
 */
export function debutantProjection(price: number): number {
  const slope = (DEBUTANT_HIGH_ANCHOR.score - DEBUTANT_LOW_ANCHOR.score) / (DEBUTANT_HIGH_ANCHOR.price - DEBUTANT_LOW_ANCHOR.price);
  const score = DEBUTANT_LOW_ANCHOR.score + (price - DEBUTANT_LOW_ANCHOR.price) * slope;
  return Math.min(DEBUTANT_SCORE_CAP, Math.max(DEBUTANT_SCORE_FLOOR, score));
}
