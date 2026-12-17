import { CURRENT_COMPLETED_ROUND, FINAL_ROUND } from "@/data/season";
import { isListedRound } from "@/lib/fixtures";

import {
  buildPlayerRows,
  calculateScaledProjectionRows,
} from "@/lib/projector";

import { isCashCowEligible } from "./eligibility";

import type { ProjectionMode } from "@/lib/projector";
import type { ScaledRoundContext } from "@/lib/priceEngine/estimateScaledRoundContexts";
import type { Player } from "@/types/player";
import type { SeasonProjectionRow } from "@/types/projection";

import type {
  CashCowProjectedRound,
  CashCowRise,
  CashCowRow,
  CashCowScoreOverrides,
} from "./types";

function applyScoreOverrides(
  rows: SeasonProjectionRow[],
  playerId: number,
  scoreOverrides: CashCowScoreOverrides,
): SeasonProjectionRow[] {
  const playerOverrides =
    scoreOverrides[playerId];

  if (!playerOverrides) {
    return rows;
  }

  return rows.map((row) => {
    if (
      row.round <= CURRENT_COMPLETED_ROUND
    ) {
      return row;
    }

    const overriddenScore =
      playerOverrides[row.round];

    if (overriddenScore === undefined) {
      return row;
    }

    return {
      ...row,
      score: overriddenScore,
      played: true,
      isActual: false,
      // A typed score wins, so no adjustment (or last-season basis) is in it.
      matchupAdjustment: null,
      lastSeason: false,
    };
  });
}

function getProjectedRounds(
  calculatedRows: SeasonProjectionRow[],
): CashCowProjectedRound[] {
  return calculatedRows
    .filter(
      (row) =>
        row.round > CURRENT_COMPLETED_ROUND &&
        row.score !== null &&
        row.price !== null &&
        Number.isFinite(row.score) &&
        Number.isFinite(row.price),
    )
    .map((row) => ({
      round: row.round,
      score: row.score as number,
      price: row.price as number,
      priceChange: row.priceChange,
      opponent: row.opponent,
      homeAway: row.homeAway,
      matchupAdjustment: row.matchupAdjustment ?? null,
    }));
}

function getProjectedAverage(
  projectedRounds: CashCowProjectedRound[],
): number {
  if (projectedRounds.length === 0) {
    return 0;
  }

  const totalScore = projectedRounds.reduce(
    (total, round) =>
      total + round.score,
    0,
  );

  return Math.round(
    totalScore / projectedRounds.length,
  );
}

/**
 * The price move over the next `windowRounds` calendar rounds. With a bye
 * in the window it runs to the last round in the window in which the
 * player has a game (price after that round minus the current price), so
 * a bye never turns the move into a dash. Null (a dash) when the player
 * has no game in the window, or when the window runs past the season's
 * final round (as before: there's no price after the window to compare).
 */
export function getWindowRise(
  projectedRounds: readonly CashCowProjectedRound[],
  currentPrice: number,
  windowRounds: number,
  completedRound: number = CURRENT_COMPLETED_ROUND,
  finalRound: number = FINAL_ROUND,
  /** Rounds that count: those with fixtures (a round no team plays isn't in any window). */
  listedRound: (round: number) => boolean = isListedRound,
): CashCowRise {
  // The window: the next windowRounds listed rounds.
  const windowList: number[] = [];
  for (let round = completedRound + 1; round <= finalRound && windowList.length < windowRounds; round += 1) {
    if (listedRound(round)) windowList.push(round);
  }

  if (windowList.length < windowRounds) {
    return { value: null, games: 0, rounds: windowRounds };
  }

  const lastRound = windowList[windowList.length - 1];

  // Rounds with a projected game (byes have no score, so aren't here).
  const games = projectedRounds.filter(
    (round) => round.round > completedRound && round.round <= lastRound,
  );

  if (games.length === 0) {
    return { value: null, games: 0, rounds: windowRounds };
  }

  const last = games.reduce((latest, round) => (round.round > latest.round ? round : latest));

  return { value: last.price - currentPrice, games: games.length, rounds: windowRounds };
}

