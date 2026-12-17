// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The roll-forward banner on My Team and the Trade Planner: "Round N plan:
 * did you make these trades?", with a card per plan, Enter Different
 * Trades (typed in, in the same Confirm Round N Trades dialog) and discard.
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
import RollForwardBanner, { CHOICE_BUTTON, CHOICE_CARD } from "@/components/planner/RollForwardBanner";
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
    for (const name of ["Apply Plan A", "Enter Different Trades", "Discard"]) {
      expect(within(region).getByRole("button", { name })).toBeInTheDocument();
    }
  });

  it("shows on the Trade Planner too, with the same choices (no link away)", () => {
    store({ plans: [planWith("Plan A", { 10: { boost: false, trades: [{ outId: OUT_A, inId: IN_A }] } })] });
    render(<TradePlannerTool />);

    const region = banner()!;
    expect(region).toHaveTextContent("Round 10 plan: did you make these trades?");
    expect(classesIn(region)).not.toMatch(/\b\S*(blue|sky|indigo|cyan)-\d/);
    expect(within(region).getByRole("button", { name: "Enter Different Trades" })).toBeInTheDocument();
    expect(within(region).queryByRole("link")).toBeNull();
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
  });
});

describe("apply", () => {
  it("the confirm step blocks saving until cash, trades and boosts are valid, then saves", () => {
    store({ plans: [planWith("Plan A", { 10: { boost: true, trades: [{ outId: OUT_A, inId: IN_A }] } })] });
    render(<MyTeamTool />);
    fireEvent.click(screen.getByRole("button", { name: "Apply Plan A" }));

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
    fireEvent.click(screen.getByRole("button", { name: "Apply Plan A" }));

    const d = dialog();
    fireEvent.change(within(d).getAllByRole("textbox")[0], { target: { value: "-12,000" } });
    expect(within(d).getByText(/Below zero/)).toHaveClass("text-red-400");
    fireEvent.click(within(d).getByRole("button", { name: "Confirm and save" }));
    expect(saved().cashInBank).toBe(-12_000);
  });

  it("unset starting numbers must be set in the confirm step", () => {
    store({ cashInBank: null, plans: [planWith("Plan A", { 10: { boost: false, trades: [{ outId: OUT_A, inId: IN_A }] } })] });
    render(<MyTeamTool />);
    fireEvent.click(screen.getByRole("button", { name: "Apply Plan A" }));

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
    fireEvent.click(screen.getByRole("button", { name: "Apply Plan A" }));

    const d = dialog();
    const real = realPriceBefore(byId.get(OUT_A), 10)!;
    expect(within(d).getByRole("radio", { name: `Real price $${real.toLocaleString("en-AU")}` })).toBeChecked();
    fireEvent.click(within(d).getByRole("radio", { name: "Your price $1,234,500" }));
    const cash = 200_000 + 1_234_500 - realPriceBefore(byId.get(IN_A), 10)!;
    expect(within(d).getAllByRole("textbox")[0]).toHaveValue(`$${cash.toLocaleString("en-AU")}`);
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
    fireEvent.click(screen.getByRole("button", { name: "Apply Plan A" }));
    fireEvent.click(within(dialog()).getByRole("button", { name: "Confirm and save" }));

    expect(saved().asOfRound).toBe(9);
    expect(banner()).toHaveTextContent("Round 10 plan");
    fireEvent.click(screen.getByRole("button", { name: "Apply Plan A" }));
    fireEvent.click(within(dialog()).getByRole("button", { name: "Confirm and save" }));

    expect(saved()).toMatchObject({ asOfRound: 10 });
    expect(saved().players.slice(0, 2)).toEqual([{ id: IN_A, pin: null }, { id: IN_B, pin: null }]);
    expect(banner()).toBeNull();
  });

  it("confirm re-checks: if another tab already handled the round, nothing is saved", () => {
    store({ plans: [planWith("Plan A", { 10: { boost: false, trades: [{ outId: OUT_A, inId: IN_A }] } })] });
    render(<MyTeamTool />);
    fireEvent.click(screen.getByRole("button", { name: "Apply Plan A" }));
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

describe("discard", () => {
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

    fireEvent.click(screen.getByRole("button", { name: "Apply Plan A" }));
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

/** Picks a player in the picker labelled `label` by typing his name. */
function pick(scope: HTMLElement, label: string | RegExp, name: string) {
  const input = within(scope).getByRole("combobox", { name: label });
  act(() => input.focus());
  fireEvent.change(input, { target: { value: name } });
  const option = within(scope)
    .getAllByRole("option")
    .find((o) => o.textContent?.includes(name));
  if (!option) throw new Error(`no option for ${name}`);
  fireEvent.click(option);
  return input;
}

const optionsFor = (scope: HTMLElement, label: string | RegExp, query: string) => {
  const input = within(scope).getByRole("combobox", { name: label });
  act(() => input.focus());
  fireEvent.change(input, { target: { value: query } });
  const options = within(scope).queryAllByRole("option").map((o) => o.textContent ?? "");
  fireEvent.keyDown(input, { key: "Escape" });
  return options;
};

const money = (n: number) => `${n < 0 ? "-" : ""}$${Math.abs(n).toLocaleString("en-AU")}`;
const price = (id: number, round = 10) => realPriceBefore(byId.get(id), round)!;
const numbers = (d: HTMLElement) =>
  within(within(d).getByRole("region", { name: /Your numbers after Round/ }))
    .getAllByRole("textbox")
    .map((f) => (f as HTMLInputElement).value);
const confirmButton = (d: HTMLElement) => within(d).getByRole("button", { name: "Confirm and save" });
const nameOf = (id: number) => byId.get(id)!.name;

const oneTrade = () => planWith("Sample Plan A", { 10: { boost: false, trades: [{ outId: OUT_A, inId: IN_A }] } });

describe("the Confirm Round N Trades dialog", () => {
  it("has the same header for both routes, with where the trades came from", () => {
    store({ plans: [oneTrade()] });
    render(<MyTeamTool />);

    fireEvent.click(screen.getByRole("button", { name: "Apply Sample Plan A" }));
    expect(within(dialog()).getByRole("heading", { name: "Confirm Round 10 Trades" })).toBeInTheDocument();
    expect(dialog()).toHaveAccessibleName("Confirm Round 10 Trades");
    expect(dialog()).toHaveTextContent("From Sample Plan A");
    expect(dialog()).toHaveTextContent("Worked out at real prices before Round 10. Check against AFL SuperCoach before saving.");
    fireEvent.click(within(dialog()).getByRole("button", { name: "Cancel" }));

    fireEvent.click(screen.getByRole("button", { name: "Enter Different Trades" }));
    expect(within(dialog()).getByRole("heading", { name: "Confirm Round 10 Trades" })).toBeInTheDocument();
    expect(dialog()).toHaveTextContent("Trades you entered");
  });

  it("each trade is a row: out, arrow, in, with name, position and price", () => {
    store({ plans: [oneTrade()] });
    render(<MyTeamTool />);
    fireEvent.click(screen.getByRole("button", { name: "Apply Sample Plan A" }));

    const row = within(dialog()).getByTestId("confirm-trade-row");
    expect(row).toHaveTextContent("→");
    for (const id of [OUT_A, IN_A]) {
      expect(row).toHaveTextContent(nameOf(id));
      expect(row).toHaveTextContent(byId.get(id)!.positions.join("/"));
      expect(row).toHaveTextContent(money(price(id)));
    }
  });

  it("focus stays in the dialog", () => {
    store({ plans: [oneTrade()] });
    render(<MyTeamTool />);
    fireEvent.click(screen.getByRole("button", { name: "Apply Sample Plan A" }));

    const cancel = within(dialog()).getByRole("button", { name: "Cancel" });
    act(() => cancel.focus());
    fireEvent.keyDown(cancel, { key: "Tab" });
    expect(dialog()).toContainElement(document.activeElement as HTMLElement);
  });
});

describe("equal choices on the banner", () => {
  it("every plan card and Enter Different Trades share one card and one button style", () => {
    store({
      plans: [oneTrade(), planWith("Sample Plan B", { 10: { boost: false, trades: [{ outId: OUT_B, inId: IN_B }] } })],
    });
    render(<MyTeamTool />);

    const grid = screen.getByTestId("roll-forward-choices");
    // Equal-width columns in a row on desktop; stacked on phones, equal heights.
    expect(grid).toHaveClass("grid", "auto-rows-fr", "sm:auto-cols-fr", "sm:grid-flow-col");
    const cards = within(grid).getAllByTestId("roll-forward-choice");
    expect(cards).toHaveLength(3);
    for (const card of cards) {
      expect(card.className).toBe(CHOICE_CARD);
      expect(within(card).getByRole("button").className).toBe(CHOICE_BUTTON);
    }
    expect(within(cards[2]).getByRole("button")).toHaveTextContent("Enter Different Trades");
    expect(cards[2]).toHaveTextContent("Type in what you actually did.");

    // Discard: smaller, outside the cards.
    const discard = screen.getByRole("button", { name: "Discard" });
    expect(grid).not.toContainElement(discard);
    expect(discard.className).not.toBe(CHOICE_BUTTON);
  });
});

describe("Enter Different Trades", () => {
  const open = (extra: Partial<MyTeam> = {}) => {
    store({ plans: [oneTrade()], ...extra });
    render(<MyTeamTool />);
    fireEvent.click(screen.getByRole("button", { name: "Enter Different Trades" }));
    return dialog();
  };

  it("starts empty with only the starting numbers, and Confirm disabled", () => {
    const d = open();
    expect(within(d).queryAllByTestId("confirm-trade-row")).toHaveLength(0);
    expect(numbers(d)).toEqual(["$200,000", "20", "3"]);
    expect(confirmButton(d)).toBeDisabled();
    expect(d).toHaveTextContent("Add a trade, or tick No trades made.");
  });

  it("adds and removes rows up to the round's limit; a boost adds one", () => {
    const d = open();
    const add = within(d).getByRole("button", { name: "+ Add trade" });
    fireEvent.click(add);
    fireEvent.click(add);
    expect(within(d).getAllByTestId("confirm-trade-row")).toHaveLength(2);
    expect(d).toHaveTextContent("2 of 2 trades this round");
    expect(add).toBeDisabled();

    fireEvent.click(within(d).getByRole("checkbox", { name: "Boost this round" }));
    expect(d).toHaveTextContent("2 of 3 trades this round");
    expect(add).toBeEnabled();

    fireEvent.click(within(d).getByRole("button", { name: "Remove Round 10 trade 2" }));
    expect(within(d).getAllByTestId("confirm-trade-row")).toHaveLength(1);
  });

  it("a bye round allows 3 trades, 4 with a boost", () => {
    // 2026 Round 12 is a bye round.
    const team = { asOfRound: 11, plans: [planWith("Sample Plan A", { 12: { boost: false, trades: [{ outId: OUT_A, inId: IN_A }] } })] };
    store(team);
    render(<RollForwardBanner team={JSON.parse(window.localStorage.getItem(KEY)!)} completedRound={12} />);
    fireEvent.click(screen.getByRole("button", { name: "Enter Different Trades" }));

    const d = dialog();
    const add = within(d).getByRole("button", { name: "+ Add trade" });
    for (let i = 0; i < 3; i++) fireEvent.click(add);
    expect(d).toHaveTextContent("3 of 3 trades this round");
    expect(add).toBeDisabled();
    fireEvent.click(within(d).getByRole("checkbox", { name: "Boost this round" }));
    expect(d).toHaveTextContent("3 of 4 trades this round");
    expect(add).toBeEnabled();
  });

  it("no Boost toggle when no boosts remain", () => {
    const d = open({ boostsRemaining: 0 });
    fireEvent.click(within(d).getByRole("button", { name: "+ Add trade" }));
    expect(within(d).queryByRole("checkbox", { name: "Boost this round" })).toBeNull();
  });

  it("cash, trades and boosts follow the rows live, at real pre-round prices, and stay editable", async () => {
    const d = open();
    fireEvent.click(within(d).getByRole("button", { name: "+ Add trade" }));
    const outBox = pick(d, "Round 10 trade 1: player out", nameOf(OUT_A));

    // A half-filled row counts nothing yet, and says what it needs.
    expect(numbers(d)).toEqual(["$200,000", "20", "3"]);
    expect(d).toHaveTextContent("Needs an out and an in.");
    expect(confirmButton(d)).toBeDisabled();

    pick(d, "Round 10 trade 1: player in", nameOf(IN_A));
    expect(numbers(d)).toEqual([money(200_000 + price(OUT_A) - price(IN_A)), "19", "3"]);
    expect(d).not.toHaveTextContent("Needs an out and an in.");
    expect(confirmButton(d)).toBeEnabled();

    fireEvent.click(within(d).getByRole("checkbox", { name: "Boost this round" }));
    expect(numbers(d)[2]).toBe("2");

    // The keyboard drops after a pick (the shared picker blur rule).
    await waitFor(() => expect(document.activeElement).not.toBe(outBox));
    expect(document.activeElement?.getAttribute("role")).not.toBe("combobox");

    // Still editable.
    const trades = within(within(d).getByRole("region", { name: /Your numbers/ })).getAllByRole("textbox")[1];
    fireEvent.change(trades, { target: { value: "17" } });
    expect(numbers(d)[1]).toBe("17");
  });

  it("the out picker offers only the squad; the in picker never offers the squad or placeholders", () => {
    const d = open({ placeholders: [{ id: -1, position: "MID", team: null }] });
    fireEvent.click(within(d).getByRole("button", { name: "+ Add trade" }));

    expect(optionsFor(d, "Round 10 trade 1: player out", nameOf(IN_A)).some((o) => o.includes(nameOf(IN_A)))).toBe(false);
    expect(optionsFor(d, "Round 10 trade 1: player in", nameOf(OUT_B)).some((o) => o.includes(nameOf(OUT_B)))).toBe(false);
    expect(optionsFor(d, "Round 10 trade 1: player in", "Rookie")).toEqual([]);
    expect(optionsFor(d, "Round 10 trade 1: player in", "TBC")).toEqual([]);
  });

  it("nobody twice: the second row can't pick the same players", () => {
    const d = open();
    const add = within(d).getByRole("button", { name: "+ Add trade" });
    fireEvent.click(add);
    pick(d, "Round 10 trade 1: player out", nameOf(OUT_A));
    pick(d, "Round 10 trade 1: player in", nameOf(IN_A));
    fireEvent.click(add);

    expect(optionsFor(d, "Round 10 trade 2: player out", nameOf(OUT_A)).some((o) => o.includes(nameOf(OUT_A)))).toBe(false);
    expect(optionsFor(d, "Round 10 trade 2: player in", nameOf(IN_A)).some((o) => o.includes(nameOf(IN_A)))).toBe(false);
  });

  it("confirm saves the same as the plan route for the same trade", () => {
    store({ plans: [oneTrade()] });
    const { unmount } = render(<MyTeamTool />);
    fireEvent.click(screen.getByRole("button", { name: "Apply Sample Plan A" }));
    fireEvent.click(confirmButton(dialog()));
    const viaPlan = saved();
    unmount();

    window.localStorage.clear();
    const d = open();
    fireEvent.click(within(d).getByRole("button", { name: "+ Add trade" }));
    pick(d, "Round 10 trade 1: player out", nameOf(OUT_A));
    pick(d, "Round 10 trade 1: player in", nameOf(IN_A));
    fireEvent.click(confirmButton(d));
    const viaEntered = saved();

    const comparable = (t: MyTeam) => ({ ...t, updatedAt: "", activePlanId: "", plans: t.plans.map((p) => ({ ...p, id: "", name: "" })) });
    expect(comparable(viaEntered)).toEqual(comparable(viaPlan));
    expect(viaEntered).toMatchObject({ asOfRound: 10, tradesRemaining: 19 });
    expect(viaEntered.players[0]).toEqual({ id: IN_A, pin: null });
    expect(banner()).toBeNull();
  });

  it("No trades made: only marks the round done, using no trades", () => {
    const d = open();
    fireEvent.click(within(d).getByRole("checkbox", { name: "No trades made" }));
    expect(within(d).queryByRole("button", { name: "+ Add trade" })).toBeNull();
    expect(confirmButton(d)).toBeEnabled();
    fireEvent.click(confirmButton(d));

    expect(saved()).toMatchObject({ asOfRound: 10, cashInBank: 200_000, tradesRemaining: 20, boostsRemaining: 3 });
    expect(saved().players.map((p) => p.id)).toEqual(squadIds);
    expect(saved().plans[0].rounds).toEqual({});
  });

  it("Cancel returns to the banner with nothing changed", () => {
    const d = open();
    const before = window.localStorage.getItem(KEY);
    fireEvent.click(within(d).getByRole("button", { name: "+ Add trade" }));
    pick(d, "Round 10 trade 1: player out", nameOf(OUT_A));
    fireEvent.click(within(d).getByRole("button", { name: "Cancel" }));

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(banner()).toHaveTextContent("Round 10 plan: did you make these trades?");
    expect(window.localStorage.getItem(KEY)).toBe(before);
  });
});

describe("a placeholder in a played round", () => {
  // A MID who isn't in the squad, and one who can't play MID.
  const mids = all.slice(30).filter((p) => p.positions.includes("MID"));
  const [MID_1, MID_2] = mids.map((p) => p.id);
  const notMid = all.slice(30).find((p) => !p.positions.includes("MID"))!;

  const withRookies = (trades: { outId: number; inId: number; inPriceOverride?: number }[], count = 1) =>
    store({
      placeholders: Array.from({ length: count }, (_, i) => ({ id: -(i + 1), position: "MID" as const, team: null })),
      plans: [planWith("Sample Plan A", { 10: { boost: false, trades } })],
    });

  it("Confirm stays disabled until the real player is picked, priced at his real price", () => {
    withRookies([{ outId: OUT_A, inId: -1, inPriceOverride: 120_000 }]);
    render(<MyTeamTool />);
    fireEvent.click(screen.getByRole("button", { name: "Apply Sample Plan A" }));

    const d = dialog();
    expect(confirmButton(d)).toBeDisabled();
    expect(d).toHaveTextContent("Round 10 is complete. Pick the real player.");
    expect(within(d).queryByText(/keep the placeholder/i)).toBeNull();
    expect(within(d).queryByRole("button", { name: /skip|later|keep/i })).toBeNull();

    pick(d, /Who did you bring in for Rookie \(TBC\) MID #1\?/, nameOf(MID_1));
    expect(confirmButton(d)).toBeEnabled();
    expect(d).not.toHaveTextContent("Pick the real player.");
    expect(d).toHaveTextContent("Priced at his real price before Round 10.");
    // Not $99,100 and not the typed $120,000.
    expect(numbers(d)[0]).toBe(money(200_000 + price(OUT_A) - price(MID_1)));
    expect(within(d).queryByRole("radio")).toBeNull();

    fireEvent.click(confirmButton(d));
    expect(saved().players[0]).toEqual({ id: MID_1, pin: null });
    expect(saved().placeholders).toEqual([]);
  });

  it("the picker lists only real players of the placeholder's position", () => {
    withRookies([{ outId: OUT_A, inId: -1 }]);
    render(<MyTeamTool />);
    fireEvent.click(screen.getByRole("button", { name: "Apply Sample Plan A" }));

    const label = /Who did you bring in for Rookie \(TBC\) MID #1\?/;
    expect(optionsFor(dialog(), label, notMid.name).some((o) => o.includes(notMid.name))).toBe(false);
    expect(optionsFor(dialog(), label, nameOf(OUT_B)).some((o) => o.includes(nameOf(OUT_B)))).toBe(false);
    expect(optionsFor(dialog(), label, "Rookie")).toEqual([]);
  });

  it("a plan with two placeholders needs both, and not the same player twice", () => {
    withRookies(
      [
        { outId: OUT_A, inId: -1 },
        { outId: OUT_B, inId: -2 },
      ],
      2,
    );
    render(<MyTeamTool />);
    fireEvent.click(screen.getByRole("button", { name: "Apply Sample Plan A" }));

    const d = dialog();
    pick(d, /Rookie \(TBC\) MID #1\?/, nameOf(MID_1));
    expect(confirmButton(d)).toBeDisabled();
    expect(d).toHaveTextContent("Round 10 is complete. Pick the real player.");
    // The first pick is gone from the second list.
    expect(optionsFor(d, /Rookie \(TBC\) MID #2\?/, nameOf(MID_1)).some((o) => o.includes(nameOf(MID_1)))).toBe(false);

    pick(d, /Rookie \(TBC\) MID #2\?/, nameOf(MID_2));
    expect(confirmButton(d)).toBeEnabled();
    fireEvent.click(confirmButton(d));
    expect(saved().players.slice(0, 2)).toEqual([
      { id: MID_1, pin: null },
      { id: MID_2, pin: null },
    ]);
  });

  it("score overrides on the placeholder carry to the real player", () => {
    const plan = {
      ...planWith("Sample Plan A", {
        10: { boost: false, trades: [{ outId: OUT_A, inId: -1 }] },
        11: { boost: false, trades: [{ outId: -1, inId: IN_B }] },
      }),
      scoreOverrides: { [-1]: { 11: 90 } },
    };
    store({ placeholders: [{ id: -1, position: "MID", team: null }], plans: [plan] });
    render(<MyTeamTool />);
    fireEvent.click(screen.getByRole("button", { name: "Apply Sample Plan A" }));
    pick(dialog(), /Who did you bring in/, nameOf(MID_1));
    fireEvent.click(confirmButton(dialog()));

    expect(saved().plans[0].scoreOverrides).toEqual({ [MID_1]: { 11: 90 } });
    expect(saved().plans[0].rounds[11].trades[0]).toEqual({ outId: MID_1, inId: IN_B });
  });
});
