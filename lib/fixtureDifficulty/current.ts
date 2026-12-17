import {
  CURRENT_COMPLETED_ROUND,
  FINAL_ROUND,
  PLAYERS_DATA_SEASON,
  SEASON_YEAR,
} from "@/data/season";
import { getFixtures } from "@/lib/fixtures";
import { playerRepository } from "@/lib/repository/PlayerRepository";
import type { Player } from "@/types/player";

import { SEASON_WEIGHTS } from "./config";
import { matchupAdjustment, type MatchupAdjustment } from "./matchup";
import type { PositionDifficulty } from "./positionDifficulty";
import {
  blendPositionCells,
  blendTeamDifficulty,
  buildSeasonCellsFile,
  type SeasonCellsFile,
  type WeightedSeason,
} from "./seasonCells";
import { SEASON_CELLS_FILES } from "./seasonCellsFiles";
import type { TeamDifficulty } from "./teamDifficulty";

/**
 * The difficulty tables the site uses. Each season's raw sums come from
 * data/{season}/fixture-difficulty-cells.json (npm run fixture-cells) and
 * are blended with SEASON_WEIGHTS; no player rows are needed for it.
 *
 * Under DEBUG_AS_OF_ROUND the loaded data is trimmed to the locked round
 * and the cut-off is that round, so no later round can leak in.
 */
export const DIFFICULTY_AS_OF_ROUND = CURRENT_COMPLETED_ROUND;

/** One season's sums for the round it's needed at. */
function seasonSums(
  season: number,
  asOfRound: number | "final",
  players: () => readonly Player[] | null,
): SeasonCellsFile | null {
  const file = SEASON_CELLS_FILES[season];
  if (file && (asOfRound === "final" || file.asOfRound === asOfRound)) return file;
  // No file for that round (a debug lock on an earlier round, a file not
  // yet rebuilt after a round, or the invented sample players): the same
  // sums from the loaded players.
  const rows = players();
  if (!rows) return null;
  return buildSeasonCellsFile(rows, season, asOfRound === "final" ? FINAL_ROUND : asOfRound);
}

/** This season's sums, when this season's players are loaded. */
const CURRENT: SeasonCellsFile | null =
  PLAYERS_DATA_SEASON === SEASON_YEAR
    ? seasonSums(SEASON_YEAR, DIFFICULTY_AS_OF_ROUND, () => playerRepository.getAll())
    : null;

/**
 * Last season's final sums: its file, or the loaded players when they are
 * last season's (a new season's preseason before its players are in).
 * None when the players data found is older than last season's (no data
 * for last season, so its file isn't trusted either).
 */
const PREVIOUS: SeasonCellsFile | null =
  PLAYERS_DATA_SEASON >= SEASON_YEAR - 1
    ? seasonSums(SEASON_YEAR - 1, "final", () =>
        PLAYERS_DATA_SEASON === SEASON_YEAR - 1 ? playerRepository.getAll() : null,
      )
    : null;

/** This season has a completed round (Round 1 on): its games can be used. */
const HAS_CURRENT_GAMES = CURRENT !== null && DIFFICULTY_AS_OF_ROUND >= 1;

/**
 * "Include last season" is offered once this season has a completed round
 * and last season's data exists. On: this season at SEASON_WEIGHTS.current
 * plus last season at SEASON_WEIGHTS.previous. Off: this season alone.
 */
export const LAST_SEASON_SWITCH_AVAILABLE = HAS_CURRENT_GAMES && PREVIOUS !== null;

const weighted = (file: SeasonCellsFile, weight: number): WeightedSeason => ({
  season: file.season,
  weight,
  positions: file.positions,
  teams: file.teams,
});

/**
 * The seasons used, at their weights. A season used alone counts at 1.0:
 * - the switch on (when offered): both seasons;
 * - the switch off: this season alone;
 * - before this season's Round 1: last season alone (if it exists);
 * - otherwise this season alone (2026: there is no 2025 data).
 */
function seasonsUsed(includeLastSeason: boolean): WeightedSeason[] {
  if (LAST_SEASON_SWITCH_AVAILABLE) {
    return includeLastSeason
      ? [weighted(CURRENT!, SEASON_WEIGHTS.current), weighted(PREVIOUS!, SEASON_WEIGHTS.previous)]
      : [weighted(CURRENT!, 1)];
  }
  if (!HAS_CURRENT_GAMES && PREVIOUS) return [weighted(PREVIOUS, 1)];
  return CURRENT ? [weighted(CURRENT, 1)] : [];
}

/**
 * Where the values come from, for the page: last season's results before
 * this season's Round 1 (a muted caption says so), this season's (with
 * last season blended in by the switch), or none.
 */
export type DifficultyBasis =
  | { kind: "current"; season: number }
  | { kind: "previous"; season: number }
  | { kind: "none"; season: number };

export const DIFFICULTY_BASIS: DifficultyBasis = (() => {
  const seasons = seasonsUsed(true);
  if (seasons.length === 0) return { kind: "none", season: SEASON_YEAR - 1 };
  return seasons[0].season === SEASON_YEAR
    ? { kind: "current", season: SEASON_YEAR }
    : { kind: "previous", season: seasons[0].season };
})();

/** "Based on 2026 results until Round 1." before this season's first completed round. */
export const DIFFICULTY_CAPTION: string | null =
  DIFFICULTY_BASIS.kind === "previous" ? `Based on ${DIFFICULTY_BASIS.season} results until Round 1.` : null;

const positionCache = new Map<boolean, PositionDifficulty>();
const teamCache = new Map<boolean, TeamDifficulty[]>();

/** The key the caches use: the switch only matters when it's offered. */
const key = (includeLastSeason: boolean) => LAST_SEASON_SWITCH_AVAILABLE && includeLastSeason;

/** Opponent -> position -> cell, for the "Include last season" setting (on by default). */
export function currentPositionDifficulty(includeLastSeason = true): PositionDifficulty {
  const k = key(includeLastSeason);
  let cells = positionCache.get(k);
  if (!cells) {
    cells = blendPositionCells(seasonsUsed(k));
    positionCache.set(k, cells);
  }
  return cells;
}

/** The Teams view rows, for the "Include last season" setting (on by default). */
export function currentTeamDifficulty(includeLastSeason = true): TeamDifficulty[] {
  const k = key(includeLastSeason);
  let rows = teamCache.get(k);
  if (!rows) {
    rows = blendTeamDifficulty(seasonsUsed(k));
    teamCache.set(k, rows);
  }
  return rows;
}

/**
 * A player's matchup in a round (opponent and adjustment), or null on a
 * bye. `includeLastSeason` is the "Include last season" setting
 * (useIncludeLastSeason); callers pass it so projections match the page.
 */
export function currentMatchup(
  player: Pick<Player, "team" | "positions">,
  round: number,
  includeLastSeason = true,
): MatchupAdjustment | null {
  return matchupAdjustment(player, round, getFixtures(), currentPositionDifficulty(includeLastSeason));
}

/** The points to add for projectScore's Matchup method. */
export function currentMatchupValue(player: Player, round: number, includeLastSeason = true): number | null {
  return currentMatchup(player, round, includeLastSeason)?.value ?? null;
}
