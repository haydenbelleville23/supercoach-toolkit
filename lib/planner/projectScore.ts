import { getPlayers } from "@/lib/players";
import type { Player } from "@/types/player";

import { earlierSeasonAverage } from "./earlierSeasonFiles";
import { isPlaceholderId } from "./placeholders";
import { SEASON_YEAR } from "@/lib/season/seasonYear";

import {
  CURRENT_SEASON_FULL_GAMES,
  debutantProjection,
  PRIOR_SEASON_SHRINK_GAMES,
  priorShrinkTarget,
} from "./projectionConfig";

/**
 * Projected score for a debutant who hasn't played yet (no games last
 * season and none this season): from his starting price on the debutant
 * line (projectionConfig.ts). It replaced a flat 50.
 */
export { debutantProjection };

/**
 * How future scores are projected. All three use the same fallback for a
 * player with fewer than CURRENT_SEASON_FULL_GAMES games this season (see
 * projectionBasis):
 * - "seasonAverage": the season average.
 * - "seasonAverageRookie50": the same (the name is historical; a debutant
 *   yet to play gets debutantProjection(price) in every method).
 * - "seasonAverageRookie50Matchup": the same plus the opponent's position
 *   difficulty that round (see lib/fixtureDifficulty). A debutant yet to
 *   play gets no adjustment.
 */
export type ProjectionMethod = "seasonAverage" | "seasonAverageRookie50" | "seasonAverageRookie50Matchup";

export const PROJECTION_METHODS: readonly ProjectionMethod[] = [
  "seasonAverage",
  "seasonAverageRookie50",
  "seasonAverageRookie50Matchup",
];

/** The Projector's Projected mode and the Trade Planner (matchup switch on). */
export const DEFAULT_PROJECTION_METHOD: ProjectionMethod = "seasonAverageRookie50Matchup";

export interface ProjectionOptions {
  /** Default "seasonAverageRookie50" (the previous behaviour). */
  method?: ProjectionMethod;
  /** Points to add for the opponent that round (Matchup method only); null or missing = 0. */
  matchup?: (player: Player, round: number) => number | null;
  /** Last season's pool average to shrink toward (default: from the loaded players). */
  poolAverage?: number | null;
  /** The season being projected, for its shrinkage target (default: the season shown). */
  season?: number;
}

/**
 * Where a projection comes from:
 * - "current": this season's average (CURRENT_SEASON_FULL_GAMES or more games);
 * - "blend": fewer games this season, blended with last season's projection;
 * - "lastSeason": no games this season, last season's projection (or, for
 *   a player who missed last season, his plain average the season before:
 *   earlierSeason.ts);
 * - "debutant": no games this season, last season or the season before
 *   (debutantProjection of his price), including a Rookie (TBC)
 *   placeholder (at his bought price).
 */
export type ProjectionBasis = "current" | "blend" | "lastSeason" | "debutant";

/** Shown with a score that leans on last season ("based on last season"). */
export const LAST_SEASON_LABEL = "based on last season";

/**
 * The tag for a score that leans on a past season: LAST_SEASON_LABEL, or
 * "based on 2025" (the season before last) for a player who missed last
 * season and projects his average from then (earlierSeason.ts).
 */
export function priorSeasonLabel(
  player: Pick<Player, "championDataId" | "previousGames" | "previousAverage">,
  season: number = SEASON_YEAR,
): string {
  return earlierSeasonAverage(player, season) ? `based on ${season - 2}` : LAST_SEASON_LABEL;
}

export function usesLastSeason(basis: ProjectionBasis): boolean {
  return basis === "lastSeason" || basis === "blend";
}

/**
 * Games-weighted average of last season's averages over these players
 * (total points / total games), or null when nobody played last season.
 */
export function priorSeasonPoolAverage(players: readonly Pick<Player, "previousGames" | "previousAverage">[]): number | null {
  let points = 0;
  let games = 0;
  for (const p of players) {
    if (p.previousGames > 0 && p.previousAverage > 0) {
      points += p.previousAverage * p.previousGames;
      games += p.previousGames;
    }
  }
  return games === 0 ? null : points / games;
}

/**
 * Last season's average shrunk by last season's games, w = g / (g +
 * PRIOR_SEASON_SHRINK_GAMES), toward the season's target
 * (PRIOR_SEASON_SHRINK_TARGET): the pool average (2026) or a fixed score
 * (2027: 50). Null for a player who didn't play last season. With the pool
 * target and no pool average, last season's average.
 */
