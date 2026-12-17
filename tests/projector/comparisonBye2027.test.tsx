// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * Comparison in a 2027 preseason (fixtures as in byeRows.test.tsx): no
 * Round 0 row, and a bye holds the price.
 */
vi.hoisted(() => {
  vi.stubEnv("DEBUG_SEASON", "2027");
  vi.stubEnv("PLAYERS_DATA_SEASON", "2027");
  vi.stubEnv("PLAYERS_ARE_SAMPLE", "true");
});

const { game } = vi.hoisted(() => ({
  game: (id: number, round: number, home: string, away: string) => ({
  id, season: "2027", round, kickoff: null, location: null,
  team1: { id, abbrev: home, name: home }, team2: { id: id + 100, abbrev: away, name: away },
  }),
}));

vi.mock("@/data/2026/fixtures-raw.json", () => ({
  default: {
    season: 2027,
    downloadedAt: "",
    sample: true,
    rounds: [
      { round: 0, response: [] },
      { round: 1, response: [game(1, 1, "CAR", "RIC"), game(2, 1, "GEE", "COL")] },
      // GEE and COL are off in Round 2.
      { round: 2, response: [game(3, 2, "CAR", "RIC")] },
      { round: 3, response: [game(4, 3, "CAR", "GEE"), game(5, 3, "COL", "RIC")] },
    ],
  },
}));

vi.mock("@/data/2026/players-normalised.json", async () => {
  const { readFileSync } = await import("node:fs");
  return { default: JSON.parse(readFileSync("data/2027/players-normalised.sample.json", "utf8")) };
});

import ComparisonTable from "@/components/projector/ComparisonTable";
import { CURRENT_COMPLETED_ROUND } from "@/data/season";
import { buildPlayerRows } from "@/lib/projector/buildPlayerRows";
import { calculateScaledProjectionRows } from "@/lib/projector/calculateScaledProjectionRows";
import { comparisonRows } from "@/lib/projector/comparison";
import { playerRepository } from "@/lib/repository/PlayerRepository";
import type { Player } from "@/types/player";

afterEach(cleanup);

const player = (team: string): Player => ({
  ...playerRepository.getAll().find((p) => p.team === team)!,
  team,
});

describe("Comparison in 2027", () => {
  it("is the 2027 preseason", () => {
    expect(CURRENT_COMPLETED_ROUND).toBe(-1);
  });

  it("no R0 row; a bye shows BYE and holds the price", () => {
    const gee = player("GEE");
    const rows = comparisonRows(gee, 100);
    expect(rows.map((r) => r.round).slice(0, 3)).toEqual([1, 2, 3]);
    expect(rows[1].played).toBe(false);
    expect(rows[1].price).toBe(rows[0].price);

    const baseline = calculateScaledProjectionRows(buildPlayerRows(gee, "projected", {}, { matchup: false }), gee);
    render(<ComparisonTable player={gee} rows={baseline} onScoreChange={() => {}} texts={["70", "80", "90"]} onTextChange={() => {}} heading={null} />);
    const text = screen.getAllByRole("row").map((row) => row.textContent ?? "");
    expect(text[1]).toMatch(/^Now/);
    expect(text.some((t) => t.startsWith("R0"))).toBe(false);
    const r1 = screen.getAllByRole("row").find((r) => r.textContent?.startsWith("R1"))!;
    const r2 = screen.getAllByRole("row").find((r) => r.textContent?.startsWith("R2"))!;
    expect(r2).toHaveTextContent("BYE");
    expect(r1).not.toHaveTextContent("BYE");
    // Score "-" on the bye, and every price (baseline and comparison) holds.
    expect(r2.querySelectorAll("td")[1].textContent).toBe("-");
    const prices = (row: HTMLElement) => [...row.querySelectorAll("td")].slice(2).map((td) => td.textContent);
    expect(prices(r2)).toEqual(prices(r1));
  });
});
