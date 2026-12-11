import { describe, expect, it } from "vitest";

import { getWindowRise, type CashCowProjectedRound } from "@/lib/cashcows";
import { byeWindowLabel, CASH_COW_COLUMNS } from "@/lib/cashcows/columnLabels";

// As of Round 10 of a 24-round season; the player is $300,000 now and
// rises $10,000 after each game. Byes are rounds missing from the list
// (no game, so no score; the price holds).
const COMPLETED = 10;
const FINAL = 24;
const PRICE = 300_000;

function rounds(byes: number[] = [], completed = COMPLETED): CashCowProjectedRound[] {
  const list: CashCowProjectedRound[] = [];
  let price = PRICE;
  for (let round = completed + 1; round <= FINAL; round += 1) {
    if (byes.includes(round)) continue;
    price += 10_000;
    list.push({ round, score: 80, price, priceChange: 10_000 });
  }
  return list;
}

const rise = (byes: number[], window: number, completed = COMPLETED) =>
  getWindowRise(rounds(byes, completed), PRICE, window, completed, FINAL);

describe("+1R / +3R / +5R with a bye in the window", () => {
  it("without a bye, covers every round of the window", () => {
    expect(rise([], 1)).toEqual({ value: 10_000, games: 1, rounds: 1 });
    expect(rise([], 3)).toEqual({ value: 30_000, games: 3, rounds: 3 });
    expect(rise([], 5)).toEqual({ value: 50_000, games: 5, rounds: 5 });
  });

  it("a bye in the window's first round: the move runs to the window's last round (2 games of 3)", () => {
    expect(rise([11], 3)).toEqual({ value: 20_000, games: 2, rounds: 3 });
  });

  it("a bye in the middle: 2 games of 3", () => {
    expect(rise([12], 3)).toEqual({ value: 20_000, games: 2, rounds: 3 });
  });

  it("a bye in the window's last round: through the last round with a game, not a dash", () => {
    // Before, the value was the price after Round 13 itself: a bye there gave "-".
    expect(rise([13], 3)).toEqual({ value: 20_000, games: 2, rounds: 3 });
    expect(rise([15], 5)).toEqual({ value: 40_000, games: 4, rounds: 5 });
  });

  it("two byes in one window: 1 game of 3, 3 of 5", () => {
    expect(rise([11, 13], 3)).toEqual({ value: 10_000, games: 1, rounds: 3 });
    expect(rise([12, 14], 5)).toEqual({ value: 30_000, games: 3, rounds: 5 });
  });

  it("no game in the window: a dash", () => {
    expect(rise([11], 1)).toEqual({ value: null, games: 0, rounds: 1 });
    expect(rise([11, 12, 13], 3).value).toBeNull();
  });

  it("a window running past the final round: a dash, as before", () => {
    // As of Round 22 of 24: +1R and the 2 rounds left are fine; +3R and +5R run past Round 24.
    expect(rise([], 1, 22)).toEqual({ value: 10_000, games: 1, rounds: 1 });
    expect(rise([], 3, 22).value).toBeNull();
    expect(rise([], 5, 22).value).toBeNull();
    // Exactly to the final round is fine.
    expect(rise([], 3, 21)).toEqual({ value: 30_000, games: 3, rounds: 3 });
  });

  it("labels a shortened window and explains it in the header tooltips", () => {
    expect(byeWindowLabel(2, 3)).toBe("Includes a bye: covers 2 of 3 rounds");
    for (const id of ["rise3", "rise5"] as const) {
      expect(CASH_COW_COLUMNS[id].info).toMatch(/^Projected price change over the next \d rounds\./);
      expect(CASH_COW_COLUMNS[id].info).toContain(
        "If the player has a bye in that window, it covers only the rounds he plays.",
      );
    }
  });
});
