// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";

import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  vi.stubEnv("DEBUG_AS_OF_ROUND", "10");
});

import MyTeamTool from "@/components/planner/MyTeamTool";
import TeamFileControls from "@/components/planner/TeamFileControls";
import { buildFieldLayout } from "@/lib/planner/fieldLayout";
import { addPlaceholder, placeholderToPlayer, withPlaceholders } from "@/lib/planner/placeholders";
import { compareSquadPlayers, sortSquadEntries, sortSquadPlayers } from "@/lib/planner/squadOrder";
import { createPlan } from "@/lib/planner/teamFile";
import { parseTeamExport, teamExportFile } from "@/lib/planner/useMyTeam";
import { ROOKIE_PLACEHOLDER } from "@/lib/rules/squadRules";
import type { Player } from "@/types/player";

import { plannerSetup } from "./plannerHelpers";

const TEAM_KEY = "footynomics.my-team.v1";
const { buildSquad, makeTeam, run, realById } = plannerSetup();

beforeEach(() => window.localStorage.clear());
afterEach(() => cleanup());

const player = (id: number, name: string, price: number): Player =>
  ({ ...placeholderToPlayer({ id: -99, position: "MID", team: null }), id, name, price }) as Player;

describe("squad order", () => {
  it("is current price, highest first, ties by name (then id), stable", () => {
    const a = player(1, "Zac Able", 500_000);
    const b = player(2, "Adam Baker", 300_000);
    const c = player(3, "Ben Cole", 300_000);
    const d = player(4, "Ben Cole", 300_000);
    expect(sortSquadPlayers([b, d, c, a]).map((p) => p.id)).toEqual([1, 2, 3, 4]);
    expect(sortSquadPlayers([c, d, b, a]).map((p) => p.id)).toEqual([1, 2, 3, 4]);
  });

  it("follows a price change without saving anything", () => {
    const a = player(1, "A", 400_000);
    const b = player(2, "B", 300_000);
    expect(sortSquadPlayers([a, b]).map((p) => p.id)).toEqual([1, 2]);
    expect(sortSquadPlayers([a, { ...b, price: 450_000 }]).map((p) => p.id)).toEqual([2, 1]);
  });

  it("sorts placeholders by $99,100, or a typed price", () => {
    const rookie = placeholderToPlayer({ id: -1, position: "MID", team: null });
    expect(rookie.price).toBe(ROOKIE_PLACEHOLDER.price);
    const cheap = player(5, "Cheap", 95_000);
    const dear = player(6, "Dear", 120_000);
    expect(sortSquadPlayers([cheap, rookie, dear]).map((p) => p.id)).toEqual([6, -1, 5]);
    const typed = (p: Player) => (p.id === -1 ? 150_000 : p.price);
    expect(sortSquadPlayers([cheap, rookie, dear], typed).map((p) => p.id)).toEqual([-1, 6, 5]);
    expect(compareSquadPlayers(rookie, dear, typed)).toBeLessThan(0);
  });

  it("keeps pins, and unknown ids at the end, when sorting saved entries", () => {
    const squad = buildSquad().slice(0, 4);
    const cheapestFirst = [...squad].sort((a, b) => a.price - b.price);
    const entries = [
      { id: 999_999, pin: null },
      ...cheapestFirst.map((p, i) => ({ id: p.id, pin: i === 0 ? { area: "bench" as const, position: "MID" as const } : null })),
    ];
    const sorted = sortSquadEntries(entries, realById);
    expect(sorted.map((e) => e.id)).toEqual([...squad].sort((a, b) => b.price - a.price || a.name.localeCompare(b.name)).map((p) => p.id).concat(999_999));
    expect(sorted.find((e) => e.id === cheapestFirst[0].id)!.pin).toEqual({ area: "bench", position: "MID" });
  });
});

