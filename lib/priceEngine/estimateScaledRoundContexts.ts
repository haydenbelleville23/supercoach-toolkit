import type { Player } from "@/types/player";
import {
  calculateScaledRoundPrices,
  roundPriceToNearest100,
  type ScaledRoundPlayerInput,
} from "./calculateScaledRoundPrices";

/**
 * League-wide estimate of one round under the scaled model, used to price
 * a single player's scenario (see calculateScaledPlayerPrice).
 *
 * k = poolShare / poolRawSum, exactly as in calculateScaledRoundPrices.
 * Each player's own contribution is kept so a scenario can swap it out.
 */
export interface ScaledRoundContext {
  round: number;
  baseMagicNumber: number;
  /** Total of all prices after the previous round (anchor X). */
  anchorTotal: number;
  /** anchorTotal minus the old prices of players outside the pool. */
  poolShare: number;
  /** Sum of raw prices over the pool (eligible players). */
  poolRawSum: number;
  k: number;
  effectiveMagicNumber: number;
  /** Players in this round who used a real score rather than a projection. */
  realScoresUsed: number;
  contributions: Map<number, { inPool: boolean; oldPrice: number; raw: number }>;
  /** Players re-priced this round (their third game or later). */
  eligibleCount: number;
  /** k from the formula, before any guard. */
  rawK: number;
  /**
   * True when the guard replaced k (too few eligible players, or k outside
   * K_GUARD_MIN to K_GUARD_MAX): one player's scenario then uses this k as
   * it is, rather than swapping himself into a pool too small to be stable.
   */
  kGuarded: boolean;
  /**
   * True when k is last season's for this week (preseason; see
   * lib/priceEngine/lastSeasonK.ts): like a guarded k, one player's
   * scenario uses it as it is.
   */
  kFromLastSeason?: boolean;
  /** Plain-language notes: the guard, the snapshot check, outsized moves. */
  diagnostics: string[];
}

/** The k guard (future rounds only; 2026's real k was 0.968 to 0.990). */
export const K_GUARD_MIN = 0.85;
export const K_GUARD_MAX = 1.05;
/** Fewer re-priced players than this and k isn't trusted. */
export const K_GUARD_MIN_ELIGIBLE = 50;
/** k for the season's first price change when the guard fires. */
export const K_GUARD_FIRST = 0.98;
/** A one-round projected move outside these multiples of the old price is reported (never clamped). */
export const MOVE_REPORT_MAX = 4;
export const MOVE_REPORT_MIN = 0.4;

/** Every diagnostic from a set of contexts, by round. */
export function contextDiagnostics(contexts: Map<number, ScaledRoundContext>): string[] {
  return [...contexts.values()].flatMap((c) => c.diagnostics.map((d) => `Round ${c.round}: ${d}`));
}

interface LeaguePlayerState {
  player: Player;
  price: number;
  scores: number[];
  /** Season average from real scores before the first estimated round. */
  projectedScore: number | null;
  /** Played their team's most recent completed game (lineup assumption). */
  inLineup: boolean;
}

function realScore(player: Player, round: number): number | null {
  const row = player.history.find((h) => h.round === round);
  return row && row.games > 0 ? row.score : null;
}

/**
 * Estimates k for each round from firstRound to lastRound.
 *
 * - Anchor: total of all prices after the previous round (published
 *   prices for completed rounds, model prices for estimated ones).
 * - A player with a real score this round uses it. Otherwise, if their team
 *   has a game still to play and they played their team's most recent
 *   completed game, they are assumed to play and score their season
 *   average from real scores before firstRound (no future data).
 * - A round counts as complete when every team with a game has a real
 *   score; its published prices then carry into the next round.
 *
 * Launch day (nothing played yet):
 * - With no price for firstRound - 1 (e.g. firstRound 0), a player's
 *   earliest published price (his starting price) is his old price. A
 *   player with no history prices at all (built from the season's list
 *   alone) starts from his own price; once he has history, it takes over.
 * - Before his team has played, a player with a `fallbackScore` (last
 *   season's projection) is assumed to play and score it; without one
 *   (a debutant), he isn't assumed to play.
 * - `anchorTotal` overrides the first round's anchor (the latest snapshot's
 *   pool total, which can include players missing from the data); later
 *   rounds keep the same difference from the modelled total.
 */
