/**
 * Writes one season's Fixture Difficulty sums from local data only (no
 * network requests):
 *
 *   npm run fixture-cells                       # the active season
 *   npm run fixture-cells -- --season 2027
 *
 * data/{season}/fixture-difficulty-cells.json: per opponent and position
 * group the sum of residuals and the player-games, and per team the points
 * scored and conceded and the games, from data/{season}/players-normalised.json
 * up to the season's last completed round (data/{season}/fixtures-raw.json).
 * The site blends these files with the season weights (SEASON_WEIGHTS in
 * lib/fixtureDifficulty/config.ts), so no player rows are needed for it.
 * Run after each completed round (npm run update:weekly does).
 */

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import * as nodeModule from "node:module";
import path from "node:path";
import process from "node:process";
import { fileURLToPath, pathToFileURL } from "node:url";

import type { Player } from "../types/player";

const ROOT = process.cwd();

type ResolveHook = (
  specifier: string,
  context: { parentURL?: string },
  nextResolve: (specifier: string, context: { parentURL?: string }) => unknown,
) => unknown;

const { registerHooks } = nodeModule as unknown as {
  registerHooks: (hooks: { resolve: ResolveHook }) => void;
};

// lib/ uses "@/..." and extensionless imports, which Node doesn't resolve.
registerHooks({
  resolve(specifier, context, nextResolve) {
    let target = specifier;
    if (target.startsWith("@/")) {
      target = pathToFileURL(path.join(ROOT, target.slice(2))).href;
    }
    const isLocal = target.startsWith(".") || target.startsWith("file:");
    if (isLocal && !path.extname(target) && context.parentURL) {
      const filePath = fileURLToPath(new URL(target, context.parentURL));
      for (const extension of [".ts", ".tsx"]) {
        if (existsSync(filePath + extension)) {
          return nextResolve(pathToFileURL(filePath + extension).href, context);
        }
      }
    }
    return nextResolve(target, context);
  },
});

const { ACTIVE_SEASON } = await import("../lib/season/seasonYear");
const { getLatestCompletedRound } = await import("../lib/season/seasonStatus");
const { buildSeasonCellsFile } = await import("../lib/fixtureDifficulty/seasonCells");

const seasonIndex = process.argv.indexOf("--season");
const season = seasonIndex === -1 ? ACTIVE_SEASON : Number(process.argv[seasonIndex + 1]);
if (!Number.isInteger(season) || season < 2020 || season > 2100) {
  console.error(`--season must be a season year such as 2027 (got "${process.argv[seasonIndex + 1]}").`);
  process.exit(1);
}

const playersPath = path.join(ROOT, "data", String(season), "players-normalised.json");
const fixturesPath = path.join(ROOT, "data", String(season), "fixtures-raw.json");
for (const file of [playersPath, fixturesPath]) {
  if (!existsSync(file)) {
    console.error(`No ${path.relative(ROOT, file)}: nothing to build.`);
    process.exit(1);
  }
}

type RawFixtures = { rounds: { round: number; response: { kickoff?: string | null; team1: { abbrev: string }; team2: { abbrev: string } }[] }[] };

const players = JSON.parse(readFileSync(playersPath, "utf8")) as Player[];
const fixtures = (JSON.parse(readFileSync(fixturesPath, "utf8")) as RawFixtures).rounds.flatMap((r) =>
  r.response.map((g) => ({ round: r.round, homeTeam: g.team1.abbrev, awayTeam: g.team2.abbrev, kickoff: g.kickoff ?? null })),
);

// The same completed round the site uses (data/season.ts): -1 before any.
const asOfRound = getLatestCompletedRound(players, fixtures) ?? -1;
const file = buildSeasonCellsFile(players, season, asOfRound);
const out = path.join(ROOT, "data", String(season), "fixture-difficulty-cells.json");
writeFileSync(out, `${JSON.stringify(file, null, 1)}\n`);

const cells = Object.values(file.positions).reduce((t, byGroup) => t + Object.keys(byGroup).length, 0);
const playerGames = Object.values(file.positions).reduce(
  (t, byGroup) => t + Object.values(byGroup).reduce((u, c) => u + (c?.games ?? 0), 0),
  0,
);
console.log(
  `Season ${season}, games to round ${asOfRound}: ${cells} position cells (${playerGames} player-games), ${Object.keys(file.teams).length} teams.`,
);
console.log(`Wrote ${path.relative(ROOT, out)}.`);
