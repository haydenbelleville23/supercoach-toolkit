import { CURRENT_COMPLETED_ROUND, FINAL_ROUND } from "@/data/season";
import { getTeamFixture } from "@/lib/fixtures";
import { getBaseMagicNumberOrLatest } from "@/lib/priceEngine/baseMagicNumber";
import { PLAYERS_DATA_SEASON } from "@/lib/season/dataSource";
import {
  estimateScaledRoundContexts,
  type ScaledRoundContext,
} from "@/lib/priceEngine/estimateScaledRoundContexts";
import { playerRepository } from "@/lib/repository/PlayerRepository";

let cachedContexts: Map<number, ScaledRoundContext> | null = null;

/**
 * baseMN for the players data the app loaded: that season's, or the latest
 * earlier season's until the new season's base-mn.json has a value.
 */
const BASE_MAGIC_NUMBER =
  getBaseMagicNumberOrLatest(PLAYERS_DATA_SEASON)?.baseMagicNumber ?? null;

/**
 * League-wide scaled-model estimates for every round after the last
 * completed one. Computed once and cached; real scores in the player data
 * are used automatically as they come in.
 */
export function getScaledRoundContexts(): Map<number, ScaledRoundContext> {
  if (cachedContexts === null) {
    if (BASE_MAGIC_NUMBER === null) {
      cachedContexts = new Map();
      return cachedContexts;
    }

    cachedContexts = estimateScaledRoundContexts({
      players: playerRepository.getAll(),
      firstRound: CURRENT_COMPLETED_ROUND + 1,
      lastRound: FINAL_ROUND,
      baseMagicNumber: BASE_MAGIC_NUMBER,
      teamHasGame: (team, round) => getTeamFixture(team, round) !== null,
    });
  }

  return cachedContexts;
}

/** Projected k and effective MN (baseMN x k) for a future round. */
export function getScaledRoundEstimate(
  round: number,
): { k: number; effectiveMagicNumber: number } | null {
  const context = getScaledRoundContexts().get(round);

  return context
    ? { k: context.k, effectiveMagicNumber: context.effectiveMagicNumber }
    : null;
}