describe("My Team: groups listed by price", () => {
  it("lists each group by current price, highest first, whatever the saved order", () => {
    const squad = buildSquad();
    // Saved cheapest first.
    const team = makeTeam([...squad].sort((a, b) => a.price - b.price));
    window.localStorage.setItem(TEAM_KEY, JSON.stringify(team));
    render(<MyTeamTool />);

    for (const heading of [/^DEF \d+\/\d+$/, /^MID \d+\/\d+$/, /^FWD \d+\/\d+$/]) {
      for (const area of screen.getAllByRole("heading", { name: heading })) {
        const names = within(area.parentElement!).queryAllByRole("listitem").map((li) => li.querySelector("p")!.textContent!);
        const prices = names.map((name) => squad.find((p) => p.name === name)!.price);
        expect(prices).toEqual([...prices].sort((a, b) => b - a));
      }
    }
  });

  it("keeps pinned slots when the order changes", () => {
    const squad = buildSquad();
    const cheapestMid = squad.filter((p) => p.positions[0] === "MID").sort((a, b) => a.price - b.price)[0];
    const team = makeTeam(squad);
    team.players = team.players.map((e) =>
      e.id === cheapestMid.id ? { ...e, pin: { area: "field" as const, position: "MID" as const } } : e,
    );
    window.localStorage.setItem(TEAM_KEY, JSON.stringify(team));
    render(<MyTeamTool />);
    const select = screen.getByRole("combobox", { name: `Placement for ${cheapestMid.name}` }) as HTMLSelectElement;
    expect(select.value).toBe("field:MID");
  });
});

describe("Import and export", () => {
  async function importFile(json: unknown) {
    render(<TeamFileControls team={null} />);
    const input = document.querySelector("input[type=file]") as HTMLInputElement;
    const file = new File([JSON.stringify(json)], "team.json", { type: "application/json" });
    fireEvent.change(input, { target: { files: [file] } });
    await waitFor(() => expect(screen.getByText(/^Imported a team of/)).toBeInTheDocument());
    return JSON.parse(window.localStorage.getItem(TEAM_KEY)!);
  }

  it("reorders an imported file that's in the wrong order (pins kept)", async () => {
    const squad = buildSquad();
    const wrong = makeTeam([...squad].sort((a, b) => a.price - b.price));
    wrong.players[0] = { ...wrong.players[0], pin: { area: "bench", position: "DEF" } };
    const saved = await importFile(wrong);
    const prices = saved.players.map((e: { id: number }) => realById.get(e.id)!.price);
    expect(prices).toEqual([...prices].sort((a: number, b: number) => b - a));
    expect(saved.players.find((e: { id: number }) => e.id === wrong.players[0].id).pin).toEqual({ area: "bench", position: "DEF" });
  });

  it("still imports an old export (no watchlist), in squad order", async () => {
    const squad = buildSquad();
    const old = makeTeam([...squad].reverse());
    expect(typeof parseTeamExport(old)).toBe("object");
    const saved = await importFile(old);
    expect(saved.players).toHaveLength(squad.length);
    expect(screen.getByText(`Imported a team of ${squad.length} players.`)).toBeInTheDocument();
  });

  it("writes the export file in squad order", () => {
    const squad = buildSquad();
    const team = makeTeam([...squad].sort((a, b) => a.price - b.price));
    const file = teamExportFile(team, []);
    const prices = file.players.map((e) => realById.get(e.id)!.price);
    expect(prices).toEqual([...prices].sort((a, b) => b - a));
  });
});

describe("Trade Planner field", () => {
  it("lists each line of the field by price, highest first, empty spots last", () => {
    const squad = buildSquad();
    const base = makeTeam(squad);
    const { team } = addPlaceholder(base, "MID");
    const { rounds, playersById } = run(team, createPlan("Order"), 11);
    const layout = buildFieldLayout(rounds[0], withPlaceholders(playersById, team));
    for (const line of layout.lines) {
      const prices = line.spots.filter((s) => s.player).map((s) => s.player!.price);
      expect(prices).toEqual([...prices].sort((a, b) => b - a));
      const firstEmpty = line.spots.findIndex((s) => !s.player);
      if (firstEmpty >= 0) expect(line.spots.slice(firstEmpty).every((s) => !s.player)).toBe(true);
    }
  });
});
