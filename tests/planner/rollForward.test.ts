import { describe, expect, it } from "vitest";

import {
  applyRoll,
  clearRound,
  markRoundDone,
  nextPendingRound,
  pendingRounds,
  plansForRound,
  previewRoll,
  realPriceBefore,
  rollNumbers,
  stillPending,
  type RollChoices,
} from "@/lib/planner/rollForward";
import { parseTeamFile } from "@/lib/planner/teamFile";
import type { MyTeam, PlanRound, TradePlan } from "@/lib/planner/types";
import { ROOKIE_PLACEHOLDER, type RuleFixture } from "@/lib/rules/squadRules";
import type { Player } from "@/types/player";

/**
 * Rolling My Team forward once a planned round is played
 * (lib/planner/rollForward.ts), on a small made-up league.
 */

// Round 10 and 12: everyone plays. Round 11: C and D have a bye.
const fixtures: RuleFixture[] = [
  { round: 10, homeTeam: "A", awayTeam: "B" },
  { round: 10, homeTeam: "C", awayTeam: "D" },
  { round: 11, homeTeam: "A", awayTeam: "B" },
  { round: 12, homeTeam: "A", awayTeam: "B" },
  { round: 12, homeTeam: "C", awayTeam: "D" },
];

/** A player whose price after round r is prices[r]. */
function player(id: number, positions: string[], prices: Record<number, number>): Player {
  return {
    id,
    championDataId: null,
    name: `Player ${id}`,
    team: "A",
    teamName: "A",
    positions,
    price: prices[Math.max(...Object.keys(prices).map(Number))],
    games: 0,
    average: 0,
    average3: 0,
    average5: 0,
    recentScores: [],
    history: Object.entries(prices).map(([round, price]) => ({
      round: Number(round),
      score: null,
      price,
      priceChange: null,
      games: 1,
      opponent: null,
      homeAway: null,
    })),
    breakeven: 0,
    ownership: null,
    previousGames: 0,
    previousAverage: 0,
    active: true,
    availability: null,
  };
}

// Price after round 9 (= traded at in round 10), after 10, after 11.
const players = [
  player(1, ["MID"], { 9: 500_000, 10: 520_000, 11: 530_000 }),
  player(2, ["DEF"], { 9: 300_000, 10: 310_000, 11: 320_000 }),
  player(3, ["FWD"], { 9: 200_000, 10: 210_000, 11: 220_000 }),
  player(4, ["MID"], { 9: 450_000, 10: 440_000, 11: 430_000 }),
  player(5, ["DEF"], { 9: 250_000, 10: 260_000, 11: 270_000 }),
  player(6, ["FWD"], { 9: 150_000, 10: 160_000, 11: 170_000 }),
  player(7, ["MID"], { 9: 120_000, 10: 130_000, 11: 140_000 }),
  player(8, ["RUC"], { 9: 600_000, 10: 610_000, 11: 620_000 }),
];
const playersById = new Map(players.map((p) => [p.id, p]));

const round = (trades: [number | null, number | null][], boost = false, typed: { out?: number; in?: number }[] = []): PlanRound => ({
  boost,
  trades: trades.map(([outId, inId], i) => ({
    outId,
    inId,
    ...(typed[i]?.out !== undefined ? { outPriceOverride: typed[i].out } : {}),
    ...(typed[i]?.in !== undefined ? { inPriceOverride: typed[i].in } : {}),
  })),
});

const plan = (id: string, rounds: Record<number, PlanRound>, extra: Partial<TradePlan> = {}): TradePlan => ({
  id,
  name: `Plan ${id}`,
  rounds,
  scoreOverrides: {},
  ...extra,
});

function team(plans: TradePlan[], extra: Partial<MyTeam> = {}): MyTeam {
  return {
    version: 1,
    season: 2026,
    asOfRound: 9,
    players: [
      { id: 1, pin: { area: "field", position: "MID" } },
      { id: 2, pin: null },
      { id: 3, pin: { area: "bench", position: "FWD" } },
    ],
    placeholders: [],
    cashInBank: 100_000,
    tradesRemaining: 20,
    boostsRemaining: 2,
    plans,
    activePlanId: plans[0]?.id ?? null,
    updatedAt: "2026-06-01T00:00:00.000Z",
    ...extra,
  };
}

