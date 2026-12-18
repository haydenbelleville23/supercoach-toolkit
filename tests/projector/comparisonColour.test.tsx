// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";

import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

// As of Round 10: Rounds 11 on are future rounds.
vi.hoisted(() => {
  vi.stubEnv("DEBUG_AS_OF_ROUND", "10");
});

import SeasonProjectionTable, {
  DOWN_TONE,
  NEUTRAL_PRICE_TONE,
  priceTone,
  UP_TONE,
} from "@/components/projector/SeasonProjectionTable";
import type { SeasonProjectionRow } from "@/types/projection";

afterEach(cleanup);

const row = (round: number, price: number, played = true): SeasonProjectionRow => ({
  round, played, isActual: false, score: played ? 80 : null, magicNumber: 5400, breakEven: 80,
  price, priceChange: null, threeRoundAverage: 80, opponent: played ? "CAR" : null, homeAway: played ? "H" : null,
});

const toneOf = (cell: HTMLElement) =>
  [UP_TONE, DOWN_TONE, NEUTRAL_PRICE_TONE].filter((tone) => cell.className.split(" ").includes(tone));
const bodyRows = () => within(screen.getByRole("table")).getAllByRole("row").slice(1);

/** Comparison with these baseline prices; each flat column has the same prices. */
function renderComparison(rows: SeasonProjectionRow[], current: number) {
  render(
    <SeasonProjectionTable
      rows={rows}
      startingPrice={current}
      onScoreChange={() => {}}
      comparison={{
        texts: ["70", "80", "90"],
        onTextChange: () => {},
        pricesFor: (round) => Array(3).fill(rows.find((r) => r.round === round)!.price),
      }}
    />,
  );
  const [now, ...future] = bodyRows();
  return {
    now: within(now).getAllByRole("cell").slice(2),
    /** Per round: the four price cells (baseline, then the three flat columns). */
    rounds: future.map((tr) => within(tr).getAllByRole("cell").slice(2)),
  };
}

describe("Comparison price colours: the change from the row above", () => {
  it("374,900 (Now), then 374,900, 374,900 (a bye), 362,700, 372,700, 374,700: neutral, neutral, red, green, green", () => {
    const prices = [374_900, 374_900, 362_700, 372_700, 374_700];
    // Round 12 is a bye: the price held.
    const rows = prices.map((price, i) => row(11 + i, price, i !== 1));
    const { now, rounds } = renderComparison(rows, 374_900);
    for (const cell of now) expect(toneOf(cell)).toEqual([NEUTRAL_PRICE_TONE]);
    const expected = [NEUTRAL_PRICE_TONE, NEUTRAL_PRICE_TONE, DOWN_TONE, UP_TONE, UP_TONE];
    rounds.forEach((cells, i) => {
      expect(cells).toHaveLength(4);
      // Baseline and each comparison column: the same class.
      for (const cell of cells) expect(toneOf(cell), `R${11 + i}`).toEqual([expected[i]]);
    });
  });

  it("the first round compares with the Now row", () => {
    const up = renderComparison([row(11, 380_000), row(12, 380_000)], 374_900);
    for (const cell of up.rounds[0]) expect(toneOf(cell)).toEqual([UP_TONE]);
    for (const cell of up.rounds[1]) expect(toneOf(cell)).toEqual([NEUTRAL_PRICE_TONE]);
    cleanup();
    const down = renderComparison([row(11, 370_000)], 374_900);
    for (const cell of down.rounds[0]) expect(toneOf(cell)).toEqual([DOWN_TONE]);
  });

  it("compares the price shown (to the nearest $100), and uses the Δ columns' green and red", () => {
    expect(priceTone(374_940, 374_900)).toBe(NEUTRAL_PRICE_TONE);
    expect(priceTone(374_960, 374_900)).toBe(UP_TONE);
    expect(priceTone(362_700, 374_900)).toBe(DOWN_TONE);
    expect(priceTone(null, 374_900)).toBe(NEUTRAL_PRICE_TONE);
    expect(priceTone(374_900, null)).toBe(NEUTRAL_PRICE_TONE);

    const rows = [row(11, 380_000), row(12, 370_000)].map((r) => ({ ...r, priceChange: r.price! - 375_000 }));
    render(<SeasonProjectionTable rows={rows} startingPrice={375_000} onScoreChange={() => {}} />);
    const [up, down] = bodyRows().map((tr) => within(tr).getAllByRole("cell"));
    // Δ Rd (column 4) uses the same classes.
    expect(up[4].className.split(" ")).toContain(UP_TONE);
    expect(down[4].className.split(" ")).toContain(DOWN_TONE);
  });

  it("Season projection's Price column is unchanged: not coloured", () => {
    render(<SeasonProjectionTable rows={[row(11, 380_000), row(12, 370_000), row(13, 370_000)]} startingPrice={375_000} onScoreChange={() => {}} />);
    for (const tr of bodyRows()) {
      const price = within(tr).getAllByRole("cell")[2];
      expect(toneOf(price)).toEqual([]);
      expect(price.className).not.toMatch(/text-(emerald|red|slate)-/);
      expect(price.className).toContain("font-semibold");
    }
  });
});
