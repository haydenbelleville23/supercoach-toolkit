/**
 * Writes the Fixture Difficulty player list from local, public data only
 * (no network requests):
 *
 *   npm run docs:fixture-players                # every season with a players file
 *   npm run docs:fixture-players -- --season 2027   # one season
 *
 * docs/fixture-difficulty-players.md and .csv: per season, every player
 * the position difficulty is built from (qualifying on that season's own
 * average, games and positions), by position group, the near misses, and
 * the player-games behind each club/position cell. It imports the
 * calculation's own filter (includedPlayer) and refuses to run without
 * it, so the list can never disagree with the maths.
 */

import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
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

// Every season with a players file (2026, 2027, ...), or --season YYYY only.
const seasonIndex = process.argv.indexOf("--season");
const only = seasonIndex === -1 ? null : Number(process.argv[seasonIndex + 1]);
if (only !== null && !Number.isInteger(only)) {
  console.error(`--season must be a season year such as 2026 (got "${process.argv[seasonIndex + 1]}").`);
  process.exit(1);
}
const seasons = readdirSync(path.join(ROOT, "data"))
  .filter((name) => /^\d{4}$/.test(name) && existsSync(path.join(ROOT, "data", name, "players-normalised.json")))
  .map(Number)
  .filter((season) => only === null || season === only)
  .sort((a, b) => b - a);
if (seasons.length === 0) {
  console.error("No data/{season}/players-normalised.json: nothing to list.");
  process.exit(1);
}

const difficulty = await import("../lib/fixtureDifficulty/positionDifficulty");
const { buildFixturePlayerList, playerListsCsv, playerListMarkdown } = await import("../lib/fixtureDifficulty/playerList");
const { getLatestCompletedRound } = await import("../lib/season/seasonStatus");

type RawFixtures = { rounds: { round: number; response: { kickoff?: string | null; team1: { abbrev: string }; team2: { abbrev: string } }[] }[] };

try {
  const lists = seasons.map((season) => {
    const players = JSON.parse(readFileSync(path.join(ROOT, "data", String(season), "players-normalised.json"), "utf8")) as Player[];
    const fixturesPath = path.join(ROOT, "data", String(season), "fixtures-raw.json");
    const fixtures = existsSync(fixturesPath)
      ? (JSON.parse(readFileSync(fixturesPath, "utf8")) as RawFixtures).rounds.flatMap((r) =>
          r.response.map((g) => ({ round: r.round, homeTeam: g.team1.abbrev, awayTeam: g.team2.abbrev, kickoff: g.kickoff ?? null })),
        )
      : [];
    // The season's last completed round, as the site and npm run fixture-cells use (-1 before any).
    const asOfRound = getLatestCompletedRound(players, fixtures) ?? -1;
    return buildFixturePlayerList(players, { season, asOfRound, module: difficulty });
  });

  // The date in Melbourne (YYYY-MM-DD).
  const generatedOn = new Intl.DateTimeFormat("en-CA", { timeZone: "Australia/Melbourne" }).format(new Date());
  writeFileSync(path.join(ROOT, "docs/fixture-difficulty-players.md"), playerListMarkdown(lists, generatedOn));
  writeFileSync(path.join(ROOT, "docs/fixture-difficulty-players.csv"), playerListsCsv(lists));

  for (const list of lists) {
    console.log(`Season ${list.season} (games up to round ${list.asOfRound}): ${list.includedPlayers} included players.`);
    for (const [group, rows] of Object.entries(list.byGroup)) console.log(`  ${group}: ${rows.length}`);
    console.log(`  near misses: ${list.nearMisses.length}; cells: ${list.cells.length} (${list.cells.filter((c) => c.lowSample).length} low sample)`);
  }
  console.log("Wrote docs/fixture-difficulty-players.md and docs/fixture-difficulty-players.csv.");
} catch (error) {
  console.error(`docs:fixture-players failed: ${(error as Error).message}`);
  process.exit(1);
}
