import { CURRENT_COMPLETED_ROUND, FINAL_ROUND, IS_PRESEASON, SEASON_YEAR } from "@/data/season";
import { getFixtures, getTeamFixture } from "@/lib/fixtures";
import { preseasonKPath } from "@/lib/priceEngine/lastSeasonK";
import { anchorForFirstRound, parseSnapshotAnchor, type SnapshotAnchor } from "@/lib/newSeason/anchor";
import { priorSeasonPoolAverage, priorSeasonProjection } from "@/lib/planner/projectScore";
import { getBaseMagicNumberOrLatest } from "@/lib/priceEngine/baseMagicNumber";
import {
  estimateScaledRoundContexts,
  type ScaledRoundContext,
} from "@/lib/priceEngine/estimateScaledRoundContexts";
import { playerRepository } from "@/lib/repository/PlayerRepository";
import { PLAYERS_DATA_SEASON } from "@/lib/season/dataSource";

let cachedContexts: Map<number, ScaledRoundContext> | null = null;

/**
 * baseMN for the players data the app loaded: that season's, or the latest
 * earlier season's until the new season's base-mn.json has a value.
 */
const BASE_MAGIC_NUMBER =
  getBaseMagicNumberOrLatest(PLAYERS_DATA_SEASON)?.baseMagicNumber ?? null;

/** The latest snapshot for the season shown (inlined by next.config.ts), or null. */
export const SEASON_SNAPSHOT: SnapshotAnchor | null = parseSnapshotAnchor(
  process.env.SEASON_SNAPSHOT_ANCHOR,
  SEASON_YEAR,
);

/**
 * Where the first projected round's anchor total comes from:
 * "snapshot" (the latest snapshot's pool total) or "players" (the total
 * of the loaded players' prices, the usual case once rounds are played).
 */
export function anchorSource(): { source: "snapshot" | "players"; snapshot: string | null } {
  const fromSnapshot = anchorForFirstRound(SEASON_SNAPSHOT, CURRENT_COMPLETED_ROUND + 1);
  return fromSnapshot === null
    ? { source: "players", snapshot: null }
    : { source: "snapshot", snapshot: SEASON_SNAPSHOT?.snapshot ?? null };
}

/**
 * League-wide scaled-model estimates for every round after the last
 * completed one. Computed once and cached; real scores in the player data
 * are used automatically as they come in.
 *
 * Launch day: the first round's anchor is the latest snapshot's pool total
 * when its prices are current (else the players' own total), and returning
 * players who haven't played are assumed to score last season's projection.
 *
 * Preseason (no round completed): k follows last season's actual k for the
 * same week of the season (preseasonK), since nobody can know yet who will
 * play. From the first completed round, k comes from the estimate again.
 */
export function getScaledRoundContexts(): Map<number, ScaledRoundContext> {
  if (cachedContexts === null) {
    if (BASE_MAGIC_NUMBER === null) {
      cachedContexts = new Map();
      return cachedContexts;
    }

    const players = playerRepository.getAll();
    const pool = priorSeasonPoolAverage(players);
    const firstRound = CURRENT_COMPLETED_ROUND + 1;

    cachedContexts = estimateScaledRoundContexts({
      players,
      firstRound,
      lastRound: FINAL_ROUND,
      baseMagicNumber: BASE_MAGIC_NUMBER,
      teamHasGame: (team, round) => getTeamFixture(team, round) !== null,
      anchorTotal: anchorForFirstRound(SEASON_SNAPSHOT, firstRound),
      fallbackScore: (player) => priorSeasonProjection(player, pool),
      ...(IS_PRESEASON ? { fixedK: preseasonK() } : {}),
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

/** Last season's k by week, lined up from this season's first round with a fixture. */
export function preseasonK(): Map<number, number> {
  const rounds = getFixtures().map((fixture) => fixture.round);
  return rounds.length === 0 ? new Map() : preseasonKPath(SEASON_YEAR, Math.min(...rounds), FINAL_ROUND);
}
