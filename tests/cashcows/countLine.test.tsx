// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Mid-season (as of Round 10): 241 players hidden, all yet to play.
vi.hoisted(() => {
  vi.stubEnv("DEBUG_AS_OF_ROUND", "10");
});

import CashCowsPage from "@/app/cash-cows/page";
import { CURRENT_COMPLETED_ROUND } from "@/data/season";
import { calculateCashCowRows } from "@/lib/cashcows";
import { countHidden, countLineText, hiddenGroupLines } from "@/lib/cashcows/countLine";
import { createEmptyTeam } from "@/lib/planner/teamFile";
import { getScaledRoundContexts } from "@/lib/projector/getScaledRoundContexts";
import { playerRepository } from "@/lib/repository/PlayerRepository";

import { setViewportWidth } from "../helpers/viewport";

const players = playerRepository.getAll();
const listedIds = new Set(
  calculateCashCowRows(players, "projected", {}, getScaledRoundContexts(), { matchup: true }).map((r) => r.player.id),
);
const hidden = players.filter((p) => !listedIds.has(p.id));

beforeEach(() => {
  window.localStorage.clear();
  setViewportWidth(1280);
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 503 })));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const countText = () => screen.getByTestId("cash-cow-count").textContent!;
const numbers = () => {
  const match = /^Showing (\d+)(?: of (\d+))? players?/.exec(countText())!;
  return { shown: Number(match[1]), total: Number(match[2] ?? match[1]) };
};
const popoverText = () => {
  fireEvent.click(screen.getByRole("button", { name: "About who is listed" }));
  const text = screen.getByRole("tooltip").textContent!;
  fireEvent.keyDown(document, { key: "Escape" });
  return text;
};
const hiddenTotalIn = (text: string) =>
  [...text.matchAll(/(\d+) (?:haven't played this season|have no price|have no rounds left)/g)].reduce(
    (sum, m) => sum + Number(m[1]),
    0,
  );
const tableRows = () => within(screen.getByRole("table")).getAllByRole("row").slice(1);
const listButton = (name: RegExp) =>
  within(screen.getByRole("group", { name: "Players to show" })).getByRole("button", { name });

describe("count line helpers", () => {
  it("words the line", () => {
    expect(countLineText({ shown: 553, total: 794, hiddenShown: 0 })).toBe("Showing 553 of 794 players");
    expect(countLineText({ shown: 4, total: 4, hiddenShown: 1 })).toBe("Showing 4 players (1 hidden)");
    expect(countLineText({ shown: 1, total: 1, hiddenShown: 0 })).toBe("Showing 1 player");
  });

  it("groups hidden players, leaving out empty groups", () => {
    const counts = countHidden([
      { player: { previousGames: 3 }, hidden: "not-played" },
      { player: { previousGames: 0 }, hidden: "not-played" },
      { player: { previousGames: 0 }, hidden: "not-played" },
      { player: { previousGames: 9 }, hidden: "no-rounds-left" },
      { player: { previousGames: 9 } },
    ]);
    expect(hiddenGroupLines(counts)).toEqual([
      "3 haven't played this season (1 played last season, 2 never played)",
      "1 have no rounds left",
    ]);
  });
});

describe("Cash Cows count line", () => {
  it("adds up with no filters: listed plus hidden is every player", () => {
    render(<CashCowsPage />);
    expect(countText()).toBe(`Showing ${listedIds.size} of ${players.length} players`);
    const text = popoverText();
    expect(hiddenTotalIn(text)).toBe(hidden.length);
    const lastSeason = hidden.filter((p) => p.previousGames > 0).length;
    expect(text).toContain(
      `${hidden.length} haven't played this season (${lastSeason} played last season, ${hidden.length - lastSeason} never played)`,
    );
  });

  it("follows position, club, price and status filters", () => {
    render(<CashCowsPage />);
    fireEvent.change(screen.getByRole("combobox", { name: "Position" }), { target: { value: "MID" } });
    fireEvent.change(screen.getByRole("combobox", { name: "Club" }), { target: { value: "ESS" } });

    const match = (p: (typeof players)[number]) => p.positions.includes("MID") && p.team === "ESS";
    const expectedShown = players.filter((p) => listedIds.has(p.id) && match(p)).length;
    const expectedHidden = hidden.filter(match).length;
    expect(expectedHidden).toBeGreaterThan(0);

    const { shown, total } = numbers();
    expect(shown).toBe(expectedShown);
    expect(total).toBe(expectedShown + expectedHidden);
    expect(hiddenTotalIn(popoverText())).toBe(expectedHidden);

    fireEvent.click(screen.getByRole("button", { name: /^Price filter/ }));
    fireEvent.click(screen.getByRole("button", { name: "Rookies under $300k" }));
    const after = numbers();
    expect(after.total - after.shown).toBe(hiddenTotalIn(popoverText()));

    fireEvent.click(screen.getByRole("button", { name: "Clear all" }));
    expect(countText()).toBe(`Showing ${listedIds.size} of ${players.length} players`);
  });

  it("shows a searched-for hidden player at the end, labelled, whatever the sort", () => {
    const target = hidden.find((p) => p.name.startsWith("Jack ")) ?? hidden[0];
    const first = target.name.split(" ")[0];
    render(<CashCowsPage />);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: first } });

    const listedMatches = players.filter((p) => listedIds.has(p.id) && p.name.toLowerCase().includes(first.toLowerCase()));
    const hiddenMatches = hidden.filter((p) => p.name.toLowerCase().includes(first.toLowerCase()));
    expect(hiddenMatches.length).toBeGreaterThan(0);
    expect(countText()).toBe(
      `Showing ${listedMatches.length + hiddenMatches.length} players (${hiddenMatches.length} hidden)`,
    );

    const check = () => {
      const rows = tableRows();
      const labelled = rows.map((row) => row.querySelector("[data-hidden-reason]") !== null);
      // Hidden rows are the last ones.
      expect(labelled.slice(listedMatches.length).every(Boolean)).toBe(true);
      expect(labelled.slice(0, listedMatches.length).some(Boolean)).toBe(false);
      const row = rows.find((r) => r.textContent?.includes(target.name))!;
      expect(within(row).getByText("Hidden: hasn't played this season")).toBeInTheDocument();
      expect(within(row).getAllByRole("cell").slice(2, 7).map((c) => c.textContent)).toEqual(["-", "-", "-", "-", "-"]);
    };
    check();
    fireEvent.click(within(screen.getByRole("table")).getByRole("button", { name: /^Price/ }));
    check();

    expect(popoverText()).toContain("match your search, listed at the end");
  });

  it("respects the club filter for hidden search hits", () => {
    const target = hidden[0];
    render(<CashCowsPage />);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: target.name } });
    expect(tableRows().some((r) => r.textContent?.includes(target.name))).toBe(true);

    const otherClub = players.find((p) => p.team !== target.team)!.team;
    fireEvent.change(screen.getByRole("combobox", { name: "Club" }), { target: { value: otherClub } });
    expect(screen.getByText("No players match these filters.")).toBeInTheDocument();
    expect(screen.getByText(/[^\w]?Showing 0 /)).toBeInTheDocument();
  });

  it("in My team, lists every player and says how many have no projection", () => {
    const ids = [...players.filter((p) => listedIds.has(p.id)).slice(0, 4), ...hidden.slice(0, 2)].map((p) => p.id);
    window.localStorage.setItem(
      "footynomics.my-team.v1",
      JSON.stringify({
        ...createEmptyTeam(2026, CURRENT_COMPLETED_ROUND),
        players: [...ids, -1].map((id) => ({ id, pin: null })),
        placeholders: [{ id: -1, position: "MID", team: null }],
      }),
    );
    render(<CashCowsPage />);
    fireEvent.click(listButton(/^My team \(7\)$/));

    expect(tableRows()).toHaveLength(7);
    expect(countText()).toBe("Showing 7 players");
    const text = popoverText();
    expect(text).toContain("1 is a Rookie (TBC) placeholder");
    expect(text).toContain("2 haven't played this season");
    expect(tableRows().filter((r) => r.textContent?.includes("No projection: hasn't played this season"))).toHaveLength(2);
  });
});
