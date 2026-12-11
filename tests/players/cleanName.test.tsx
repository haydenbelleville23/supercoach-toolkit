// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";

import { readFileSync } from "node:fs";

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  vi.stubEnv("DEBUG_AS_OF_ROUND", "10");
});

import CashCowsPage from "@/app/cash-cows/page";
import { CURRENT_COMPLETED_ROUND } from "@/data/season";
import { readRoundGames } from "@/lib/games/read";
import { createEmptyTeam } from "@/lib/planner/teamFile";
import { getPlayers } from "@/lib/players";
import { cleanPlayerName, withCleanName } from "@/lib/players/cleanName";
import { normaliseSearchText } from "@/lib/players/playerSearch";

import { setViewportWidth } from "../helpers/viewport";

const MASKED = { 135: "Alex Condon", 457: "Shane McAdam" } as const;

beforeEach(() => {
  window.localStorage.clear();
  setViewportWidth(1280);
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 503 })));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("cleanPlayerName", () => {
  it("removes masked tokens and extra spaces", () => {
    expect(cleanPlayerName("Alex *** Condon")).toBe("Alex Condon");
    expect(cleanPlayerName("Shane *** McAdam")).toBe("Shane McAdam");
    expect(cleanPlayerName("  Tom  ** Campbell ")).toBe("Tom Campbell");
    expect(cleanPlayerName("Luke Davies-Uniacke")).toBe("Luke Davies-Uniacke");
  });

  it("keeps the same object when nothing changes", () => {
    const player = { id: 1, name: "Max Gawn" };
    expect(withCleanName(player)).toBe(player);
    expect(withCleanName({ id: 2, name: "Ivan *** Soldo" })).toEqual({ id: 2, name: "Ivan Soldo" });
  });
});

describe("player names in the data", () => {
  it("affects 8 players in the stored file, and none after loading", () => {
    const stored = JSON.parse(readFileSync("data/2026/players-normalised.json", "utf8")) as { name: string }[];
    expect(stored.filter((p) => p.name.includes("*"))).toHaveLength(8);
    expect(getPlayers().filter((p) => p.name.includes("*") || /\s{2}/.test(p.name))).toEqual([]);
    for (const [id, name] of Object.entries(MASKED)) {
      expect(getPlayers().find((p) => p.id === Number(id))?.name).toBe(name);
    }
  });

  it("cleans names in the results archive too", () => {
    const names = (readRoundGames(2026, 1)?.games ?? []).flatMap((g) => [...g.players.home, ...g.players.away]);
    expect(names.length).toBeGreaterThan(100);
    expect(names.filter((p) => p.name.includes("*"))).toEqual([]);
  });

  it("searches the same for either spelling", () => {
    expect(normaliseSearchText("Alex *** Condon")).toBe(normaliseSearchText("Alex Condon"));
  });

  it("finds them on Cash Cows by either spelling", () => {
    render(<CashCowsPage />);
    for (const query of ["Alex *** Condon", "alex condon", "Shane *** McAdam", "mcadam"]) {
      fireEvent.change(screen.getByRole("searchbox"), { target: { value: query } });
      const rows = within(screen.getByRole("table")).getAllByRole("row").slice(1);
      expect(rows.some((r) => /Alex Condon|Shane McAdam/.test(r.textContent ?? ""))).toBe(true);
      expect(rows.some((r) => r.textContent?.includes("*"))).toBe(false);
    }
  });

  it("leaves a saved team keyed by id unaffected", () => {
    window.localStorage.setItem(
      "footynomics.my-team.v1",
      JSON.stringify({
        ...createEmptyTeam(2026, CURRENT_COMPLETED_ROUND),
        players: [135, 457].map((id) => ({ id, pin: null })),
      }),
    );
    render(<CashCowsPage />);
    fireEvent.click(
      within(screen.getByRole("group", { name: "Players to show" })).getByRole("button", { name: /^My team \(2\)$/ }),
    );
    const rows = within(screen.getByRole("table")).getAllByRole("row").slice(1);
    expect(rows.map((r) => (r.textContent?.includes("Alex Condon") ? "AC" : r.textContent?.includes("Shane McAdam") ? "SM" : "?")).sort()).toEqual([
      "AC",
      "SM",
    ]);
  });
});
