import type { Player } from "../../types/player";

import {
  MATCHUP_SHRINK_K,
  MIN_GAMES,
  MIN_SEASON_AVG,
  POSITION_GROUPS,
  type PositionGroup,
} from "./config";

export interface DifficultyCell {
  /** Mean residual (after shrinkage, if any): + means opponents score above average (easy). */
  value: number;
  /**
   * Player-games behind it. Blended across seasons, each season's games
   * count at its weight (20 games at 0.5 count as 10).
   */
  n: number;
  /** Blended cells: the player-games from each season (unweighted). */
  samples?: SeasonSample[];
}

/** How many player-games (or team games) a season adds to a value. */
export interface SeasonSample {
  season: number;
  games: number;
}

/** Opponent team -> position group -> cell (missing when no player-games). */
export type PositionDifficulty = Map<string, Partial<Record<PositionGroup, DifficultyCell>>>;

export interface PositionDifficultyOptions {
  minSeasonAvg?: number;
  minGames?: number;
  shrinkK?: number;
}

const isGroup = (p: string): p is PositionGroup => (POSITION_GROUPS as readonly string[]).includes(p);

/** An included player's games (up to asOfRound), season average and position groups. */
export interface IncludedPlayer {
  games: Player["history"];
  average: number;
  groups: PositionGroup[];
}

/**
 * The inclusion rule, shared by the calculation and the player list
 * (npm run docs:fixture-players), so the two can never disagree: his games
 * up to asOfRound with a score, at least minGames of them, a season average
 * above minSeasonAvg, and at least one position group. Null if he doesn't
 * count.
 */
export function includedPlayer(
  player: Pick<Player, "history" | "positions">,
  asOfRound: number,
  { minSeasonAvg = MIN_SEASON_AVG, minGames = MIN_GAMES }: Pick<PositionDifficultyOptions, "minSeasonAvg" | "minGames"> = {},
): IncludedPlayer | null {
  const games = player.history.filter(
    (h) => h.round <= asOfRound && h.games > 0 && typeof h.score === "number",
  );
  if (games.length < minGames) return null;

  const average = games.reduce((t, h) => t + (h.score as number), 0) / games.length;
  if (!(average > minSeasonAvg)) return null;

  const groups = [...new Set(player.positions.filter(isGroup))];
  if (groups.length === 0) return null;

  return { games, average, groups };
}

/** Opponent team -> position group -> the raw sums behind a cell. */
export type PositionIngredients = Record<string, Partial<Record<PositionGroup, { sum: number; games: number }>>>;

/**
 * The raw sums behind the position cells, for one season, using only
 * rounds up to `asOfRound` (what data/{season}/fixture-difficulty-cells.json
 * holds; see seasonCells.ts):
 *
 * - A player counts if his season average (his games up to asOfRound) is
 *   above minSeasonAvg with at least minGames games (includedPlayer).
 * - Each of his games gives a residual: that game's score minus his season
 *   average (which includes that game).
 * - His SuperCoach positions decide the groups; a dual-position player
 *   counts in both.
 * - Per opponent and group: the sum of the residuals and the game count.
 */
export function computePositionIngredients(
  players: readonly Player[],
  asOfRound: number,
  { minSeasonAvg = MIN_SEASON_AVG, minGames = MIN_GAMES }: Pick<PositionDifficultyOptions, "minSeasonAvg" | "minGames"> = {},
): PositionIngredients {
  const sums: PositionIngredients = {};

  for (const player of players) {
    const included = includedPlayer(player, asOfRound, { minSeasonAvg, minGames });
    if (!included) continue;
    const { games, average, groups } = included;

    for (const game of games) {
      if (!game.opponent) continue;
      const residual = (game.score as number) - average;
      const byGroup = (sums[game.opponent] ??= {});

      for (const group of groups) {
        const cell = (byGroup[group] ??= { sum: 0, games: 0 });
        cell.sum += residual;
        cell.games += 1;
      }
    }
  }
  return sums;
}

/**
 * How much more (or less) good players score against each team, by
 * position group, from one season's games up to `asOfRound`: per cell the
 * mean residual (computePositionIngredients), with n; if shrinkK > 0 it's
 * multiplied by n / (n + k). Several seasons: blendPositionCells.
 */
export function computePositionDifficulty(
  players: readonly Player[],
  asOfRound: number,
  {
    minSeasonAvg = MIN_SEASON_AVG,
    minGames = MIN_GAMES,
    shrinkK = MATCHUP_SHRINK_K,
  }: PositionDifficultyOptions = {},
): PositionDifficulty {
  const sums = computePositionIngredients(players, asOfRound, { minSeasonAvg, minGames });

  const result: PositionDifficulty = new Map();
  for (const [team, byGroup] of Object.entries(sums)) {
    const cells: Partial<Record<PositionGroup, DifficultyCell>> = {};
    for (const group of POSITION_GROUPS) {
      const sum = byGroup[group];
      if (!sum || sum.games === 0) continue;
      const mean = sum.sum / sum.games;
      cells[group] = { value: shrinkK > 0 ? mean * (sum.games / (sum.games + shrinkK)) : mean, n: sum.games };
    }
    result.set(team, cells);
  }
  return result;
}
