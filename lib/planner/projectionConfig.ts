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
 * From this many games this season, the current-season average takes over
 * completely. With fewer, it's blended with the last-season projection in
 * proportion to games played (1 game: one third current, 2 games: two thirds).
 */
export const CURRENT_SEASON_FULL_GAMES = 3;

/** Projected score for a player with no history at all (no games this season or last). */
export const PRE_DEBUT_ROOKIE_SCORE = 50;
