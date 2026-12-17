/**
 * Column names and explanations for the Cash Cows numbers, in one place:
 * Cash Cows and the My Team Watchlist tab use them for headers, header
 * info popovers and the sort dropdown, and tests read them from here.
 *
 * Headers are written in title case; the tables show them in capitals.
 */

export type CashCowColumnId =
  | "price"
  | "breakeven"
  | "projectedAverage"
  | "peakGain"
  | "peakRound"
  | "rise1"
  | "rise3"
  | "rise5";

export interface CashCowColumnLabel {
  /** Column header (single line). */
  header: string;
  /** The sort dropdown's name for this column, where it differs from the header. */
  sortLabel?: string;
  /** The header's info popover. */
  info: string;
}

const RISE_BYE_NOTE = "If the player has a bye in that window, it covers only the rounds he plays.";

export const CASH_COW_COLUMNS: Record<CashCowColumnId, CashCowColumnLabel> = {
  price: { header: "Price", info: "Current price." },
  breakeven: {
    header: "BE",
    info: "Breakeven: the score needed next round to hold the current price. Before Round 1, the score needed in his third game, when his price first changes, if his earlier games match his projected score.",
  },
  projectedAverage: {
    header: "Proj",
    info: "The projected average score used for these projections. Before Round 1 this uses last season's average (the season before's, for a player who missed last season).",
  },
  peakGain: {
    header: "Peak $",
    sortLabel: "Peak $",
    info: "Total rise in price from now until it stops rising, using the projected scores. Assumes the player is selected every round.",
  },
  peakRound: { header: "Peak Rd", info: "The round the price stops rising." },
  rise1: {
    header: "+1R",
    sortLabel: "+1 Round",
    info: `Projected price change over the next round. ${RISE_BYE_NOTE}`,
  },
  rise3: {
    header: "+3R",
    sortLabel: "+3 Rounds",
    info: `Projected price change over the next 3 rounds. ${RISE_BYE_NOTE}`,
  },
  rise5: {
    header: "+5R",
    sortLabel: "+5 Rounds",
    info: `Projected price change over the next 5 rounds. ${RISE_BYE_NOTE}`,
  },
};

/** "Includes a bye: covers 2 of 3 rounds" (tooltip and accessible label). */
export function byeWindowLabel(games: number, rounds: number): string {
  return `Includes a bye: covers ${games} of ${rounds} rounds`;
}
