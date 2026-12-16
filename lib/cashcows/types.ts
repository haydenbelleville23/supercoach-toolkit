import type { Player } from "@/types/player";

export type CashCowProjectedRound = {
  round: number;
  score: number;
  price: number;
  priceChange: number | null;
  opponent?: string | null;
  homeAway?: "H" | "A" | null;
  /** The matchup adjustment included in the score (Projected mode, switch on). */
  matchupAdjustment?: number | null;
};

/** A price move over a window of rounds, and how many games it covers. */
export type CashCowRise = {
  value: number | null;
  /** Rounds in the window in which the player has a game. */
  games: number;
  /** Rounds in the window. */
  rounds: number;
};

export type CashCowRow = {
  player: Player;

  projectedAverage: number;
  /** Some projected scores come from last season ("based on last season"). */
  lastSeason?: boolean;

  toppedOutPrice: number;
  toppedOutGain: number;
  toppedOutRound: number | null;

  /**
   * The breakeven for the round his price first changes (his third game),
   * with his earlier games at their projected scores: the projection's own
   * breakeven search. Null at the search limits or if no third game is
   * projected. Shown in the BE column for a player without two scores.
   */
  firstChangeBreakEven: number | null;

  /** Price moves over the next 1, 3 and 5 rounds (see getWindowRise). */
  rise1: number | null;
  rise3: number | null;
  rise5: number | null;
  /** How many of each window's rounds the move covers (fewer with a bye). */
  riseWindows: { rise1: CashCowRise; rise3: CashCowRise; rise5: CashCowRise };

  projectedRounds: CashCowProjectedRound[];
};

export type CashCowScoreOverrides = Record<
  number,
  Record<number, number>
>;