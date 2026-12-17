import { describe, expect, it } from "vitest";

import { debutantProjection, priorSeasonProjection } from "@/lib/planner/projectScore";
import {
  calculateScaledBreakEven,
  calculateScaledPlayerPrice,
} from "@/lib/priceEngine/calculateScaledPlayerPrice";
import {
  contextDiagnostics,
  estimateScaledRoundContexts,
  K_GUARD_FIRST,
  MOVE_REPORT_MAX,
  MOVE_REPORT_MIN,
} from "@/lib/priceEngine/estimateScaledRoundContexts";
import type { Player } from "@/types/player";

/**
 * Launch day with a list-only season (like 2027 on 16 December 2026):
 * 791 players, a pool total, no history rows and nobody with games. Before
 * the fix every player was skipped, k was computed over nobody, and a
 * player's first price change took the whole pool ($241,497,800).
 */
const BASE_MN = 5521.65;
const CLUBS = ["ADE", "BRL", "CAR", "COL", "ESS", "FRE", "GEE", "GCS", "GWS", "HAW", "MEL", "NTH", "PTA", "RIC", "STK", "SYD", "WCE", "WBD"];
const round100 = (v: number) => Math.round(v / 100) * 100;

function listOnlyPlayer(id: number, price: number, previousGames: number, previousAverage: number): Player {
  const team = CLUBS[id % CLUBS.length];
  return {
    id, championDataId: null, name: `P${id}`, team, teamName: team, positions: ["MID"], price,
    games: 0, average: 0, average3: 0, average5: 0, recentScores: [], history: [],
    breakeven: null, ownership: null, previousGames, previousAverage, active: true, availability: null,
  };
}

/** 791 players: 230 debutants ($99,100 to $146,600) and 561 returning players priced off last season. */
function syntheticSeason(): Player[] {
  return Array.from({ length: 791 }, (_, i) => {
    if (i < 230) return listOnlyPlayer(i + 1, 99_100 + (i % 20) * 2_500, 0, 0);
    const previousGames = 1 + (i % 23);
    const previousAverage = 30 + ((i * 37) % 95);
    const price = Math.max(99_100, round100(BASE_MN * (0.6 * previousAverage + 0.4 * 75) * 0.98));
    return listOnlyPlayer(i + 1, price, previousGames, previousAverage);
  });
}

const players = syntheticSeason();
const poolTotal = players.reduce((total, p) => total + p.price, 0);
const projected = (p: Player) => priorSeasonProjection(p, null, 2027) ?? debutantProjection(p.price);

function contexts(anchorTotal: number, list = players) {
  return estimateScaledRoundContexts({
    players: list,
    firstRound: 0,
    lastRound: 8,
    baseMagicNumber: BASE_MN,
    teamHasGame: () => true,
    anchorTotal,
    fallbackScore: (p) => priorSeasonProjection(p, null, 2027),
  });
}