const preview = (t: MyTeam, planId: string, r: number) =>
  previewRoll({ team: t, plan: t.plans.find((p) => p.id === planId)!, round: r, playersById, fixtures });

describe("finding pending rounds", () => {
  it("none: no plans, empty rounds, or rounds not yet played", () => {
    expect(pendingRounds(team([]), 10)).toEqual([]);
    expect(pendingRounds(team([plan("a", { 10: round([[null, null]]) })]), 10)).toEqual([]);
    expect(pendingRounds(team([plan("a", { 11: round([[1, 4]]) })]), 10)).toEqual([]);
  });

  it("one: a played round with trades, above asOfRound", () => {
    expect(pendingRounds(team([plan("a", { 10: round([[1, 4]]) })]), 10)).toEqual([10]);
  });

  it("a boost alone counts", () => {
    expect(pendingRounds(team([plan("a", { 10: round([], true) })]), 10)).toEqual([10]);
  });

  it("several, across plans, oldest first and once each", () => {
    const t = team([
      plan("a", { 11: round([[2, 5]]), 10: round([[1, 4]]) }),
      plan("b", { 10: round([[3, 6]]), 12: round([[1, 7]]) }),
    ]);
    expect(pendingRounds(t, 11)).toEqual([10, 11]);
    expect(nextPendingRound(t, 11)).toBe(10);
  });

  it("asOfRound at or ahead of the plan's round: nothing pending", () => {
    const plans = [plan("a", { 10: round([[1, 4]]) })];
    expect(pendingRounds(team(plans, { asOfRound: 10 }), 10)).toEqual([]);
    expect(pendingRounds(team(plans, { asOfRound: 11 }), 11)).toEqual([]);
    expect(pendingRounds(team(plans, { asOfRound: 9 }), 11)).toEqual([10]);
    expect(pendingRounds(team(plans, { asOfRound: 9 }), 9)).toEqual([]);
  });

  it("only plans with something in the round are offered", () => {
    const t = team([plan("a", { 10: round([[1, 4]]) }), plan("b", { 11: round([[1, 4]]) }), plan("c", { 10: round([], true) })]);
    expect(plansForRound(t, 10).map((p) => p.id)).toEqual(["a", "c"]);
  });
});

describe("real prices before a round", () => {
  it("is the price after the previous round", () => {
    expect(realPriceBefore(playersById.get(1), 10)).toBe(500_000);
    expect(realPriceBefore(playersById.get(1), 11)).toBe(520_000);
  });

  it("falls back to this round's price less its change, else null", () => {
    const p = player(9, ["MID"], { 10: 400_000 });
    p.history[0].priceChange = 10_000;
    expect(realPriceBefore(p, 10)).toBe(390_000);
    expect(realPriceBefore(undefined, 10)).toBeNull();
    expect(realPriceBefore(player(10, ["MID"], { 12: 1 }), 10)).toBeNull();
  });
});

