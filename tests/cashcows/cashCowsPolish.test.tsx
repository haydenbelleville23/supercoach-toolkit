// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";

import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Mid-season (as of Round 10), like the other Cash Cows page tests.
vi.hoisted(() => {
  vi.stubEnv("DEBUG_AS_OF_ROUND", "10");
});

import CashCowsPage from "@/app/cash-cows/page";
import { calculateCashCowRows } from "@/lib/cashcows";
import { playerRepository } from "@/lib/repository/PlayerRepository";
import { createEmptyTeam } from "@/lib/planner/teamFile";
import { CURRENT_COMPLETED_ROUND } from "@/data/season";

import { setViewportWidth } from "../helpers/viewport";

const TEAM_KEY = "footynomics.my-team.v1";
const players = playerRepository.getAll();

beforeEach(() => {
  window.localStorage.clear();
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 503 })));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const listButton = (name: RegExp) =>
  within(screen.getByRole("group", { name: "Players to show" })).getByRole("button", { name });

function saveTeam(ids: number[], placeholders: { id: number; position: "MID"; team: null }[] = []) {
  window.localStorage.setItem(
    TEAM_KEY,
    JSON.stringify({
      ...createEmptyTeam(2026, CURRENT_COMPLETED_ROUND),
      players: ids.map((id) => ({ id, pin: null })),
      placeholders,
    }),
  );
}

describe("Cash Cows: My team count", () => {
  it("lists every one of the user's players, so the count and the list agree", () => {
    const projected = new Set(calculateCashCowRows(players, "projected").map((row) => row.player.id));
    const withProjection = players.filter((p) => projected.has(p.id)).slice(0, 3).map((p) => p.id);
    // Not played this season: hidden from All players by the "has played" rule.
    const unprojected = players.filter((p) => !projected.has(p.id)).slice(0, 2).map((p) => p.id);
    expect(unprojected).toHaveLength(2);
    saveTeam([...withProjection, ...unprojected, -1], [{ id: -1, position: "MID", team: null }]);

    render(<CashCowsPage />);
    fireEvent.click(listButton(/^My team \(6\)$/));

    const rows = within(screen.getByRole("table")).getAllByRole("row").slice(1);
    expect(rows).toHaveLength(6);
    expect(screen.getByRole("status")).toHaveTextContent("Showing 6 players");
    expect(screen.getByText("6 of 6 rows loaded")).toBeInTheDocument();

    // Dashes where there's no projection, and a note on why.
    const placeholderRow = rows.find((row) => row.textContent?.includes("Rookie (TBC) MID #1"))!;
    expect(placeholderRow).toBeDefined();
    expect(within(placeholderRow).getByText("TBC")).toBeInTheDocument();
    expect(screen.getByTestId("unprojected-note")).toHaveTextContent(
      "1 Rookie (TBC) placeholder has no scores, so no projection. 2 players haven't played this season, so no projection.",
    );
    expect(rows.filter((row) => row.querySelector("[data-hidden-reason='not-played']"))).toHaveLength(2);

    // All players still follows the "has played" rule.
    fireEvent.click(listButton(/^All players$/));
    expect(within(screen.getByRole("table")).queryByText("Rookie (TBC) MID #1")).toBeNull();
  });

  it("does the same for the watchlist", () => {
    const projected = new Set(calculateCashCowRows(players, "projected").map((row) => row.player.id));
    const ids = [players.find((p) => projected.has(p.id))!.id, players.find((p) => !projected.has(p.id))!.id];
    window.localStorage.setItem(
      "footynomics.watchlist.2026",
      JSON.stringify({ version: 1, season: 2026, players: ids.map((id) => ({ id, addedAt: "2026-05-01T00:00:00.000Z" })) }),
    );
    render(<CashCowsPage />);
    fireEvent.click(listButton(/^Watchlist \(2\)$/));
    expect(within(screen.getByRole("table")).getAllByRole("row").slice(1)).toHaveLength(2);
  });
});

