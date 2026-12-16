import type { Player } from "@/types/player";

export type LivePlayerProjection = {
  player: Player;

  liveScore: number;

  currentPrice: number;
  /** Null for a player with no breakeven yet (built from the list alone). */
  currentBreakEven: number | null;

  projectedPrice: number;
  projectedPriceChange: number;

  nextBreakEven: number | null;
};

export type LiveScoreOverrides = Record<
  number,
  number
>;