describe("apply", () => {
  it("swaps each out for its in, in his place, keeping other players' pins", () => {
    const t = team([plan("a", { 10: round([[1, 4]]) })]);
    const p = preview(t, "a", 10);
    const next = applyRoll(t, p, {}, rollNumbers(t, p, {}, playersById), playersById);

    expect(next.players).toEqual([
      { id: 4, pin: null },
      { id: 2, pin: null },
      { id: 3, pin: { area: "bench", position: "FWD" } },
    ]);
    expect(next.asOfRound).toBe(10);
  });

  it("cash from real prices before the round; one trade each; no boost", () => {
    const t = team([plan("a", { 10: round([[1, 4], [2, 5]]) })]);
    const p = preview(t, "a", 10);
    // + 500,000 - 450,000 + 300,000 - 250,000
    expect(rollNumbers(t, p, {}, playersById)).toEqual({
      cashInBank: 200_000,
      tradesRemaining: 18,
      boostsRemaining: 2,
    });
  });

  it("uses the prices before round N, not the current ones", () => {
    const t = team([plan("a", { 11: round([[1, 4]]) })], { asOfRound: 10 });
    const p = preview(t, "a", 11);
    // Traded at the prices after round 10.
    expect(rollNumbers(t, p, {}, playersById).cashInBank).toBe(100_000 + 520_000 - 440_000);
  });

  it("bye round: 3 trades allowed, no warning; a 4th warns but still applies", () => {
    const three = team([plan("a", { 11: round([[1, 4], [2, 5], [3, 6]]) })], { asOfRound: 10 });
    const p3 = preview(three, "a", 11);
    expect(p3.tradeLimit).toBe(3);
    expect(p3.applied).toHaveLength(3);
    expect(p3.warnings).toEqual([]);
    expect(rollNumbers(three, p3, {}, playersById).tradesRemaining).toBe(17);

    const four = team(
      [plan("a", { 11: round([[1, 4], [2, 5], [3, 6], [4, 7]]) })],
      { asOfRound: 10 },
    );
    const p4 = preview(four, "a", 11);
    expect(p4.applied).toHaveLength(4);
    expect(p4.warnings).toContain("4 trades; Round 11 allows 3.");
  });

  it("boosted round: the extra trade is allowed and every trade uses one from the pool", () => {
    const t = team([plan("a", { 10: round([[1, 4], [2, 5], [3, 6]], true) })]);
    const p = preview(t, "a", 10);
    expect(p.tradeLimit).toBe(3);
    expect(p.warnings).toEqual([]);
    expect(rollNumbers(t, p, {}, playersById)).toMatchObject({ tradesRemaining: 17, boostsRemaining: 1 });
  });

  it("a boost with none left and more trades than left: warned, numbers go below zero for the confirm step", () => {
    const t = team([plan("a", { 10: round([[1, 4], [2, 5]], true) })], { tradesRemaining: 1, boostsRemaining: 0 });
    const p = preview(t, "a", 10);
    expect(p.warnings).toEqual(["2 trades, but only 1 left in the season.", "A boost is used but none are left."]);
    expect(rollNumbers(t, p, {}, playersById)).toMatchObject({ tradesRemaining: -1, boostsRemaining: -1 });
  });

  it("typed prices: real by default; your price when chosen", () => {
    const t = team([plan("a", { 10: round([[1, 4]], false, [{ out: 510_000, in: 440_000 }]) })]);
    const p = preview(t, "a", 10);
    expect(p.applied[0]).toMatchObject({ outReal: 500_000, outTyped: 510_000, inReal: 450_000, inTyped: 440_000 });
    expect(rollNumbers(t, p, {}, playersById).cashInBank).toBe(100_000 + 500_000 - 450_000);

    const typed: RollChoices = { useTyped: { 0: { out: true, in: true } } };
    expect(rollNumbers(t, p, typed, playersById).cashInBank).toBe(100_000 + 510_000 - 440_000);
  });

  it("a typed price equal to the real one is no choice", () => {
    const t = team([plan("a", { 10: round([[1, 4]], false, [{ out: 500_000 }]) })]);
    expect(preview(t, "a", 10).applied[0].outTyped).toBeNull();
  });

  it("negative cash after apply is kept (shown in red, still savable)", () => {
    const t = team([plan("a", { 10: round([[3, 8]]) })], { cashInBank: 0 });
    const p = preview(t, "a", 10);
    const numbers = rollNumbers(t, p, {}, playersById);
    expect(numbers.cashInBank).toBe(200_000 - 600_000);
    expect(applyRoll(t, p, {}, numbers, playersById).cashInBank).toBe(-400_000);
  });

  it("starting numbers not set stay unset (the confirm step asks)", () => {
    const t = team([plan("a", { 10: round([[1, 4]]) })], { cashInBank: null, tradesRemaining: null });
    expect(rollNumbers(t, preview(t, "a", 10), {}, playersById)).toEqual({
      cashInBank: null,
      tradesRemaining: null,
      boostsRemaining: 2,
    });
  });

  it("the confirmed numbers are saved as given", () => {
    const t = team([plan("a", { 10: round([[1, 4]]) })]);
    const next = applyRoll(t, preview(t, "a", 10), {}, { cashInBank: 123, tradesRemaining: 7, boostsRemaining: 0 }, playersById);
    expect(next).toMatchObject({ cashInBank: 123, tradesRemaining: 7, boostsRemaining: 0 });
  });
});

