// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";

import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The roll-forward banner on My Team and the Trade Planner: "Round N plan:
 * did you make these trades?", with apply, different trades and discard.
 * The site is at Round 10 (DEBUG_AS_OF_ROUND), on the 2026 data.
 */
vi.hoisted(() => {
  vi.stubEnv("DEBUG_AS_OF_ROUND", "10");
});

vi.mock("next/navigation", () => ({
  usePathname: () => "/",
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), prefetch: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

import MyTeamTool from "@/components/planner/MyTeamTool";
import TradePlannerTool from "@/components/planner/TradePlannerTool";
import { realPriceBefore } from "@/lib/planner/rollForward";
import { createPlan } from "@/lib/planner/teamFile";
import type { MyTeam, PlanRound, TradePlan } from "@/lib/planner/types";
import { myTeamKey } from "@/lib/planner/useMyTeam";
import { getPlayers } from "@/lib/players";

const KEY = myTeamKey(2026);
const all = getPlayers().filter((p) => p.history.some((r) => r.round === 9 && typeof r.price === "number"));
const squadIds = all.slice(0, 30).map((p) => p.id);
const [OUT_A, OUT_B] = squadIds;
const [IN_A, IN_B] = all.slice(40, 42).map((p) => p.id);
const byId = new Map(all.map((p) => [p.id, p]));

const planWith = (name: string, rounds: Record<number, PlanRound>): TradePlan => ({ ...createPlan(name), rounds });

function store(team: Partial<MyTeam> & { plans: TradePlan[] }) {
  const saved: MyTeam = {
    version: 1,
    season: 2026,
    asOfRound: 9,
    players: squadIds.map((id) => ({ id, pin: null })),
    placeholders: [],
    cashInBank: 200_000,
    tradesRemaining: 20,
    boostsRemaining: 3,
    activePlanId: team.plans[0]?.id ?? null,
    updatedAt: "2026-06-01T00:00:00.000Z",
    ...team,
  };
  window.localStorage.setItem(KEY, JSON.stringify(saved));
}

const saved = (): MyTeam => JSON.parse(window.localStorage.getItem(KEY)!);
const banner = () => screen.queryByRole("region", { name: /plan: did you make these trades\?/ });
const dialog = () => screen.getByRole("dialog");

/** Every class in the banner, to check it's amber and never blue. */
const classesIn = (el: HTMLElement) =>
  [el, ...el.querySelectorAll("*")].flatMap((node) => [...node.classList]).join(" ");

beforeEach(() => window.localStorage.clear());
afterEach(cleanup);

describe("the banner", () => {
  it("shows on My Team, plain amber with no blue, listing the round's trades", () => {
    store({ plans: [planWith("Plan A", { 10: { boost: false, trades: [{ outId: OUT_A, inId: IN_A }] } })] });
    render(<MyTeamTool />);

    const region = banner()!;
    expect(region).toHaveTextContent("Round 10 plan: did you make these trades?");
    expect(region).toHaveTextContent(`${byId.get(OUT_A)!.name} out, ${byId.get(IN_A)!.name} in`);
    expect(classesIn(region)).toMatch(/amber/);
    expect(classesIn(region)).not.toMatch(/\b\S*(blue|sky|indigo|cyan)-\d/);
    for (const name of ["Apply them", "I made different trades", "Discard"]) {
      expect(within(region).getByRole("button", { name })).toBeInTheDocument();
    }
  });

  it("shows on the Trade Planner too, with a link to edit My Team", () => {
    store({ plans: [planWith("Plan A", { 10: { boost: false, trades: [{ outId: OUT_A, inId: IN_A }] } })] });
    render(<TradePlannerTool />);

    const region = banner()!;
    expect(region).toHaveTextContent("Round 10 plan: did you make these trades?");
    expect(classesIn(region)).not.toMatch(/\b\S*(blue|sky|indigo|cyan)-\d/);
    expect(within(region).getByRole("link", { name: "I made different trades (edit My Team)" })).toHaveAttribute("href", "/my-team");
  });

  it("no banner when the team is already at the plan's round", () => {
    store({ asOfRound: 10, plans: [planWith("Plan A", { 10: { boost: false, trades: [{ outId: OUT_A, inId: IN_A }] } })] });
    render(<MyTeamTool />);
    expect(banner()).toBeNull();
  });

  it("a plan with only a boost says so", () => {
    store({ plans: [planWith("Plan A", { 10: { boost: true, trades: [] } })] });
    render(<MyTeamTool />);
    expect(banner()).toHaveTextContent("This plan only uses a boost in Round 10, with no trades.");
  });

  it("asks which plan only when two or more plans have trades in the round", () => {
    store({
      plans: [
        planWith("Plan A", { 10: { boost: false, trades: [{ outId: OUT_A, inId: IN_A }] } }),
        planWith("Plan B", { 10: { boost: false, trades: [{ outId: OUT_B, inId: IN_B }] } }),
        planWith("Plan C", { 11: { boost: false, trades: [{ outId: OUT_B, inId: IN_B }] } }),
      ],
    });
    render(<MyTeamTool />);

    const region = banner()!;
    expect(within(region).getByRole("button", { name: "Apply Plan A" })).toBeInTheDocument();
    expect(within(region).getByRole("button", { name: "Apply Plan B" })).toBeInTheDocument();
    expect(within(region).queryByRole("button", { name: "Apply Plan C" })).toBeNull();
    expect(within(region).queryByRole("button", { name: "Apply them" })).toBeNull();
  });
});

describe("apply", () => {
  it("the confirm step blocks saving until cash, trades and boosts are valid, then saves", () => {
    store({ plans: [planWith("Plan A", { 10: { boost: true, trades: [{ outId: OUT_A, inId: IN_A }] } })] });
    render(<MyTeamTool />);
    fireEvent.click(screen.getByRole("button", { name: "Apply them" }));

    const d = dialog();
    const cash = 200_000 + realPriceBefore(byId.get(OUT_A), 10)! - realPriceBefore(byId.get(IN_A), 10)!;
    const fields = within(d).getAllByRole("textbox");
    expect(fields.map((f) => (f as HTMLInputElement).value)).toEqual([
      `${cash < 0 ? "-" : ""}$${Math.abs(cash).toLocaleString("en-AU")}`,
      "19",
      "2",
    ]);

    const save = within(d).getByRole("button", { name: "Confirm and save" });
    expect(save).toBeEnabled();

    // Trades emptied, then a boost count over the limit: blocked.
    fireEvent.change(fields[1], { target: { value: "" } });
    expect(save).toBeDisabled();
    expect(d).toHaveTextContent("Set cash, trades and boosts to continue.");
    fireEvent.change(fields[1], { target: { value: "19" } });
    fireEvent.change(fields[2], { target: { value: "6" } });
    expect(save).toBeDisabled();
    expect(d).toHaveTextContent("At most 5.");
    fireEvent.change(fields[2], { target: { value: "2" } });
    expect(save).toBeEnabled();

    // Nothing saved until confirmed.
    expect(saved().asOfRound).toBe(9);
    fireEvent.click(save);

    const after = saved();
    expect(after).toMatchObject({ asOfRound: 10, cashInBank: cash, tradesRemaining: 19, boostsRemaining: 2 });
    expect(after.players[0]).toEqual({ id: IN_A, pin: null });
    expect(after.plans[0].rounds).toEqual({});
    expect(banner()).toBeNull();
  });

  it("negative cash is shown in red and can still be saved", () => {
    store({ cashInBank: 0, plans: [planWith("Plan A", { 10: { boost: false, trades: [{ outId: OUT_A, inId: IN_A }] } })] });
    render(<MyTeamTool />);
    fireEvent.click(screen.getByRole("button", { name: "Apply them" }));

    const d = dialog();
    fireEvent.change(within(d).getAllByRole("textbox")[0], { target: { value: "-12,000" } });
    expect(within(d).getByText(/Below zero/)).toHaveClass("text-red-400");
    fireEvent.click(within(d).getByRole("button", { name: "Confirm and save" }));
    expect(saved().cashInBank).toBe(-12_000);
  });

  it("unset starting numbers must be set in the confirm step", () => {
    store({ cashInBank: null, plans: [planWith("Plan A", { 10: { boost: false, trades: [{ outId: OUT_A, inId: IN_A }] } })] });
    render(<MyTeamTool />);
    fireEvent.click(screen.getByRole("button", { name: "Apply them" }));

    const d = dialog();
    const save = within(d).getByRole("button", { name: "Confirm and save" });
    expect(within(d).getAllByRole("textbox")[0]).toHaveValue("");
    expect(save).toBeDisabled();
    fireEvent.change(within(d).getAllByRole("textbox")[0], { target: { value: "450,000" } });
    expect(save).toBeEnabled();
  });

  it("a typed price shows both prices to pick from", () => {
    store({
      plans: [planWith("Plan A", { 10: { boost: false, trades: [{ outId: OUT_A, inId: IN_A, outPriceOverride: 1_234_500 }] } })],
    });
    render(<MyTeamTool />);
    fireEvent.click(screen.getByRole("button", { name: "Apply them" }));

    const d = dialog();
    const real = realPriceBefore(byId.get(OUT_A), 10)!;
    expect(within(d).getByRole("radio", { name: `Real price $${real.toLocaleString("en-AU")}` })).toBeChecked();
    fireEvent.click(within(d).getByRole("radio", { name: "Your price $1,234,500" }));
    const cash = 200_000 + 1_234_500 - realPriceBefore(byId.get(IN_A), 10)!;
    expect(within(d).getAllByRole("textbox")[0]).toHaveValue(`$${cash.toLocaleString("en-AU")}`);
  });

  it("a placeholder brought in asks who it was", () => {
    store({
      placeholders: [{ id: -1, position: "MID", team: null }],
      plans: [planWith("Plan A", { 10: { boost: false, trades: [{ outId: OUT_A, inId: -1 }] } })],
    });
    render(<MyTeamTool />);
    fireEvent.click(screen.getByRole("button", { name: "Apply them" }));

    const d = dialog();
    expect(within(d).getByRole("combobox", { name: /Who did you bring in for Rookie \(TBC\) MID #1\?/ })).toBeInTheDocument();
    expect(d).toHaveTextContent("Keeping the placeholder at $99,100");
  });

  it("after confirming, the banner moves to the next pending round, then disappears", () => {
    store({
      asOfRound: 8,
      plans: [
        planWith("Plan A", {
          9: { boost: false, trades: [{ outId: OUT_A, inId: IN_A }] },
          10: { boost: false, trades: [{ outId: OUT_B, inId: IN_B }] },
        }),
      ],
    });
    render(<MyTeamTool />);

    expect(banner()).toHaveTextContent("Round 9 plan");
    fireEvent.click(screen.getByRole("button", { name: "Apply them" }));
    fireEvent.click(within(dialog()).getByRole("button", { name: "Confirm and save" }));

    expect(saved().asOfRound).toBe(9);
    expect(banner()).toHaveTextContent("Round 10 plan");
    fireEvent.click(screen.getByRole("button", { name: "Apply them" }));
    fireEvent.click(within(dialog()).getByRole("button", { name: "Confirm and save" }));

    expect(saved()).toMatchObject({ asOfRound: 10 });
    expect(saved().players.slice(0, 2)).toEqual([{ id: IN_A, pin: null }, { id: IN_B, pin: null }]);
    expect(banner()).toBeNull();
  });

  it("confirm re-checks: if another tab already handled the round, nothing is saved", () => {
    store({ plans: [planWith("Plan A", { 10: { boost: false, trades: [{ outId: OUT_A, inId: IN_A }] } })] });
    render(<MyTeamTool />);
    fireEvent.click(screen.getByRole("button", { name: "Apply them" }));
    const save = within(dialog()).getByRole("button", { name: "Confirm and save" });

    // Another tab discards round 10 (its storage event isn't delivered yet).
    const other = saved();
    other.plans[0].rounds = {};
    const changed = JSON.stringify(other);
    window.localStorage.setItem(KEY, changed);
    act(() => {
      window.dispatchEvent(new StorageEvent("storage", { key: KEY }));
    });

    // The banner leaves with the round; nothing was saved over it.
    expect(save).not.toBeInTheDocument();
    expect(window.localStorage.getItem(KEY)).toBe(changed);
  });
});

describe("discard and different trades", () => {
  it("discard asks once, then drops round N from every plan and nothing else", () => {
    const later = { boost: false, trades: [{ outId: OUT_B, inId: IN_B }] };
    store({
      plans: [
        planWith("Plan A", { 10: { boost: false, trades: [{ outId: OUT_A, inId: IN_A }] }, 11: later }),
        planWith("Plan B", { 10: { boost: true, trades: [] } }),
      ],
    });
    const before = saved();
    render(<MyTeamTool />);

    fireEvent.click(screen.getByRole("button", { name: "Discard" }));
    expect(banner()).toHaveTextContent("Remove Round 10 from all plans?");
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));

    const after = saved();
    expect(after.plans.map((p) => p.rounds)).toEqual([{ 11: later }, {}]);
    // Loading fills in two view defaults (as it always has); nothing else changes.
    const rest = (t: MyTeam) => {
      const copy: Partial<MyTeam> = { ...t };
      for (const key of ["plans", "updatedAt", "plannerView", "countUnavailableAsOut"] as const) delete copy[key];
      return copy;
    };
    expect(rest(after)).toEqual(rest(before));
    expect(banner()).toBeNull();
  });

  it("I made different trades: edit My Team, then confirm the round", () => {
    store({ plans: [planWith("Plan A", { 10: { boost: false, trades: [{ outId: OUT_A, inId: IN_A }] } })] });
    render(<MyTeamTool />);

    fireEvent.click(screen.getByRole("button", { name: "I made different trades" }));
    expect(banner()).toHaveTextContent("Change your squad, cash, trades and boosts below to match what you did in Round 10");

    // The fields below are My Team's own; emptying one blocks the confirm.
    const cashField = within(screen.getByRole("region", { name: "Cash, trades and boosts" })).getAllByRole("textbox")[0];
    fireEvent.change(cashField, { target: { value: "" } });
    expect(screen.getByRole("button", { name: "Confirm my Round 10 team" })).toBeDisabled();
    fireEvent.change(cashField, { target: { value: "150,000" } });

    fireEvent.click(screen.getByRole("button", { name: "Confirm my Round 10 team" }));
    expect(saved()).toMatchObject({ asOfRound: 10, cashInBank: 150_000 });
    expect(saved().plans[0].rounds).toEqual({});
    expect(saved().players[0]).toEqual({ id: OUT_A, pin: null });
    expect(banner()).toBeNull();
  });
});

describe("later rounds re-base on the new team", () => {
  it("a later trade that no longer fits shows Check this trade, and is kept", () => {
    // Round 10 trades OUT_A out; round 11 also trades OUT_A out.
    store({
      plans: [
        planWith("Plan A", {
          10: { boost: false, trades: [{ outId: OUT_A, inId: IN_A }] },
          11: { boost: false, trades: [{ outId: OUT_A, inId: IN_B }] },
        }),
      ],
    });
    render(<TradePlannerTool />);
    expect(screen.queryByText("Check this trade")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Apply them" }));
    fireEvent.click(within(dialog()).getByRole("button", { name: "Confirm and save" }));

    expect(banner()).toBeNull();
    expect(screen.getByText("Check this trade")).toBeInTheDocument();
    expect(saved().plans[0].rounds[11].trades).toEqual([{ outId: OUT_A, inId: IN_B }]);
  });
});

describe("saved data", () => {
  it("a team saved before this change loads with its plans and shows the banner", () => {
    // Written by hand as older versions did: no placeholder prices.
    const plan = { id: "plan-old", name: "Plan 1", rounds: { 10: { boost: false, trades: [{ outId: OUT_A, inId: IN_A }] } }, scoreOverrides: {} };
    window.localStorage.setItem(
      KEY,
      JSON.stringify({
        version: 1,
        season: 2026,
        asOfRound: 9,
        players: squadIds.map((id) => ({ id, pin: null })),
        placeholders: [{ id: -1, position: "MID", team: null }],
        cashInBank: 200_000,
        tradesRemaining: 20,
        boostsRemaining: 3,
        plans: [plan],
        activePlanId: "plan-old",
        updatedAt: "2026-06-01T00:00:00.000Z",
      }),
    );
    render(<MyTeamTool />);
    expect(banner()).toHaveTextContent("Round 10 plan: did you make these trades?");
    expect(saved().plans).toEqual([plan]);
  });
});
