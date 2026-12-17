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

const CURRENT = 400_000;
const row = (round: number, price: number, played = true): SeasonProjectionRow => ({
  round, played, isActual: false, score: played ? 80 : null, magicNumber: 5400, breakEven: 80,
  price, priceChange: price - CURRENT, threeRoundAverage: 80, opponent: played ? "CAR" : null, homeAway: played ? "H" : null,
});
// Above, below, equal, and a bye holding a price below his current one.
const rows = [row(11, 450_000), row(12, 350_000), row(13, CURRENT), row(14, 350_000, false)];
const TONES = [UP_TONE, DOWN_TONE, NEUTRAL_PRICE_TONE, DOWN_TONE];

const toneOf = (cell: HTMLElement) =>
  [UP_TONE, DOWN_TONE, NEUTRAL_PRICE_TONE].filter((tone) => cell.className.split(" ").includes(tone));
const bodyRows = () => within(screen.getByRole("table")).getAllByRole("row").slice(1);

describe("Comparison price colours", () => {
  it("the same price has the same colour in the baseline Price and each comparison column", () => {
    render(
      <SeasonProjectionTable
        rows={rows}
        startingPrice={CURRENT}
        onScoreChange={() => {}}
        comparison={{
          texts: ["70", "80", "90"],
          onTextChange: () => {},
          // Each comparison column has the baseline's price that round.
          pricesFor: (round) => Array(3).fill(rows.find((r) => r.round === round)!.price),
        }}
      />,
    );
    const [now, ...future] = bodyRows();
    // Now: neutral in all four.
    for (const cell of within(now).getAllByRole("cell").slice(2)) expect(toneOf(cell)).toEqual([NEUTRAL_PRICE_TONE]);
    future.forEach((tr, i) => {
      const cells = within(tr).getAllByRole("cell").slice(2);
      expect(cells).toHaveLength(4);
      for (const cell of cells) expect(toneOf(cell), `R${rows[i].round}`).toEqual([TONES[i]]);
    });
  });

  it("is one function on the same green and red as Season projection's changes", () => {
    expect(priceTone(450_000, CURRENT)).toBe(UP_TONE);
    expect(priceTone(350_000, CURRENT)).toBe(DOWN_TONE);
    expect(priceTone(CURRENT, CURRENT)).toBe(NEUTRAL_PRICE_TONE);
    expect(priceTone(null, CURRENT)).toBe(NEUTRAL_PRICE_TONE);

    render(<SeasonProjectionTable rows={rows} startingPrice={CURRENT} onScoreChange={() => {}} />);
    const [up, down] = bodyRows().map((tr) => within(tr).getAllByRole("cell"));
    // Δ Rd (column 4): the same classes.
    expect(up[4].className.split(" ")).toContain(UP_TONE);
    expect(down[4].className.split(" ")).toContain(DOWN_TONE);
  });

  it("Season projection's Price column is unchanged: not coloured", () => {
    render(<SeasonProjectionTable rows={rows} startingPrice={CURRENT} onScoreChange={() => {}} />);
    for (const tr of bodyRows()) {
      const price = within(tr).getAllByRole("cell")[2];
      expect(toneOf(price)).toEqual([]);
      expect(price.className).not.toMatch(/text-(emerald|red|slate)-/);
      expect(price.className).toContain("font-semibold");
    }
  });
});
