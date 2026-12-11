/**
 * Writes data/2027/players-normalised.sample.json: INVENTED 2027 players
 * for testing the site as at launch, before AFL SuperCoach opens 2027.
 *
 *   npm run generate:sample-players
 *   npm run dev:2027
 *
 * Made from our 2026 data, with no network requests:
 * - each 2026 player's final (Round 24) price becomes his 2027 starting price;
 * - his 2026 games and average become his previous-season figures;
 * - nobody has played (no games, no scores, breakeven 0);
 * - plus a few invented rookies with no history at all.
 *
 * Loaded only with DEBUG_SEASON=2027 and no real data/2027/players-normalised.json
 * (lib/season/dataSource.ts), labelled "Sample 2027 data (invented, for
 * testing)", and never in production (a test checks).
 */

import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import type { Player } from "../types/player";

// validatePlayers.ts has only type imports, so Node loads it directly.
const { validatePlayers } = (await import(
  new URL("../lib/players/validatePlayers.ts", import.meta.url).href
)) as typeof import("../lib/players/validatePlayers");

const SEASON = 2027;
const ROOT = process.cwd();
const OUTPUT = path.join(ROOT, `data/${SEASON}/players-normalised.sample.json`);

const source = JSON.parse(readFileSync(path.join(ROOT, "data/2026/players-normalised.json"), "utf8")) as Player[];

const round2 = (value: number) => Math.round(value * 100) / 100;

function launchPlayer(base: Omit<Player, "history" | "price">, price: number): Player {
  return {
    ...base,
    price,
    games: 0,
    average: 0,
    average3: 0,
    average5: 0,
    recentScores: [],
    history: [{ round: 0, score: null, price, priceChange: null, games: 0, opponent: null, homeAway: null }],
    breakeven: 0,
    ownership: null,
    active: true,
    availability: null,
  };
}

const returning = source.map((p) =>
  launchPlayer(
    {
      id: p.id,
      championDataId: p.championDataId,
      name: p.name,
      team: p.team,
      teamName: p.teamName,
      positions: p.positions,
      games: 0,
      average: 0,
      average3: 0,
      average5: 0,
      recentScores: [],
      breakeven: 0,
      ownership: null,
      previousGames: p.games,
      previousAverage: round2(p.average),
      active: true,
      availability: null,
    },
    p.price,
  ),
);

// Invented rookies with no history (ids that no real player uses).
const ROOKIES: [string, string, string, string[], number][] = [
  ["Sample Rookie Adams", "ADE", "Adelaide", ["DEF"], 230_000],
  ["Sample Rookie Brown", "COL", "Collingwood", ["MID"], 241_500],
  ["Sample Rookie Chen", "GEE", "Geelong", ["FWD"], 230_000],
  ["Sample Rookie Doyle", "SYD", "Sydney", ["RUC"], 260_000],
  ["Sample Rookie Evans", "WCE", "West Coast", ["MID", "FWD"], 230_000],
  ["Sample Rookie Fraser", "GWS", "GWS Giants", ["DEF"], 245_000],
];

const rookies = ROOKIES.map(([name, team, teamName, positions, price], i) =>
  launchPlayer(
    {
      id: 990_001 + i,
      championDataId: null,
      name,
      team,
      teamName,
      positions,
      games: 0,
      average: 0,
      average3: 0,
      average5: 0,
      recentScores: [],
      breakeven: 0,
      ownership: null,
      previousGames: 0,
      previousAverage: 0,
      active: true,
      availability: null,
    },
    price,
  ),
);

const players = [...returning, ...rookies].sort((a, b) => a.name.localeCompare(b.name));
const { errors } = validatePlayers(players);
if (errors.length > 0) {
  console.error(`Not written: ${errors.slice(0, 10).join("; ")}`);
  process.exit(1);
}

writeFileSync(OUTPUT, JSON.stringify(players), "utf8");
console.log(`Wrote ${path.relative(ROOT, OUTPUT)}: ${players.length} INVENTED players (${rookies.length} rookies with no history).`);
