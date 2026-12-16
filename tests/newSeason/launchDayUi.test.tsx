// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import RiseValue from "@/components/cashcows/RiseValue";
import PlayerStatChips from "@/components/projector/PlayerStatChips";
import PlayerStats from "@/components/projector/PlayerStats";
import SeasonProjectionTable from "@/components/projector/SeasonProjectionTable";
import { formatChangeCompact, formatMoneyCompact } from "@/lib/format";
import { seasonStatLabels } from "@/lib/projector/seasonStatLabels";
import { CURRENT_COMPLETED_ROUND } from "@/data/season";
import { SEASON_YEAR } from "@/lib/season/seasonYear";
import type { Player } from "@/types/player";
import type { SeasonProjectionRow } from "@/types/projection";

afterEach(cleanup);

function listOnly(over: Partial<Player> = {}): Player {
  return {
    id: 1, championDataId: null, name: "P1", team: "CAR", teamName: "Carlton", positions: ["MID"], price: 113_500,
    games: 0, average: 0, average3: 0, average5: 0, recentScores: [], history: [],
    breakeven: null, ownership: null, previousGames: 12, previousAverage: 81.25, active: true, availability: null,
    ...over,
  };
}

const row = (round: number, breakEven: number | null): SeasonProjectionRow => ({
  round, played: true, isActual: false, score: 60, magicNumber: 5400, breakEven,
  price: 120_000, priceChange: 1_000, threeRoundAverage: 55, opponent: "RIC", homeAway: "H",
});

// Rounds after the current one, so the table shows them.
const R = Math.max(0, CURRENT_COMPLETED_ROUND);

describe("breakevens in the Projector table", () => {
  it("shows a genuine negative breakeven, and a dash where there is none", () => {
    render(<SeasonProjectionTable rows={[row(R + 1, null), row(R + 2, -29.4), row(R + 3, 47.2)]} startingPrice={113_500} onScoreChange={() => {}} />);
    const cells = screen.getAllByRole("row").slice(1).map((r) => r.textContent ?? "");
    expect(cells.some((text) => text.includes("-29"))).toBe(true);
    expect(cells.some((text) => text.includes("48"))).toBe(true);
    expect(cells.join(" ")).not.toMatch(/-200|600/);
  });
});

describe("season stats before a player's first game", () => {
  it("show last season's average and dashes, never 0.0", () => {
    expect(seasonStatLabels(listOnly(), 2027)).toEqual({ average: { label: "2026 avg", value: "81.3" }, average3: "-", average5: "-" });
    expect(seasonStatLabels(listOnly({ previousGames: 0, previousAverage: 0 }), 2027).average).toEqual({ label: "2026 avg", value: "-" });
    expect(seasonStatLabels(listOnly({ games: 3, average: 70, average3: 71, average5: 70 }), 2027)).toEqual({
      average: { label: "Avg", value: "70.0" }, average3: "71.0", average5: "70.0",
    });
  });

  it("in the Projector header chips (Gms 0 stays)", () => {
    const { container } = render(<PlayerStatChips player={listOnly()} />);
    const text = container.textContent ?? "";
    expect(text).toContain(`${SEASON_YEAR - 1} avg81.3`);
    expect(text).toContain("3RA-");
    expect(text).toContain("5RA-");
    expect(text).toContain("Gms0");
    expect(text).toContain("BE-");
    expect(text).not.toContain("0.0");
  });

  it("on the engine page", () => {
    const { container } = render(<PlayerStats player={listOnly()} />);
    const text = container.textContent ?? "";
    expect(text).toContain(`${SEASON_YEAR - 1} avg81.3`);
    expect(text).toContain("Breakeven-");
    expect(text).not.toContain("0.0");
  });
});

describe("Cash Cows +1R/+3R/+5R cells", () => {
  it("show the bye dot only beside a value", () => {
    const withValue = render(<RiseValue rise={{ value: 12_300, games: 2, rounds: 3 }} />);
    expect(withValue.container.querySelector("[data-bye-window]")).not.toBeNull();
    expect(withValue.container.textContent).toContain("+$12,300");
    cleanup();

    for (const rise of [{ value: 0, games: 2, rounds: 3 }, { value: null, games: 0, rounds: 3 }, null]) {
      const { container } = render(<RiseValue rise={rise} />);
      expect(container.querySelector("[data-bye-window]")).toBeNull();
      expect(container.querySelector(".rounded-full")).toBeNull();
      expect(container.textContent).toBe("-");
      cleanup();
    }
  });

  it("shorten seven-digit values so they can't overlap", () => {
    const { container } = render(<RiseValue rise={{ value: 241_384_300, games: 3, rounds: 3 }} />);
    expect(container.textContent).toBe("+$241.4M");
    expect(formatMoneyCompact(241_497_800)).toBe("$241.5M");
    expect(formatMoneyCompact(1_000_000)).toBe("$1.0M");
    expect(formatMoneyCompact(999_900)).toBe("$999,900");
    expect(formatChangeCompact(-1_250_000)).toBe("−$1.3M");
    expect(formatChangeCompact(12_300)).toBe("+$12,300");
    expect(formatChangeCompact(0)).toBe("-");
  });
});
