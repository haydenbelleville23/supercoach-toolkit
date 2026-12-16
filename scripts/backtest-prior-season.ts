/**
 * RESEARCH ONLY: how well do launch-day projections hold up for Rounds 3
 * to 6? Uses our 2026 data and each player's 2025 totals (previousGames,
 * previousAverage), as if it were 2026 launch day (no 2026 games known).
 *
 *   node scripts/backtest-prior-season.ts
 *
 * Methods (a player with no 2025 games gets 50 in all of them):
 *   flat50      every player 50
 *   prevAvg     2025 average
 *   shrunk      2025 average shrunk toward the 2025 pool average,
 *               w = prevGames / (prevGames + 8) (2026's target in
 *               lib/planner/projectionConfig.ts)
 *   shrunk50    the same, shrunk toward 50 (2027's target)
 *
 * It can only score players who played in 2026: a player who didn't play
 * in Rounds 3-6 has no score or price to compare with.
 *
 * Score error: |projected - actual| over the games played in Rounds 3-6.
 * Price error: each player's price simulated from his real starting price
 * with the projected score in every game he really played, the scaled
 * formula newPrice = k(0.75 old + 0.25 baseMN avg3) to the nearest $100 once
 * he has three scores, and the real k per round from
 * data/2026/accuracy/index.json; compared with the real price after Rounds
 * 3, 4, 5 and 6.
 *
 * Prints the results; writes nothing and changes nothing.
 */

import { readFileSync } from "node:fs";
import path from "node:path";

import type { Player } from "../types/player";

const ROOT = process.cwd();
const SHRINK_GAMES = 8; // lib/planner/projectionConfig.ts PRIOR_SEASON_SHRINK_GAMES
const ROOKIE = 50;
const BASE_MN = 5412.15;
const ROUNDS = [3, 4, 5, 6];

const players = JSON.parse(readFileSync(path.join(ROOT, "data/2026/players-normalised.json"), "utf8")) as Player[];
const accuracy = JSON.parse(readFileSync(path.join(ROOT, "data/2026/accuracy/index.json"), "utf8")) as {
  rounds: { round: number; k: number }[];
};
const kByRound = new Map(accuracy.rounds.map((r) => [r.round, r.k]));

const hasPrior = (p: Player) => p.previousGames > 0 && p.previousAverage > 0;
let points = 0;
let games = 0;
for (const p of players) {
  if (hasPrior(p)) {
    points += p.previousAverage * p.previousGames;
    games += p.previousGames;
  }
}
const POOL = points / games;

type Method = "flat50" | "prevAvg" | "shrunk" | "shrunk50";
const METHODS: Method[] = ["flat50", "prevAvg", "shrunk", "shrunk50"];

function project(p: Player, method: Method): number {
  if (method === "flat50" || !hasPrior(p)) return ROOKIE;
  if (method === "prevAvg") return p.previousAverage;
  const w = p.previousGames / (p.previousGames + SHRINK_GAMES);
  return w * p.previousAverage + (1 - w) * (method === "shrunk50" ? ROOKIE : POOL);
}

const round100 = (v: number) => Math.round(v / 100) * 100;

/** Simulated price after each round to 6, from the real starting price. */
function simulate(p: Player, score: number): Map<number, number> | null {
  const start = p.history.find((h) => h.round === 0)?.price;
  if (start == null) return null;
  const prices = new Map<number, number>();
  let price = start;
  let played = 0;
  for (let round = 0; round <= Math.max(...ROUNDS); round += 1) {
    const row = p.history.find((h) => h.round === round);
    if (row && row.games > 0) {
      played += 1;
      if (played >= 3) price = round100((kByRound.get(round) ?? 1) * (0.75 * price + 0.25 * BASE_MN * score));
    }
    prices.set(round, price);
  }
  return prices;
}

interface Totals {
  /** Players with at least one scored game in Rounds 3-6. */
  playersScored: number;
  scoreAbs: number;
  scoreBias: number;
  scoreN: number;
  priceAbs: number;
  priceBias: number;
  priceN: number;
}

function evaluate(group: Player[], method: Method): Totals {
  const t: Totals = { playersScored: 0, scoreAbs: 0, scoreBias: 0, scoreN: 0, priceAbs: 0, priceBias: 0, priceN: 0 };
  for (const p of group) {
    const projected = project(p, method);
    if (ROUNDS.some((round) => p.history.some((h) => h.round === round && h.games > 0 && h.score !== null))) {
      t.playersScored += 1;
    }
    for (const round of ROUNDS) {
      const row = p.history.find((h) => h.round === round);
      if (row && row.games > 0 && row.score !== null) {
        t.scoreAbs += Math.abs(projected - row.score);
        t.scoreBias += projected - row.score;
        t.scoreN += 1;
      }
    }
    const simulated = simulate(p, projected);
    if (!simulated) continue;
    for (const round of ROUNDS) {
      const actual = p.history.find((h) => h.round === round)?.price;
      if (actual == null) continue;
      const diff = (simulated.get(round) as number) - actual;
      t.priceAbs += Math.abs(diff);
      t.priceBias += diff;
      t.priceN += 1;
    }
  }
  return t;
}

const fmt = (v: number, digits = 1) => v.toFixed(digits).padStart(9);
const money = (v: number) => `$${Math.round(v).toLocaleString("en-AU")}`.padStart(10);

function report(label: string, group: Player[]) {
  console.log("");
  console.log(`${label} (${group.length} players)`);
  console.log("method     score MAE  score bias   price MAE  price bias   (players scored, scores n, prices n)");
  for (const method of METHODS) {
    const t = evaluate(group, method);
    console.log(
      `${method.padEnd(9)} ${fmt(t.scoreAbs / t.scoreN)}  ${fmt(t.scoreBias / t.scoreN)}  ${money(t.priceAbs / t.priceN)}  ${money(t.priceBias / t.priceN)}   (${t.playersScored}, ${t.scoreN}, ${t.priceN})`,
    );
  }
}

console.log("Launch-day projection backtest: 2026 Rounds 3-6 from 2025 totals (research only)");
console.log(`2025 pool average (games-weighted): ${POOL.toFixed(2)}; shrink games: ${SHRINK_GAMES}; real k per round from the 2026 accuracy log`);

const returning = players.filter(hasPrior);
const noHistory = players.filter((p) => !hasPrior(p));
report("Everyone", players);
report("Returning players with 5 or fewer 2025 games", returning.filter((p) => p.previousGames <= 5));
report("Returning players (2025 games)", returning);
report("By 2025 games: 1-7", returning.filter((p) => p.previousGames < 8));
report("By 2025 games: 8-15", returning.filter((p) => p.previousGames >= 8 && p.previousGames < 16));
report("By 2025 games: 16+", returning.filter((p) => p.previousGames >= 16));
report("No 2025 history (all methods give 50)", noHistory);

console.log("");
console.log("Nothing was written. The fallback is unchanged by this script.");
