// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * My Team's cash, trades and boosts are required: no defaults, a real 0
 * is set, and the Trade Planner never plans on assumed values.
 */
vi.hoisted(() => {
  vi.stubEnv("DEBUG_AS_OF_ROUND", "10");
});

vi.mock("next/navigation", () => ({
  usePathname: () => "/",
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), prefetch: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

// Counts planner runs (the real function still runs).
vi.mock("@/lib/planner/evaluatePlan", async (original) => {
  const actual = await original<typeof import("@/lib/planner/evaluatePlan")>();
  return { ...actual, evaluatePlan: vi.fn(actual.evaluatePlan) };
});

import MyTeamTool from "@/components/planner/MyTeamTool";
import TradePlannerTool from "@/components/planner/TradePlannerTool";
import { evaluatePlan } from "@/lib/planner/evaluatePlan";
import {
  missingStartingValues,
  parseBoosts,
  parseCash,
  parseWhole,
  startingValues,
  STARTING_VALUES_REASON,
} from "@/lib/planner/startingValues";
import { createEmptyTeam, createPlan, parseTeamFile } from "@/lib/planner/teamFile";
import type { MyTeam } from "@/lib/planner/types";
import { myTeamKey, saveMyTeam } from "@/lib/planner/useMyTeam";
import { getPlayers } from "@/lib/players";
import { TRADE_RULES } from "@/lib/rules/squadRules";

const KEY = myTeamKey(2026);
const squad = () => getPlayers().slice(0, 30).map((p) => ({ id: p.id, pin: null }));

beforeEach(() => {
  window.localStorage.clear();
  vi.mocked(evaluatePlan).mockClear();
});
afterEach(cleanup);

describe("parsing and validation", () => {
  it("0 is valid in each field", () => {
    expect(parseCash("0")).toEqual({ value: 0, error: null });
    expect(parseWhole("0")).toEqual({ value: 0, error: null });
    expect(parseBoosts("0")).toEqual({ value: 0, error: null });
    expect(startingValues({ cashInBank: 0, tradesRemaining: 0, boostsRemaining: 0 })).toEqual({
      cashInBank: 0,
      tradesRemaining: 0,
      boostsRemaining: 0,
    });
  });

  it("empty is not set (no error, no value)", () => {
    for (const parse of [parseCash, parseWhole, parseBoosts]) {
      expect(parse("")).toEqual({ value: null, error: null });
      expect(parse("  ")).toEqual({ value: null, error: null });
    }
  });

  it("cash accepts 450,000, 450000 and $450,000", () => {
    for (const text of ["450,000", "450000", "$450,000", " $450000 "]) expect(parseCash(text).value).toBe(450_000);
  });

  it("boosts of 6 or -1 are rejected; the limit is the boost rule's", () => {
    expect(TRADE_RULES.boostsPerSeason).toBe(5);
    expect(parseBoosts("5")).toEqual({ value: 5, error: null });
    expect(parseBoosts("6")).toEqual({ value: null, error: "At most 5." });
    expect(parseBoosts("-1")).toEqual({ value: null, error: "Must be 0 or more." });
  });

  it("text and negatives are rejected with a short message", () => {
    expect(parseCash("lots")).toEqual({ value: null, error: "Enter a number." });
    expect(parseCash("-5000")).toEqual({ value: null, error: "Must be 0 or more." });
    expect(parseWhole("abc")).toEqual({ value: null, error: "Enter a number." });
    expect(parseWhole("-2")).toEqual({ value: null, error: "Must be 0 or more." });
    expect(parseWhole("2.5")).toEqual({ value: null, error: "Must be a whole number." });
  });

  it("a stored invalid value doesn't count as set", () => {
    expect(missingStartingValues({ cashInBank: 1, tradesRemaining: 2, boostsRemaining: 6 })).toEqual(["boostsRemaining"]);
    expect(missingStartingValues({ cashInBank: -1, tradesRemaining: 2.5, boostsRemaining: 1 })).toEqual([
      "cashInBank",
      "tradesRemaining",
    ]);
  });
});

describe("saved teams", () => {
  const saved = (extra: Partial<Record<keyof MyTeam, unknown>>, drop: string[] = []) => {
    const team: Record<string, unknown> = {
      version: 1,
      season: 2026,
      asOfRound: 10,
      players: squad(),
      cashInBank: 120_000,
      tradesRemaining: 18,
      boostsRemaining: 3,
      plans: [],
      activePlanId: null,
      updatedAt: "2026-06-01T00:00:00Z",
      ...extra,
    };
    for (const key of drop) delete team[key];
    return team;
  };

  it("a new team has no defaults: all three not set", () => {
    const team = createEmptyTeam(2026, 10);
    expect([team.cashInBank, team.tradesRemaining, team.boostsRemaining]).toEqual([null, null, null]);
    expect(startingValues(team)).toBeNull();
  });

  it("a saved team with all three values loads as set (zeros included)", () => {
    expect(startingValues(parseTeamFile(saved({})) as MyTeam)).toEqual({
      cashInBank: 120_000,
      tradesRemaining: 18,
      boostsRemaining: 3,
    });
    const zeros = parseTeamFile(saved({ cashInBank: 0, tradesRemaining: 0, boostsRemaining: 0 })) as MyTeam;
    expect(startingValues(zeros)).not.toBeNull();
  });

  it("a saved team missing one still loads, players and plans kept, with that value not set", () => {
    const team = parseTeamFile(saved({}, ["boostsRemaining"])) as MyTeam;
    expect(typeof team).toBe("object");
    expect(team.players).toHaveLength(30);
    expect(team.cashInBank).toBe(120_000);
    expect(team.boostsRemaining).toBeNull();
    expect(missingStartingValues(team)).toEqual(["boostsRemaining"]);
  });

  it("My Team prompts for a saved team missing one: red outline, asterisk, Plan trades blocked", () => {
    window.localStorage.setItem(KEY, JSON.stringify(saved({}, ["tradesRemaining"])));
    render(<MyTeamTool />);

    const trades = screen.getByLabelText(/Trades remaining/);
    expect(trades).toHaveValue("");
    expect(trades).toHaveAttribute("aria-invalid", "true");
    expect(trades.className).toContain("border-red-500");
    expect(trades.closest("div")!.querySelector("label")).toHaveTextContent("*");
    expect(screen.getByLabelText(/Cash in bank/)).toHaveValue("$120,000");
    expect(screen.getByLabelText(/Cash in bank/)).not.toHaveAttribute("aria-invalid");

    expect(screen.getByText(STARTING_VALUES_REASON)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Plan trades/ })).toBeDisabled();
    expect(screen.queryByRole("link", { name: /Plan trades/ })).toBeNull();
  });
});