export function priorSeasonProjection(
  player: Pick<Player, "previousGames" | "previousAverage">,
  poolAverage: number | null,
  /** The season being projected (default: the season shown). */
  season: number = SEASON_YEAR,
): number | null {
  const g = player.previousGames;
  if (!(g > 0 && player.previousAverage > 0)) return null;
  const target = priorShrinkTarget(season);
  const toward = target === "pool" ? poolAverage : target;
  if (toward === null) return player.previousAverage;
  const w = g / (g + PRIOR_SEASON_SHRINK_GAMES);
  return w * player.previousAverage + (1 - w) * toward;
}

function currentScores(player: Player, completedRound: number): number[] {
  return player.history
    .filter((row) => row.round <= completedRound && row.games > 0)
    .map((row) => row.score as number);
}

/** Games last season, or (missed last season) the season before: see earlierSeason.ts. */
function hasPriorSeason(player: Player, season: number): boolean {
  return (player.previousGames > 0 && player.previousAverage > 0) || earlierSeasonAverage(player, season) !== null;
}

/**
 * A debutant yet to play: no games this season (to completedRound), none
 * last season and none the season before.
 */
export function isPreDebutRookie(player: Player, completedRound: number, season: number = SEASON_YEAR): boolean {
  return (
    !isPlaceholderId(player.id) &&
    currentScores(player, completedRound).length === 0 &&
    !hasPriorSeason(player, season)
  );
}

/** Where the player's projection comes from (see ProjectionBasis). */
export function projectionBasis(player: Player, completedRound: number, season: number = SEASON_YEAR): ProjectionBasis {
  if (isPlaceholderId(player.id)) return "debutant";
  const n = currentScores(player, completedRound).length;
  const hasLastSeason = hasPriorSeason(player, season);
  if (n >= CURRENT_SEASON_FULL_GAMES) return "current";
  if (n === 0) return hasLastSeason ? "lastSeason" : "debutant";
  return hasLastSeason ? "blend" : "current";
}

let defaultPool: number | null | undefined;

/** Last season's pool average for the loaded players, computed once. */
function loadedPoolAverage(): number | null {
  if (defaultPool === undefined) defaultPool = priorSeasonPoolAverage(getPlayers());
  return defaultPool;
}

/**
 * The score projection used by the Trade Planner, the Projector and Cash
 * Cows: ONE function, with the method chosen by the caller.
 *
 * - CURRENT_SEASON_FULL_GAMES or more games this season (Round 0 to
 *   completedRound): the season average.
 * - None this season: last season's average shrunk toward the season's
 *   target (priorSeasonProjection); for a player who missed last season,
 *   his plain average the season before (earlierSeason.ts, not shrunk);
 *   for a player with neither, debutantProjection(his price).
 * - In between: the two blended by games played (n/3 current). A
 *   debutant's first game makes his own average take over completely.
 * - The Matchup method adds the opponent's difficulty (never to a
 *   debutant yet to play).
 *
 * Rookie (TBC) placeholders project as debutants at their price (the
 * bought price, or the typed one; see createPlanProjector). Their value in
 * a plan stays the price they were bought at. Overrides are applied by
 * the callers and always win.
 */
export function projectScore(
  player: Player,
  round: number,
  completedRound: number,
  { method = "seasonAverageRookie50", matchup, poolAverage, season = SEASON_YEAR }: ProjectionOptions = {},
): number | null {
  if (isPlaceholderId(player.id)) return debutantProjection(player.price);

  const scores = currentScores(player, completedRound);
  const pool = poolAverage === undefined ? loadedPoolAverage() : poolAverage;
  const prior = priorSeasonProjection(player, pool, season) ?? earlierSeasonAverage(player, season)?.average ?? null;
  const adjust = () => (method === "seasonAverageRookie50Matchup" ? (matchup?.(player, round) ?? 0) : 0);

  if (scores.length === 0) {
    if (prior === null) return debutantProjection(player.price); // no history: never adjusted
    return prior + adjust();
  }

  const average = scores.reduce((total, score) => total + score, 0) / scores.length;

  if (scores.length >= CURRENT_SEASON_FULL_GAMES || prior === null) {
    return average + adjust();
  }

  const share = scores.length / CURRENT_SEASON_FULL_GAMES;
  return share * average + (1 - share) * prior + adjust();
}