describe("Cash Cows: your players", () => {
  it("marks them with the green bar only (no tint), and the legend is a small bar", () => {
    const top = [...calculateCashCowRows(players, "projected")].sort((a, b) => b.player.price - a.player.price)[0];
    saveTeam([top.player.id]);
    render(<CashCowsPage />);
    fireEvent.change(screen.getByRole("combobox", { name: /sort/i }), { target: { value: "price-high" } });

    const row = document.querySelector("tr[data-highlighted]")!;
    const firstCell = row.querySelector("td")!;
    expect(firstCell.className).toContain("before:bg-brand-green");
    expect(row.innerHTML).not.toContain("dt-highlight");

    const legend = screen.getByText("Your players");
    const sample = legend.querySelector("[aria-hidden='true']")!;
    expect(sample.className).toContain("bg-brand-green");
    expect(sample.className).toContain("w-[3px]");
  });
});

describe("Cash Cows: +1R / +3R / +5R with a bye", () => {
  it("shows a dot with 'Includes a bye: covers N of M rounds' on a shortened window", () => {
    const byeRow = calculateCashCowRows(players, "projected", {}, undefined, { matchup: true }).find(
      (row) => row.riseWindows.rise3.value !== null && row.riseWindows.rise3.games < 3,
    )!;
    expect(byeRow).toBeDefined();

    render(<CashCowsPage />);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: byeRow.player.name } });

    const table = screen.getByRole("table");
    const marked = table.querySelector(`[data-bye-window="${byeRow.riseWindows.rise3.games}/3"]`)!;
    expect(marked).not.toBeNull();
    const label = `Includes a bye: covers ${byeRow.riseWindows.rise3.games} of 3 rounds`;
    expect(marked).toHaveAttribute("title", label);
    expect(marked).toHaveTextContent(label); // the accessible label (sr-only text)
  });
});

describe("Cash Cows toolbar", () => {
  it.each([375, 1280])("at %ipx: one Filters button holds position, price, club and status", (width) => {
    setViewportWidth(width);
    render(<CashCowsPage />);

    const filters = screen.getByRole("button", { name: /^Filters/ });
    const panel = document.getElementById("cash-cow-filters")!;
    expect(filters).toHaveAttribute("aria-expanded", "false");
    expect(panel.className.split(" ")).toContain("hidden");
    // Nothing turns the closed panel back on from a breakpoint up.
    expect(panel.className).not.toMatch(/(^|\s)sm:(flex|grid|block)(\s|$)/);

    act(() => filters.click());
    expect(filters).toHaveAttribute("aria-expanded", "true");
    for (const name of ["Position", "Club"]) {
      expect(within(panel).getAllByRole("combobox", { name })).toHaveLength(1);
    }
    expect(within(panel).getByRole("group", { name: /^Status for Round/ })).toBeInTheDocument();

    // Each control once.
    expect(screen.getAllByRole("switch", { name: "Matchup adjustment" })).toHaveLength(1);
    expect(screen.getAllByRole("combobox", { name: "Sort" })).toHaveLength(1);
    expect(screen.getAllByRole("combobox", { name: "Projection" })).toHaveLength(1);
    expect(screen.getAllByRole("combobox", { name: "Rounds shown" })).toHaveLength(1);
    expect(screen.getAllByRole("button", { name: /^Filters/ })).toHaveLength(1);
  });

  it("has no matchup text in the round cells, and a Show more button under the rows", () => {
    setViewportWidth(1280);
    render(<CashCowsPage />);
    const table = screen.getByRole("table");
    expect(table.textContent).not.toMatch(/(@|v )[A-Z]{3} [+-]\d+\.\d/);
    expect(table.querySelector("[title*='Matchup']")).toBeNull();

    const before = within(table).getAllByRole("row").length;
    expect(screen.getByText(/^50 of \d+ rows loaded$/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Show more" }));
    expect(within(table).getAllByRole("row").length).toBe(before + 50);
  });
});