describe("launch-day prices for a list-only season (synthetic 2027-like data)", () => {
  const byRound = contexts(poolTotal);

  it("models every player from his own list price, with no gap to the pool total", () => {
    expect(byRound.get(0)!.contributions.size).toBe(791);
    expect(contextDiagnostics(byRound)).toEqual([]);
    // The pool total anchors the rounds before any price changes (later
    // rounds use the previous round's modelled total).
    for (const round of [0, 1, 2]) expect(byRound.get(round)!.anchorTotal).toBe(poolTotal);
    for (const context of byRound.values()) expect(context.kGuarded).toBe(false);
    // The first price changes: everyone with a projection, at his third game.
    expect(byRound.get(2)!.eligibleCount).toBe(561);
    expect(byRound.get(2)!.k).toBeGreaterThan(0.85);
    expect(byRound.get(2)!.k).toBeLessThan(1.05);
  });

  it("keeps every projected price in the first 8 rounds sane, and never the pool total", () => {
    for (const player of players) {
      const score = projected(player);
      const scores: number[] = [];
      let price = player.price;
      for (let round = 0; round <= 8; round += 1) {
        const context = byRound.get(round)!;
        const breakEven = calculateScaledBreakEven({ context, playerId: player.id, oldPrice: price, previousScores: scores });
        const result = calculateScaledPlayerPrice({ context, playerId: player.id, oldPrice: price, previousScores: scores, score });

        expect(result.price).not.toBe(poolTotal);
        // One round: no move beyond the reporting band.
        expect(result.price).toBeLessThanOrEqual(price * MOVE_REPORT_MAX);
        expect(result.price).toBeGreaterThanOrEqual(price * MOVE_REPORT_MIN);
        // Eight rounds: within a sane band of his starting price.
        expect(result.price).toBeGreaterThan(player.price * 0.5);
        expect(result.price).toBeLessThan(player.price * 3);
        // A breakeven, where there is one, is a real score, never a search limit.
        if (breakEven !== null) {
          expect(breakEven).toBeGreaterThan(-200);
          expect(breakEven).toBeLessThan(600);
        }
        if (scores.length < 2) expect(breakEven).toBeNull();

        price = result.price;
        scores.push(score);
      }
    }
  });

  it("gives positive breakevens to returning players at their first price change", () => {
    const returning = players.filter((p) => p.previousGames > 0);
    const breakEvens = returning.map((p) =>
      calculateScaledBreakEven({ context: byRound.get(2)!, playerId: p.id, oldPrice: p.price, previousScores: [projected(p), projected(p)] }),
    );
    const positive = breakEvens.filter((be) => be !== null && be > 0).length;
    expect(positive / returning.length).toBeGreaterThan(0.9);
  });

  it("reports a pool total that differs from the list prices", () => {
    const notes = contextDiagnostics(contexts(poolTotal + 300_000));
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatch(/^Round 0: the snapshot's pool total .* differs from the players' starting prices .* by \$300,000/);
  });

  it("uses a player's history once he has it, and his list price only without it", () => {
    const withHistory: Player = {
      ...players[400],
      price: 999_900, // list price ignored: history wins
      history: [{ round: 0, score: null, price: players[400].price, priceChange: null, games: 0, opponent: null, homeAway: null }],
    };
    const mixed = [...players.slice(0, 400), withHistory, ...players.slice(401)];
    const context = contexts(poolTotal, mixed).get(0)!;
    expect(context.contributions.get(withHistory.id)!.oldPrice).toBe(players[400].price);
    expect(context.contributions.get(players[10].id)!.oldPrice).toBe(players[10].price);
  });
});

describe("the k guard", () => {
  // Ten players: far too few for a stable k.
  const few = syntheticSeason().slice(300, 310);
  const total = few.reduce((sum, p) => sum + p.price, 0);
  const byRound = contexts(total, few);

  it("falls back to 0.98 for the first change and the previous round's k after, with a diagnostic", () => {
    const first = byRound.get(2)!;
    expect(first.eligibleCount).toBe(10);
    expect(first.kGuarded).toBe(true);
    expect(first.k).toBe(K_GUARD_FIRST);
    expect(byRound.get(3)!.k).toBe(K_GUARD_FIRST);
    // No one re-priced (Rounds 0 and 1): no guard.
    expect(byRound.get(0)!.kGuarded).toBe(false);
    expect(contextDiagnostics(byRound).filter((note) => note.includes("k guard"))).toHaveLength(7);
    expect(contextDiagnostics(byRound)[0]).toMatch(/^Round 2: k guard: 10 player\(s\) re-priced .* used 0\.9800 \(the first-change default\)/);
  });

  it("prices one player's scenario with the guarded k, not his own share of the pool", () => {
    const player = few[0];
    const result = calculateScaledPlayerPrice({ context: byRound.get(2)!, playerId: player.id, oldPrice: player.price, previousScores: [60, 60], score: 60 });
    expect(result.k).toBe(K_GUARD_FIRST);
    expect(result.price).toBe(round100(K_GUARD_FIRST * (0.75 * player.price + 0.25 * BASE_MN * 60)));
  });
});

describe("breakevens at the search limits", () => {
  const byRound = contexts(poolTotal);
  const context = byRound.get(4)!;
  const id = players[500].id;

  it("are a dash (null), not -200 or 600", () => {
    // Rises even on -200: two huge scores on a low price.
    expect(calculateScaledBreakEven({ context, playerId: id, oldPrice: 100_000, previousScores: [300, 300] })).toBeNull();
    // Falls even on 600: a huge price after two zeros.
    expect(calculateScaledBreakEven({ context, playerId: id, oldPrice: 3_000_000, previousScores: [0, 0] })).toBeNull();
  });

  it("keeps a genuine negative breakeven", () => {
    // A $120,000 rookie after two 50s holds his price on about -30.
    const breakEven = calculateScaledBreakEven({ context, playerId: id, oldPrice: 120_000, previousScores: [50, 50] }) as number;
    expect(breakEven).toBeLessThan(0);
    expect(breakEven).toBeGreaterThan(-60);
  });
});
