import type { Player } from "../../types/player";

import { LOW_SAMPLE_N, MATCHUP_SHRINK_K, MIN_GAMES, MIN_SEASON_AVG, POSITION_GROUPS, type PositionGroup } from "./config";
import {
  computePositionIngredients,
  type DifficultyCell,
  type PositionDifficulty,
  type PositionIngredients,
} from "./positionDifficulty";
import { computeTeamIngredients, type TeamDifficulty, type TeamIngredients } from "./teamDifficulty";

/**
 * data/{season}/fixture-difficulty-cells.json (npm run fixture-cells): one
 * season's raw sums, so the blend combines seasons without player rows.
 * Public-safe: totals per team and position only, no player data.
 */
export interface SeasonCellsFile {
  season: number;
  /** The season's games up to this round (its last completed round; -1 before any). */
  asOfRound: number;
  /** The inclusion rule the sums were built with (for reading the file; not used). */
  rule: { minSeasonAvgAbove: number; minGames: number };
  /** Opponent team -> position group -> sum of residuals and player-games. */
  positions: PositionIngredients;
  /** Team -> points scored and conceded over its games, and the game count. */
  teams: TeamIngredients;
}

export function buildSeasonCellsFile(players: readonly Player[], season: number, asOfRound: number): SeasonCellsFile {
  return {
    season,
    asOfRound,
    rule: { minSeasonAvgAbove: MIN_SEASON_AVG, minGames: MIN_GAMES },
    positions: computePositionIngredients(players, asOfRound),
    teams: computeTeamIngredients(players, asOfRound),
  };
}

/** One season's sums and the weight its games count at. */
export interface WeightedSeason {
  season: number;
  weight: number;
  positions: PositionIngredients;
  teams: TeamIngredients;
}

/**
 * Position cells from one or more seasons: each game counts at its
 * season's weight, so a cell is sum(weight x residual) / sum(weight x
 * games), and n (the low-sample count) is sum(weight x games). One season
 * at weight 1 gives exactly that season's cells. Opponents are matched by
 * team code across seasons.
 */
export function blendPositionCells(seasons: readonly WeightedSeason[], shrinkK = MATCHUP_SHRINK_K): PositionDifficulty {
  const teams = [...new Set(seasons.flatMap((s) => Object.keys(s.positions)))];
  const result: PositionDifficulty = new Map();

  for (const team of teams) {
    const cells: Partial<Record<PositionGroup, DifficultyCell>> = {};
    for (const group of POSITION_GROUPS) {
      let weightedSum = 0;
      let weightedGames = 0;
      const samples: DifficultyCell["samples"] = [];
      for (const s of seasons) {
        const sum = s.positions[team]?.[group];
        if (!sum || sum.games === 0) continue;
        weightedSum += s.weight * sum.sum;
        weightedGames += s.weight * sum.games;
        samples.push({ season: s.season, games: sum.games });
      }
      if (weightedGames === 0) continue;
      const mean = weightedSum / weightedGames;
      cells[group] = {
        value: shrinkK > 0 ? mean * (weightedGames / (weightedGames + shrinkK)) : mean,
        n: weightedGames,
        samples,
      };
    }
    result.set(team, cells);
  }
  return result;
}

/**
 * The Teams view from one or more seasons: For and Against per game with
 * each game counted at its season's weight; games is the weighted count.
 * One season at weight 1 gives exactly that season's rows.
 */
export function blendTeamDifficulty(seasons: readonly WeightedSeason[]): TeamDifficulty[] {
  const teams = [...new Set(seasons.flatMap((s) => Object.keys(s.teams)))];
  return teams
    .map((team) => {
      let scored = 0;
      let conceded = 0;
      let games = 0;
      const samples: { season: number; games: number }[] = [];
      for (const s of seasons) {
        const row = s.teams[team];
        if (!row || row.games === 0) continue;
        scored += s.weight * row.scoredSum;
        conceded += s.weight * row.concededSum;
        games += s.weight * row.games;
        samples.push({ season: s.season, games: row.games });
      }
      const pointsFor = scored / games;
      const pointsAgainst = conceded / games;
      return { team, games, pointsFor, pointsAgainst, net: pointsAgainst - pointsFor, samples };
    })
    .filter((row) => row.games > 0)
    .sort((a, b) => a.team.localeCompare(b.team));
}

/** "Sample: 40 2027 and 60 2026 player-games" (the cell tooltip). */
export function sampleLine(samples: readonly { season: number; games: number }[] | undefined, unit = "player-games"): string | null {
  if (!samples || samples.length === 0) return null;
  const parts = [...samples].sort((a, b) => b.season - a.season).map((s) => `${s.games} ${s.season}`);
  return `Sample: ${parts.join(" and ")} ${unit}`;
}

/** The weighted count as shown: whole numbers as they are, else one decimal. */
export function formatSampleCount(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
}

export const isLowSample = (n: number) => n < LOW_SAMPLE_N;
