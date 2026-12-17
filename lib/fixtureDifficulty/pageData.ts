import { FINAL_ROUND, IS_PRESEASON, SEASON_YEAR } from "@/data/season";
import { FIXTURES_ARE_SAMPLE, getFixtures, isListedRound } from "@/lib/fixtures";
import { getSeasonTeams } from "@/lib/rules/squadRules";

import { POSITION_GROUPS, type PositionGroup } from "./config";
import {
  currentPositionDifficulty,
  currentTeamDifficulty,
  DIFFICULTY_AS_OF_ROUND,
  DIFFICULTY_BASIS,
  DIFFICULTY_CAPTION,
  LAST_SEASON_SWITCH_AVAILABLE,
  type DifficultyBasis,
} from "./current";
import { buildFixtureRows, type FixtureRow } from "./fixtureDifficulty";
import type { DifficultyCell } from "./positionDifficulty";
import type { TeamDifficulty } from "./teamDifficulty";

export interface FixtureDifficultyData {
  season: number;
  preseason: boolean;
  /** Where the values come from (last season's data in a preseason). */
  basis: DifficultyBasis;
  /** The fixtures are the invented sample (DEBUG_SEASON only). */
  sampleFixtures: boolean;
  /** No fixtures for the season yet. */
  noFixtures: boolean;
  asOfRound: number;
  lastRound: number;
  /** Rounds with a fixture still to come. */
  hasFutureRounds: boolean;
  teams: string[];
  /**
   * The rounds shown: only rounds with fixtures (no Round 0 without an
   * Opening Round). Missing: every round from 0 to lastRound.
   */
  rounds?: number[];
  /** Position -> one row per team, every round shown. */
  fixtures: Record<PositionGroup, FixtureRow[]>;
  /** Opponent team -> position -> cell. */
  positions: { team: string; cells: Partial<Record<PositionGroup, DifficultyCell>> }[];
  teamTotals: TeamDifficulty[];
  /**
   * "Include last season" is offered (this season has a completed round
   * and last season's data exists). The values above are with it on (the
   * default); these are with it off (this season alone).
   */
  lastSeasonSwitch?: boolean;
  lastSeasonOff?: DifficultyView;
  /** A muted line under the title, e.g. "Based on 2026 results until Round 1." */
  caption?: string | null;
}

/** The values that depend on "Include last season". */
export type DifficultyView = Pick<FixtureDifficultyData, "fixtures" | "positions" | "teamTotals">;

function difficultyView(includeLastSeason: boolean, teams: string[], rounds: number[]): DifficultyView {
  const fixtures = getFixtures();
  const difficulty = currentPositionDifficulty(includeLastSeason);
  return {
    fixtures: Object.fromEntries(
      POSITION_GROUPS.map((position) => [
        position,
        buildFixtureRows({
          fixtures,
          difficulty,
          position,
          asOfRound: DIFFICULTY_AS_OF_ROUND,
          fromRound: 0,
          lastRound: FINAL_ROUND,
          rounds,
          teams,
        }),
      ]),
    ) as Record<PositionGroup, FixtureRow[]>,
    positions: teams.map((team) => ({ team, cells: difficulty.get(team) ?? {} })),
    teamTotals: currentTeamDifficulty(includeLastSeason),
  };
}

/** Everything the page shows, from the as-of data (small: about 2,000 cells per view). */
export function getFixtureDifficultyData(): FixtureDifficultyData {
  const fixtures = getFixtures();
  const teams = [...getSeasonTeams(fixtures)].sort();
  const rounds = Array.from({ length: FINAL_ROUND + 1 }, (_, round) => round).filter(isListedRound);

  return {
    season: SEASON_YEAR,
    preseason: IS_PRESEASON,
    basis: DIFFICULTY_BASIS,
    sampleFixtures: FIXTURES_ARE_SAMPLE,
    noFixtures: fixtures.length === 0,
    asOfRound: DIFFICULTY_AS_OF_ROUND,
    lastRound: FINAL_ROUND,
    hasFutureRounds: fixtures.some((f) => f.round > DIFFICULTY_AS_OF_ROUND),
    teams,
    rounds,
    ...difficultyView(true, teams, rounds),
    lastSeasonSwitch: LAST_SEASON_SWITCH_AVAILABLE,
    ...(LAST_SEASON_SWITCH_AVAILABLE ? { lastSeasonOff: difficultyView(false, teams, rounds) } : {}),
    caption: DIFFICULTY_CAPTION,
  };
}
