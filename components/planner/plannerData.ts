import {
  CURRENT_COMPLETED_ROUND,
  FINAL_ROUND,
  SEASON_YEAR,
} from "@/data/season";
import { getFixtures, isListedRound } from "@/lib/fixtures";
import {
  placeholderToPlayer,
  withPlaceholders,
} from "@/lib/planner/placeholders";
import { currentMatchupValue } from "@/lib/fixtureDifficulty/current";
import { createPriceProjector } from "@/lib/planner/pricePaths";
import type { MyTeam, TradePlan } from "@/lib/planner/types";
import { getScaledRoundContexts } from "@/lib/projector/getScaledRoundContexts";
import { playerRepository } from "@/lib/repository/PlayerRepository";
import {
  getSeasonTeams,
  PLAN_START_ROUNDS,
  POSITIONS,
  type Position,
} from "@/lib/rules/squadRules";

import type { Player } from "@/types/player";

/** Shared data for My Team and the Trade Planner (locked under DEBUG_AS_OF_ROUND). */
export const plannerPlayers: Player[] = playerRepository.getAll();
export const plannerPlayersById = new Map(plannerPlayers.map((p) => [p.id, p]));
export const plannerFixtures = getFixtures();
export const plannerTeams = [...getSeasonTeams(plannerFixtures)].sort();
export const PLANNER_SEASON = SEASON_YEAR;
export const PLANNER_COMPLETED_ROUND = CURRENT_COMPLETED_ROUND;
export const PLANNER_LAST_ROUND = FINAL_ROUND;

/** Real players plus this team's rookie placeholders. */
export function teamPlayersById(team: MyTeam | null): Map<number, Player> {
  return withPlaceholders(plannerPlayersById, team);
}

/** Trade-in options that create a new "Rookie (TBC)" placeholder. */
export const ROOKIE_OPTIONS: { label: string; position: Position }[] = POSITIONS.map(
  (position) => ({ label: `+ New Rookie (TBC) ${position}`, position }),
);

/**
 * Price projector for a plan (its score overrides feed the engine). With
 * `matchup` on, projected scores add the opponent's position difficulty
 * (seasonAverageRookie50Matchup); off gives the previous projections.
 */
export function createPlanProjector(
  plan: TradePlan | null,
  team: MyTeam | null,
  matchup = true,
  /** Fixture Difficulty's "Include last season" setting (useIncludeLastSeason). */
  includeLastSeason = true,
) {
  return createPriceProjector({
    players: plannerPlayers,
    contexts: getScaledRoundContexts(),
    fixtures: plannerFixtures,
    completedRound: PLANNER_COMPLETED_ROUND,
    lastRound: PLANNER_LAST_ROUND,
    scoreOverrides: plan?.scoreOverrides ?? {},
    projection: matchup
      ? {
          method: "seasonAverageRookie50Matchup",
          matchup: (player, round) => currentMatchupValue(player, round, includeLastSeason),
        }
      : { method: "seasonAverageRookie50" },
    placeholders: new Map(
      (team?.placeholders ?? []).map((p) => [p.id, placeholderToPlayer(p)]),
    ),
  });
}

/**
 * First round a plan can include: the next round with fixtures (Round 1 in
 * 2027, which has no Opening Round), and how many rounds are left. Later
 * rounds all have fixtures, so the plan's rounds run on from it.
 */
export function firstPlannerRound(completedRound: number, lastRound: number, listed: (round: number) => boolean = isListedRound): number {
  for (let round = completedRound + 1; round <= lastRound; round++) {
    if (listed(round)) return round;
  }
  return completedRound + 1;
}

export const PLANNER_FIRST_ROUND = firstPlannerRound(PLANNER_COMPLETED_ROUND, PLANNER_LAST_ROUND);
export const PLANNER_MAX_ROUNDS = PLANNER_LAST_ROUND - PLANNER_FIRST_ROUND + 1;

/** Rounds a plan shows (default 3), within the season. */
export function planRoundCount(plan: TradePlan | null): number {
  return Math.max(1, Math.min(plan?.roundCount ?? PLAN_START_ROUNDS, PLANNER_MAX_ROUNDS));
}