describe("rows that can't be applied", () => {
  it("half-filled rows are skipped and not counted", () => {
    const t = team([plan("a", { 10: round([[1, 4], [2, null], [null, 6]]) })]);
    const p = preview(t, "a", 10);
    expect(p.applied.map((l) => l.index)).toEqual([0]);
    expect(p.lines.filter((l) => l.status === "half").map((l) => l.index)).toEqual([1, 2]);
    expect(rollNumbers(t, p, {}, playersById).tradesRemaining).toBe(19);
  });

  it("an out not in the team, and an in already in the team, aren't applied", () => {
    const t = team([plan("a", { 10: round([[5, 6], [1, 2]]) })]);
    const p = preview(t, "a", 10);
    expect(p.lines.map((l) => l.status)).toEqual(["outNotInTeam", "inAlreadyInTeam"]);
    expect(p.applied).toEqual([]);
    expect(applyRoll(t, p, {}, rollNumbers(t, p, {}, playersById), playersById).players).toEqual(t.players);
  });

  it("a player traded out earlier in the round can come back in", () => {
    const t = team([plan("a", { 10: round([[1, 4], [4, 1]]) })]);
    const p = preview(t, "a", 10);
    expect(p.applied).toHaveLength(2);
    expect(applyRoll(t, p, {}, rollNumbers(t, p, {}, playersById), playersById).players[0]).toEqual({ id: 1, pin: null });
  });

  it("a player in who isn't in the player list (delisted) isn't applied", () => {
    const t = team([plan("a", { 10: round([[1, 999]]) })]);
    expect(preview(t, "a", 10).lines[0].status).toBe("notFound");
  });

  it("a player out missing from the data is applied, with a warning about his price", () => {
    const t = team([plan("a", { 10: round([[777, 4]]) })], {
      players: [{ id: 777, pin: null }, { id: 2, pin: null }],
    });
    const p = preview(t, "a", 10);
    expect(p.applied).toHaveLength(1);
    expect(p.warnings).toContain("No price found for Player 777: check the cash below.");
    expect(rollNumbers(t, p, {}, playersById).cashInBank).toBe(100_000 - 450_000);
  });
});

describe("placeholders", () => {
  const withRookie = (plans: TradePlan[]) =>
    team(plans, { placeholders: [{ id: -1, position: "MID", team: null }] });

  it("kept: stays in the squad at the price paid ($99,100, or the typed price)", () => {
    const t = withRookie([plan("a", { 10: round([[1, -1]], false, [{ in: 120_000 }]) })]);
    const p = preview(t, "a", 10);
    expect(p.applied[0]).toMatchObject({ inReal: ROOKIE_PLACEHOLDER.price, inTyped: 120_000 });

    const kept = applyRoll(t, p, {}, rollNumbers(t, p, {}, playersById), playersById);
    expect(kept.players[0]).toEqual({ id: -1, pin: null });
    expect(kept.placeholders).toEqual([{ id: -1, position: "MID", team: null, price: ROOKIE_PLACEHOLDER.price }]);

    const typed: RollChoices = { useTyped: { 0: { in: true } } };
    expect(applyRoll(t, p, typed, rollNumbers(t, p, typed, playersById), playersById).placeholders?.[0].price).toBe(120_000);
  });

  it("replaced: the real player at his pre-round price; later rounds and score overrides follow", () => {
    const t = withRookie([
      plan(
        "a",
        { 10: round([[1, -1]]), 12: round([[-1, 4]], false, [{ out: 99_100 }]) },
        { scoreOverrides: { [-1]: { 12: 80 }, 7: { 11: 60 } } },
      ),
      plan("b", { 12: round([[-1, 5]]) }),
    ]);
    const p = preview(t, "a", 10);
    const choices: RollChoices = { replacements: { [-1]: 7 } };
    const numbers = rollNumbers(t, p, choices, playersById);
    // + 500,000 (out) - 120,000 (player 7 before round 10)
    expect(numbers.cashInBank).toBe(480_000);

    const next = applyRoll(t, p, choices, numbers, playersById);
    expect(next.players[0]).toEqual({ id: 7, pin: null });
    expect(next.placeholders).toEqual([]);
    expect(next.plans[0].rounds[12].trades[0]).toEqual({ outId: 7, inId: 4 });
    expect(next.plans[0].scoreOverrides).toEqual({ 7: { 11: 60, 12: 80 } });
    expect(next.plans[1].rounds[12].trades[0]).toEqual({ outId: 7, inId: 5 });
  });

  it("traded in, then out in a later round of the same plan (kept): the later trade still fits", () => {
    const t = withRookie([plan("a", { 10: round([[1, -1]]), 11: round([[-1, 4]]) })]);
    const p = preview(t, "a", 10);
    const next = applyRoll(t, p, {}, rollNumbers(t, p, {}, playersById), playersById);
    expect(next.players.map((e) => e.id)).toContain(-1);
    expect(next.plans[0].rounds[11].trades[0].outId).toBe(-1);
    expect(pendingRounds(next, 11)).toEqual([11]);

    const p11 = preview(next, "a", 11);
    expect(p11.applied[0]).toMatchObject({ outId: -1, outReal: ROOKIE_PLACEHOLDER.price });
    const after = applyRoll(next, p11, {}, rollNumbers(next, p11, {}, playersById), playersById);
    // Out of the squad and in no plan: gone.
    expect(after.placeholders).toEqual([]);
  });
});

