/**
 * Writes the Fixture Difficulty player list from local, public data only
 * (no network requests):
 *
 *   npm run docs:fixture-players                # 2026 data (the current basis)
 *   npm run docs:fixture-players -- --season 2026
 *
 * docs/fixture-difficulty-players.md and .csv: every player the position
 * difficulty is built from, by position group, the near misses, and the
 * player-games behind each club/position cell. It imports the
 * calculation's own filter (includedPlayer) and refuses to run without
 * it, so the list can never disagree with the maths.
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

const seasonIndex = process.argv.indexOf("--season");
const season = seasonIndex === -1 ? 2026 : Number(process.argv[seasonIndex + 1]);
if (!Number.isInteger(season)) {
  console.error(`--season must be a season year such as 2026 (got "${process.argv[seasonIndex + 1]}").`);
  process.exit(1);
}

const dataFile = path.join(ROOT, "data", String(season), "players-normalised.json");
if (!existsSync(dataFile)) {
  console.error(`No ${path.relative(ROOT, dataFile)}: nothing to list.`);
  process.exit(1);
}

const difficulty = await import("../lib/fixtureDifficulty/positionDifficulty");
const { buildFixturePlayerList, playerListCsv, playerListMarkdown } = await import("../lib/fixtureDifficulty/playerList");

const players = JSON.parse(readFileSync(dataFile, "utf8")) as Player[];
// Every game in the file: the season's last played round.
const asOfRound = Math.max(...players.flatMap((p) => p.history.filter((h) => h.games > 0).map((h) => h.round)));

try {
  const list = buildFixturePlayerList(players, { season, asOfRound, module: difficulty });
  // The date in Melbourne (YYYY-MM-DD).
  const generatedOn = new Intl.DateTimeFormat("en-CA", { timeZone: "Australia/Melbourne" }).format(new Date());
  writeFileSync(path.join(ROOT, "docs/fixture-difficulty-players.md"), playerListMarkdown(list, generatedOn));
  writeFileSync(path.join(ROOT, "docs/fixture-difficulty-players.csv"), playerListCsv(list));

  console.log(`Season ${season} (games up to round ${asOfRound}): ${list.includedPlayers} included players.`);
  for (const [group, rows] of Object.entries(list.byGroup)) console.log(`  ${group}: ${rows.length}`);
  console.log(`  near misses: ${list.nearMisses.length}; cells: ${list.cells.length} (${list.cells.filter((c) => c.lowSample).length} low sample)`);
  console.log("Wrote docs/fixture-difficulty-players.md and docs/fixture-difficulty-players.csv.");
} catch (error) {
  console.error(`docs:fixture-players failed: ${(error as Error).message}`);
  process.exit(1);
}