describe("My Team", () => {
  const startNew = () => {
    saveMyTeam({ ...createEmptyTeam(2026, 10), players: squad() });
    render(<MyTeamTool />);
  };
  const type = (label: RegExp, text: string) =>
    act(() => {
      fireEvent.change(screen.getByLabelText(label), { target: { value: text } });
    });

  it("empty fields block continuing, with the reason beside it; picking players still works", () => {
    startNew();
    for (const label of [/Cash in bank/, /Trades remaining/, /Boosts remaining/]) {
      expect(screen.getByLabelText(label)).toHaveValue("");
      expect(screen.getByLabelText(label)).toHaveAttribute("placeholder");
      expect(screen.getByLabelText(label)).toHaveAttribute("inputmode", "numeric");
    }
    expect(screen.getByRole("button", { name: /Plan trades/ })).toBeDisabled();
    expect(screen.getByText(STARTING_VALUES_REASON)).toBeInTheDocument();
    // The rest of My Team is usable.
    expect(screen.getByRole("combobox", { name: /Add players/ })).toBeEnabled();
  });

  it("0 in each field is valid and unblocks continuing", () => {
    startNew();
    type(/Cash in bank/, "0");
    type(/Trades remaining/, "0");
    type(/Boosts remaining/, "0");
    expect(screen.getByRole("link", { name: /Plan trades/ })).toHaveAttribute("href", "/trade-planner");
    expect(screen.queryByText(STARTING_VALUES_REASON)).toBeNull();
    expect(JSON.parse(window.localStorage.getItem(KEY)!)).toMatchObject({ cashInBank: 0, tradesRemaining: 0, boostsRemaining: 0 });
  });

  it("boosts of 6 or -1 show a red message and keep continuing blocked", () => {
    startNew();
    type(/Cash in bank/, "450,000");
    type(/Trades remaining/, "30");
    type(/Boosts remaining/, "6");
    expect(screen.getByText("At most 5.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Plan trades/ })).toBeDisabled();
    type(/Boosts remaining/, "-1");
    expect(screen.getByText("Must be 0 or more.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Plan trades/ })).toBeDisabled();
    type(/Boosts remaining/, "2");
    expect(screen.getByRole("link", { name: /Plan trades/ })).toBeInTheDocument();
  });

  it("cash shows $ formatting once set", () => {
    startNew();
    const cash = screen.getByLabelText(/Cash in bank/);
    type(/Cash in bank/, "450000");
    fireEvent.blur(cash);
    expect(cash).toHaveValue("$450,000");
    expect(JSON.parse(window.localStorage.getItem(KEY)!).cashInBank).toBe(450_000);
  });
});

describe("Trade Planner", () => {
  it("shows the notice with a link to My Team when values are missing, and runs no plan", () => {
    const plan = createPlan("Plan 1");
    saveMyTeam({ ...createEmptyTeam(2026, 10), players: squad(), plans: [plan], activePlanId: plan.id, cashInBank: 100_000 });
    render(<TradePlannerTool />);

    const notice = screen.getByRole("status");
    expect(notice).toHaveTextContent("Set your cash, trades and boosts on My Team to plan trades.");
    expect(notice.className).toContain("amber");
    expect(screen.getByRole("link", { name: "My Team" })).toHaveAttribute("href", "/my-team");
    expect(screen.queryByRole("tab", { name: "Plan" })).toBeNull();
    expect(evaluatePlan).not.toHaveBeenCalled();
  });

  it("evaluatePlan itself plans nothing without the three values (no assumed zeros)", () => {
    const team = { ...createEmptyTeam(2026, 10), players: squad() };
    expect(evaluatePlan({ team, plan: null, playersById: new Map(), projector: {} as never, fixtures: [] })).toEqual([]);
  });

  it("plans normally once all three are set", () => {
    const plan = createPlan("Plan 1");
    saveMyTeam({
      ...createEmptyTeam(2026, 10),
      players: squad(),
      plans: [plan],
      activePlanId: plan.id,
      cashInBank: 0,
      tradesRemaining: 0,
      boostsRemaining: 0,
    });
    render(<TradePlannerTool />);
    expect(screen.getByRole("tab", { name: "Plan" })).toBeInTheDocument();
    expect(evaluatePlan).toHaveBeenCalled();
  });
});
