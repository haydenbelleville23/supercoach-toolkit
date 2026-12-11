import { CURRENT_COMPLETED_ROUND } from "@/data/season";

import type { Player } from "@/types/player";

/**
 * Who Cash Cows lists (All players):
 * - a player with at least one score this season (his price starts moving
 *   after his third game, so a debut is when people look for him);
 * - before Round 1 is completed (launch day, or straight after Opening
 *   Round), also players with no games yet, on last season's numbers;
 * - never a player without a price, and never one with no projected round
 *   left (calculateCashCowRow drops those after projecting).
 *
 * Mid-season, a player yet to play isn't listed: he may never be picked,
 * and his projection would assume he's selected every round. He's counted
 * in the count line and turns up when searched for.
 */
export function isCashCowEligible(
  player: Pick<Player, "price" | "games" | "recentScores">,
  completedRound: number = CURRENT_COMPLETED_ROUND,
): boolean {
  if (!Number.isFinite(player.price)) return false;
  if (player.recentScores.length >= 1) return true;
  return completedRound < 1 && player.games === 0;
}

/** The breakeven exists once a player has two scores (the price engine needs two earlier scores). */
export function hasBreakeven(player: Pick<Player, "recentScores">): boolean {
  return player.recentScores.length >= 2;
}

/** Why a player isn't listed on Cash Cows (All players). */
export type CashCowHiddenReason = "not-played" | "no-price" | "no-rounds-left";

/**
 * The reason for a player who isn't listed. Call it only for players
 * calculateCashCowRows left out: an eligible player can only have been left
 * out because no projected round is left.
 */
export function cashCowHiddenReason(
  player: Pick<Player, "price" | "games" | "recentScores">,
  completedRound: number = CURRENT_COMPLETED_ROUND,
): CashCowHiddenReason {
  if (!Number.isFinite(player.price)) return "no-price";
  if (!isCashCowEligible(player, completedRound)) return "not-played";
  return "no-rounds-left";
}

/** Short label for a hidden player's row and the count popover. */
export const HIDDEN_REASON_LABELS: Record<CashCowHiddenReason, string> = {
  "not-played": "hasn't played this season",
  "no-price": "no price",
  "no-rounds-left": "no rounds left",
};