export function calculateCashCowRow(
  player: Player,
  mode: ProjectionMode,
  scoreOverrides: CashCowScoreOverrides = {},
  /** Round estimates, e.g. with live scores applied (useLiveRoundContext). */
  contexts?: Map<number, ScaledRoundContext>,
  /**
   * Add the matchup adjustment in Projected mode (the shared switch;
   * default off), with Fixture Difficulty's "Include last season" setting.
   */
  { matchup = false, includeLastSeason = true }: { matchup?: boolean; includeLastSeason?: boolean } = {},
): CashCowRow | null {
  // Who is listed: see lib/cashcows/eligibility.ts.
  if (!isCashCowEligible(player)) {
    return null;
  }

  // Projected mode uses the Projector's method: season average plus the
  // opponent's position difficulty when the matchup switch is on.
  const baseRows = buildPlayerRows(
    player,
    mode,
    {},
    { matchup, includeLastSeason },
  );

  const rowsWithOverrides =
    applyScoreOverrides(
      baseRows,
      player.id,
      scoreOverrides,
    );

  const calculatedRows =
    calculateScaledProjectionRows(
      rowsWithOverrides,
      player,
      contexts,
    );

  const projectedRounds =
    getProjectedRounds(calculatedRows);

  const firstChangeBreakEven = getFirstChangeBreakEven(calculatedRows, player);

  if (projectedRounds.length === 0) {
    return null;
  }

  const toppedOutRound =
  findToppedOutRound(projectedRounds);

  const rise1 = getWindowRise(projectedRounds, player.price, 1);
  const rise3 = getWindowRise(projectedRounds, player.price, 3);
  const rise5 = getWindowRise(projectedRounds, player.price, 5);

  return {
    player,

    projectedAverage:
      getProjectedAverage(
        projectedRounds,
      ),

    ...(calculatedRows.some((row) => row.lastSeason) ? { lastSeason: true } : {}),

    toppedOutPrice: toppedOutRound.price,

    toppedOutGain:
        toppedOutRound.price - player.price,

    toppedOutRound:
        toppedOutRound.round,

    firstChangeBreakEven,

    rise1: rise1.value,
    rise3: rise3.value,
    rise5: rise5.value,
    riseWindows: { rise1, rise3, rise5 },

    projectedRounds,
  };
}

/**
 * The breakeven in the round of his third game, the first round his price
 * can change (a price needs three scores). Games already played count;
 * the rest are the projected rounds in order, at their projected (or
 * overridden) scores. With two or more games played, his next game's.
 */
function getFirstChangeBreakEven(
  calculatedRows: SeasonProjectionRow[],
  player: Player,
): number | null {
  const played = player.history.filter(
    (row) => row.round <= CURRENT_COMPLETED_ROUND && row.games > 0,
  ).length;
  const futureGames = calculatedRows.filter(
    (row) => row.round > CURRENT_COMPLETED_ROUND && row.played && row.score !== null,
  );
  const thirdGame = futureGames[Math.max(0, 2 - played)];
  return thirdGame?.breakEven ?? null;
}

function findToppedOutRound(
  projectedRounds: CashCowProjectedRound[],
): CashCowProjectedRound {
  const TOPPED_OUT_THRESHOLD = 10_000;
  const LOOKAHEAD_ROUNDS = 3;

  for (
    let index = 0;
    index < projectedRounds.length;
    index += 1
  ) {
    const currentRound = projectedRounds[index];

    const lookaheadIndex = Math.min(
      index + LOOKAHEAD_ROUNDS,
      projectedRounds.length - 1,
    );

    const futureRound =
      projectedRounds[lookaheadIndex];

    const futureGain =
      futureRound.price - currentRound.price;

    if (futureGain < TOPPED_OUT_THRESHOLD) {
      return currentRound;
    }
  }

  return projectedRounds[
    projectedRounds.length - 1
  ];
}

export function calculateCashCowRows(
  players: Player[],
  mode: ProjectionMode,
  scoreOverrides: CashCowScoreOverrides = {},
  contexts?: Map<number, ScaledRoundContext>,
  options: { matchup?: boolean; includeLastSeason?: boolean } = {},
): CashCowRow[] {
  return players
    .map((player) =>
      calculateCashCowRow(
        player,
        mode,
        scoreOverrides,
        contexts,
        options,
      ),
    )
    .filter(
      (row): row is CashCowRow =>
        row !== null,
    );
}