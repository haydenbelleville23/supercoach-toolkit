// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The 2027 preseason on the real 2027 fixtures (Rounds 1-24, no Opening
 * Round) and the real 2027 players (no games): 2026 alone, a caption, no
 * switch, and no Round 0 anywhere.
 */
vi.hoisted(() => {
  vi.stubEnv("DEBUG_SEASON", "2027");
  vi.stubEnv("PLAYERS_DATA_SEASON", "2027");
});

vi.mock("@/data/2026/fixtures-raw.json", async () => {
  const { readFileSync } = await import("node:fs");
  return { default: JSON.parse(readFileSync("data/2027/fixtures-raw.json", "utf8")) };
});

vi.mock("@/data/2026/players-normalised.json", async () => {
  const { readFileSync } = await import("node:fs");
  return { default: JSON.parse(readFileSync("data/2027/players-normalised.json", "utf8")) };
});

import FixtureDifficultyTool from "@/components/fixtureDifficulty/FixtureDifficultyTool";
import { CURRENT_COMPLETED_ROUND } from "@/data/season";
import {
  currentMatchup,
  currentPositionDifficulty,
  DIFFICULTY_BASIS,
  DIFFICULTY_CAPTION,
  LAST_SEASON_SWITCH_AVAILABLE,
} from "@/lib/fixtureDifficulty/current";
import { getFixtureDifficultyData } from "@/lib/fixtureDifficulty/pageData";
import { blendPositionCells } from "@/lib/fixtureDifficulty/seasonCells";
import { SEASON_CELLS_FILES } from "@/lib/fixtureDifficulty/seasonCellsFiles";
import { includeLastSeasonKey } from "@/lib/fixtureDifficulty/useIncludeLastSeason";
import { playerRepository } from "@/lib/repository/PlayerRepository";

beforeEach(() => window.localStorage.clear());
afterEach(cleanup);

const headers = () =>
  within(screen.getByRole("table"))
    .getAllByRole("columnheader")
    .map((h) => (h.textContent ?? "").replace(/[↕▲▼]/g, "").trim());

describe("Fixture Difficulty, 2027 before Round 1", () => {
  const data = getFixtureDifficultyData();

  it("uses 2026 alone at full weight, with the caption and no switch", () => {
    expect(CURRENT_COMPLETED_ROUND).toBe(-1);
    expect(LAST_SEASON_SWITCH_AVAILABLE).toBe(false);
    expect(DIFFICULTY_BASIS).toEqual({ kind: "previous", season: 2026 });
    expect(DIFFICULTY_CAPTION).toBe("Based on 2026 results until Round 1.");
    expect(data.caption).toBe("Based on 2026 results until Round 1.");
    const alone = blendPositionCells([{ ...SEASON_CELLS_FILES[2026], weight: 1 }]);
    expect(currentPositionDifficulty(true)).toEqual(alone);
    expect(currentPositionDifficulty(false)).toEqual(alone);

    // A saved "off" changes nothing while there's nothing to switch.
    window.localStorage.setItem(includeLastSeasonKey(2027), "off");
    render(<FixtureDifficultyTool data={data} />);
    expect(screen.queryByRole("switch", { name: "Include last season" })).toBeNull();
    expect(screen.queryByRole("status")).toBeNull(); // no info box
  });

  it("has no Round 0 in any view, and the Fixtures view starts at Round 1", () => {
    expect(data.rounds?.[0]).toBe(1);
    expect(data.rounds).not.toContain(0);
    render(<FixtureDifficultyTool data={data} />);
    expect(headers().filter((h) => /^R\d/.test(h))[0]).toBe("R1");
    expect(headers()).not.toContain("R0");
    expect(screen.getByText(/Every round from Round 1 is shown/)).toBeInTheDocument();
    expect(screen.queryAllByText("BYE").length).toBeGreaterThan(0); // the real byes (Rounds 11-15)
    for (const view of ["Positions", "Teams"]) {
      fireEvent.click(screen.getByRole("tab", { name: view }));
      expect(headers().some((h) => /^R\d/.test(h))).toBe(false);
    }
    for (const rows of Object.values(data.fixtures)) {
      for (const row of rows) {
        expect(row.cells[0].round).toBe(1);
        // No empty round shown as a bye: every bye is in a round other clubs play.
        expect(row.cells.filter((c) => c.bye).every((c) => c.round >= 11 && c.round <= 15)).toBe(true);
      }
    }
  });

  it("Next 5 starts from Round 1 (Rounds 1-5, no byes there)", () => {
    for (const row of data.fixtures.MID) {
      const first5 = row.cells.filter((c) => c.round >= 1 && c.round <= 5).map((c) => c.value as number);
      expect(first5).toHaveLength(5);
      expect(row.next5).toBeCloseTo(first5.reduce((t, v) => t + v, 0) / 5, 12);
    }
  });

  it("the matchup adjustment starts at Round 1 (none in Round 0)", () => {
    const player = playerRepository.getAll().find((p) => p.positions.includes("MID"))!;
    expect(currentMatchup(player, 0)).toBeNull();
    expect(currentMatchup(player, 1)).not.toBeNull();
  });
});