export function estimateScaledRoundContexts({
  players,
  firstRound,
  lastRound,
  baseMagicNumber,
  teamHasGame,
  anchorTotal: anchorOverride,
  fallbackScore,
  fixedK,
}: {
  players: Player[];
  firstRound: number;
  lastRound: number;
  baseMagicNumber: number;
  teamHasGame: (team: string, round: number) => boolean;
  /** The first round's anchor total, e.g. from the latest snapshot. */
  anchorTotal?: number | null;
  /** Projection for a player with no real scores yet (last season's). */
  fallbackScore?: (player: Player) => number | null;
  /**
   * k to use for a round instead of the formula's (preseason: last
   * season's actual k). Applies only when somebody is re-priced; the
   * guard doesn't apply to it.
   */
  fixedK?: ReadonlyMap<number, number>;
}): Map<number, ScaledRoundContext> {
  const states: LeaguePlayerState[] = [];

  for (const player of players) {
    const firstPriced = player.history
      .filter((h) => h.price != null)
      .reduce<Player["history"][number] | undefined>((a, h) => (!a || h.round < a.round ? h : a), undefined);
    const previous =
      player.history.find((h) => h.round === firstRound - 1) ??
      // Launch day: no earlier round, so his starting price.
      (firstPriced && firstRound <= firstPriced.round ? firstPriced : undefined) ??
      // No history prices at all (built from the list alone): his own price.
      (firstPriced === undefined && player.price > 0 ? { price: player.price } : undefined);

    if (previous?.price == null) {
      continue;
    }

    const playedRounds = player.history.filter(
      (h) => h.round < firstRound && h.games > 0,
    );
    const scores = playedRounds.map((h) => h.score as number);

    // Most recent round the player's team actually played before firstRound.
    let lastTeamGame: number | null = null;

    for (let round = firstRound - 1; round >= 0; round--) {
      if (teamHasGame(player.team, round)) {
        lastTeamGame = round;
        break;
      }
    }

    const fallback = scores.length === 0 ? (fallbackScore?.(player) ?? null) : null;

    states.push({
      player,
      price: previous.price,
      scores,
      projectedScore:
        scores.length === 0
          ? fallback
          : scores.reduce((t, s) => t + s, 0) / scores.length,
      inLineup:
        lastTeamGame !== null
          ? realScore(player, lastTeamGame) !== null
          : fallback !== null,
    });
  }

  const contexts = new Map<number, ScaledRoundContext>();

  // Players the data doesn't have (e.g. in the snapshot only) keep their
  // share of the anchor in every round.
  const modelledStart = states.reduce((t, s) => t + s.price, 0);
  const anchorOffset =
    anchorOverride != null && Number.isFinite(anchorOverride) ? anchorOverride - modelledStart : 0;
  const startNotes: string[] = [];
  if (anchorOffset !== 0) {
    startNotes.push(
      `the snapshot's pool total ($${Math.round(anchorOverride as number).toLocaleString("en-AU")}) differs from the players' starting prices ($${Math.round(modelledStart).toLocaleString("en-AU")}) by $${Math.round(anchorOffset).toLocaleString("en-AU")}, held for players not in the data.`,
    );
  }
  // The last k actually computed with players re-priced (for the guard).
  let previousK = null as number | null;

  for (let round = firstRound; round <= lastRound; round++) {
    const teamsWithRealScores = new Set(
      states
        .filter((s) => realScore(s.player, round) !== null)
        .map((s) => s.player.team),
    );

    const anchorTotal = states.reduce((t, s) => t + s.price, 0) + anchorOffset;
    const inputs: ScaledRoundPlayerInput[] = [];
    const thisRoundScores: (number | null)[] = [];
    let realScoresUsed = 0;
    let roundComplete = true;

    for (const state of states) {
      const team = state.player.team;
      const hasGame = teamHasGame(team, round);

      if (hasGame && !teamsWithRealScores.has(team)) {
        roundComplete = false;
      }

      let score = realScore(state.player, round);

      if (score !== null) {
        realScoresUsed += 1;
      } else if (
        hasGame &&
        !teamsWithRealScores.has(team) &&
        state.inLineup &&
        state.projectedScore !== null
      ) {
        score = state.projectedScore;
      }

      thisRoundScores.push(score);

      const lastTwo = state.scores.slice(-2);
      const eligible = score !== null && lastTwo.length === 2;

      inputs.push({
        playerId: state.player.id,
        oldPrice: state.price,
        category:
          score === null ? "didNotPlay" : eligible ? "eligible" : "under3",
        threeRoundAverage: eligible
          ? (lastTwo[0] + lastTwo[1] + (score as number)) / 3
          : 0,
      });
    }

    const formula = calculateScaledRoundPrices({
      players: inputs,
      baseMagicNumber,
      anchorTotal,
    });

    // The guard: only when somebody is re-priced this round.
    const eligibleCount = inputs.filter((input) => input.category === "eligible").length;
    const diagnostics = round === firstRound ? [...startNotes] : [];
    const lastSeason = eligibleCount > 0 ? fixedK?.get(round) : undefined;
    const unstable =
      lastSeason === undefined &&
      eligibleCount > 0 &&
      (eligibleCount < K_GUARD_MIN_ELIGIBLE || formula.k < K_GUARD_MIN || formula.k > K_GUARD_MAX);
    const k: number = lastSeason ?? (unstable ? (previousK ?? K_GUARD_FIRST) : formula.k);
    if (lastSeason !== undefined) {
      diagnostics.push(`k ${k.toFixed(4)} from last season's same week (preseason; the formula gave ${formula.k.toFixed(4)}).`);
    }
    if (unstable) {
      diagnostics.push(
        `k guard: ${eligibleCount} player(s) re-priced and k ${formula.k.toFixed(4)} (expected ${K_GUARD_MIN} to ${K_GUARD_MAX} with ${K_GUARD_MIN_ELIGIBLE}+ players); used ${k.toFixed(4)} (${previousK === null ? "the first-change default" : "the previous round's"}).`,
      );
    }
    if (eligibleCount > 0) previousK = k;

    const result = unstable || lastSeason !== undefined
      ? {
          ...formula,
          k,
          effectiveMagicNumber: baseMagicNumber * k,
          players: formula.players.map((player, index) =>
            player.category === "eligible"
              ? {
                  ...player,
                  predictedPrice: roundPriceToNearest100(
                    k * (0.75 * inputs[index].oldPrice + 0.25 * baseMagicNumber * inputs[index].threeRoundAverage),
                  ),
                }
              : player,
          ),
        }
      : formula;

    // Outsized one-round moves are reported (never clamped).
    const outsized = result.players.filter(
      (player) =>
        player.category === "eligible" &&
        (player.predictedPrice > player.oldPrice * MOVE_REPORT_MAX ||
          player.predictedPrice < player.oldPrice * MOVE_REPORT_MIN),
    );
    if (outsized.length > 0) {
      diagnostics.push(
        `${outsized.length} projected move(s) beyond ${MOVE_REPORT_MIN}x to ${MOVE_REPORT_MAX}x the old price (players ${outsized
          .slice(0, 10)
          .map((player) => player.playerId)
          .join(", ")}).`,
      );
    }

    let poolShare = anchorTotal;
    let poolRawSum = 0;
    const contributions: ScaledRoundContext["contributions"] = new Map();

    for (const input of inputs) {
      const inPool = input.category === "eligible";
      const raw = inPool
        ? 0.75 * input.oldPrice +
          0.25 * baseMagicNumber * input.threeRoundAverage
        : input.oldPrice;

      if (inPool) {
        poolRawSum += raw;
      } else {
        poolShare -= input.oldPrice;
      }

      contributions.set(input.playerId, {
        inPool,
        oldPrice: input.oldPrice,
        raw,
      });
    }

    contexts.set(round, {
      round,
      baseMagicNumber,
      anchorTotal,
      poolShare,
      poolRawSum,
      k: result.k,
      effectiveMagicNumber: result.effectiveMagicNumber,
      realScoresUsed,
      contributions,
      eligibleCount,
      rawK: formula.k,
      kGuarded: unstable,
      ...(lastSeason !== undefined ? { kFromLastSeason: true } : {}),
      diagnostics,
    });

    // Advance every player to the next round.
    states.forEach((state, index) => {
      const published = state.player.history.find((h) => h.round === round);

      state.price =
        roundComplete && published?.price != null
          ? published.price
          : result.players[index].predictedPrice;

      const score = thisRoundScores[index];

      if (score !== null) {
        state.scores.push(score);
      }
    });
  }

  return contexts;
}
