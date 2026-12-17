// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";

import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * The invented sample team for roll-forward testing
 * (data/samples/roll-forward-test-team.json, docs/roll-forward-testing.md)
 * still imports and still covers its scenarios, so it can't rot.
 */
vi.mock("next/navigation", () => ({
  usePathname: () => "/",
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), prefetch: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

import RollForwardBanner from "@/components/planner/RollForwardBanner";
import { pendingRounds, plansForRound } from "@/lib/planner/rollForward";
import { startingValues } from "@/lib/planner/startingValues";
import { parseTeamFile } from "@/lib/planner/teamFile";
import type { MyTeam } from "@/lib/planner/types";
import { getFixtures } from "@/lib/fixtures";
import { getPlayers } from "@/lib/players";
import { getRoundTradeLimit, SQUAD_RULES } from "@/lib/rules/squadRules";

const ROOT = path.resolve(__dirname, "../..");
const FILE = "data/samples/roll-forward-test-team.json";
const raw = JSON.parse(readFileSync(path.join(ROOT, FILE), "utf8"));
const team = parseTeamFile(raw) as MyTeam;
const ids = new Set(getPlayers().map((p) => p.id));

afterEach(cleanup);

describe("the roll-forward sample team", () => {
  it("is labelled as invented and imports as a 2026 team as of Round 10", () => {
    expect(raw._sample).toMatch(/^INVENTED SAMPLE TEAM/);
    expect(typeof team).not.toBe("string");
    expect(team).toMatchObject({ season: 2026, asOfRound: 10 });
    expect(team.players).toHaveLength(SQUAD_RULES.squadSize);
    expect(startingValues(team)).not.toBeNull();
    for (const { id } of team.players) expect(ids.has(id)).toBe(true);
  });

  it("no banner at Round 10; the Round 11 banner (with a plan choice) at Round 11", () => {
    expect(pendingRounds(team, 10)).toEqual([]);
    expect(pendingRounds(team, 11)).toEqual([11]);

    const { unmount } = render(<RollForwardBanner team={team} page="my-team" completedRound={10} />);
    expect(screen.queryByRole("heading", { name: /did you make these trades/ })).toBeNull();
    unmount();

    render(<RollForwardBanner team={team} page="my-team" completedRound={11} />);
    const heading = screen.getByRole("heading", { name: "Round 11 plan: did you make these trades?" });
    const region = heading.closest("section")!;
    expect(within(region).getByRole("button", { name: "Apply Sample Plan A" })).toBeInTheDocument();
    expect(within(region).getByRole("button", { name: "Apply Sample Plan B" })).toBeInTheDocument();
  });

  it("covers the scenarios a to h", () => {
    const [a, b] = team.plans;
    const squad = new Set(team.players.map((p) => p.id));
    const fixtures = getFixtures();

    // a, b: a trade in Round 11 in each plan (so the plan choice appears).
    expect(plansForRound(team, 11).map((p) => p.name)).toEqual(["Sample Plan A", "Sample Plan B"]);
    // c: Round 12 with a boost.
    expect(a.rounds[12].boost).toBe(true);
    // d: a Rookie (TBC) brought in in Round 11.
    expect(a.rounds[11].trades.some((t) => t.inId === -1)).toBe(true);
    expect(team.placeholders).toEqual([{ id: -1, position: "MID", team: null }]);
    // e: three trades in a real 2026 bye round.
    expect(a.rounds[13].trades).toHaveLength(3);
    expect(getRoundTradeLimit(13, false, fixtures)).toBe(3);
    // f: a half-filled row (only an out).
    expect(b.rounds[11].trades.some((t) => t.outId !== null && t.inId === null)).toBe(true);
    // g: a player out who isn't in the squad.
    expect(b.rounds[11].trades.some((t) => t.outId !== null && !squad.has(t.outId))).toBe(true);
    // h: a typed price.
    expect(b.rounds[11].trades.some((t) => t.outPriceOverride !== undefined)).toBe(true);

    // A later Plan B trade goes stale once Plan A's Round 11 is applied.
    const leaves = a.rounds[11].trades.map((t) => t.outId);
    expect(b.rounds[12].trades.some((t) => leaves.includes(t.outId))).toBe(true);

    // Every real player in a trade exists in the 2026 data.
    for (const plan of team.plans) {
      for (const round of Object.values(plan.rounds)) {
        for (const t of round.trades) {
          for (const id of [t.outId, t.inId]) if (id !== null && id > 0) expect(ids.has(id)).toBe(true);
        }
      }
    }
  });

  it("is never imported by the site (Import only)", () => {
    const sources = (dir: string): string[] =>
      readdirSync(path.join(ROOT, dir)).flatMap((name) => {
        const rel = path.join(dir, name);
        return statSync(path.join(ROOT, rel)).isDirectory() ? sources(rel) : /\.(ts|tsx|mjs)$/.test(name) ? [rel] : [];
      });
    for (const file of ["app", "components", "lib", "data"].flatMap(sources)) {
      expect(readFileSync(path.join(ROOT, file), "utf8"), file).not.toMatch(/data\/samples|roll-forward-test-team/);
    }
  });
});