describe("discard and different trades", () => {
  const t = team([
    plan("a", { 10: round([[1, 4]]), 11: round([[2, 5]]) }, {
      scoreOverrides: { 4: { 10: 90, 11: 100 } },
      collapsedRounds: [10, 11],
      openFields: [10],
    }),
    plan("b", { 10: round([[3, 6]]) }),
  ]);

  it("discard drops round N from every plan and nothing else", () => {
    const next = clearRound(t, 10);
    expect(next.plans[0]).toEqual({
      ...t.plans[0],
      rounds: { 11: t.plans[0].rounds[11] },
      scoreOverrides: { 4: { 11: 100 } },
      collapsedRounds: [11],
      openFields: [],
    });
    expect(next.plans[1].rounds).toEqual({});
    expect({ ...next, plans: [] }).toEqual({ ...t, plans: [] });
  });

  it("different trades also clears round N and moves the team to it", () => {
    const next = markRoundDone(t, 10);
    expect(next.plans.map((p) => Object.keys(p.rounds))).toEqual([["11"], []]);
    expect(next.asOfRound).toBe(10);
    expect(next.players).toEqual(t.players);
  });

  it("apply clears round N from every plan too, later rounds stay", () => {
    const p = preview(t, "a", 10);
    const next = applyRoll(t, p, {}, rollNumbers(t, p, {}, playersById), playersById);
    expect(next.plans[0].rounds).toEqual({ 11: t.plans[0].rounds[11] });
    expect(next.plans[1].rounds).toEqual({});
    expect(pendingRounds(next, 11)).toEqual([11]);
  });
});

describe("safe mid-flow", () => {
  const t = team([plan("a", { 10: round([[1, 4]]) })]);
  const snapshot = JSON.stringify(t.plans[0].rounds[10]);

  it("confirm re-checks the round is still pending with the same trades", () => {
    expect(stillPending(t, 10, 10, "a", snapshot)).toBe(true);
    expect(stillPending(clearRound(t, 10), 10, 10, "a", snapshot)).toBe(false);
    expect(stillPending({ ...t, asOfRound: 10 }, 10, 10, "a", snapshot)).toBe(false);
    expect(stillPending(team([plan("a", { 10: round([[1, 5]]) })]), 10, 10, "a", snapshot)).toBe(false);
    expect(stillPending(null, 10, 10, null, null)).toBe(false);
  });

  it("a team saved before this change (no placeholder prices) loads with its plans and is pending", () => {
    const old = JSON.parse(JSON.stringify(team([plan("a", { 10: round([[1, 4]]) })], { placeholders: [{ id: -1, position: "MID", team: null }] })));
    const loaded = parseTeamFile(old);
    expect(typeof loaded).not.toBe("string");
    expect((loaded as MyTeam).plans).toEqual(old.plans);
    expect(pendingRounds(loaded as MyTeam, 10)).toEqual([10]);
  });

  it("a kept placeholder's price survives saving and loading", () => {
    const loaded = parseTeamFile(JSON.parse(JSON.stringify(team([], { placeholders: [{ id: -1, position: "MID", team: null, price: 120_000 }] }))));
    expect((loaded as MyTeam).placeholders?.[0].price).toBe(120_000);
  });
});
