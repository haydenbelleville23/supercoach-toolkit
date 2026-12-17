/**
 * Writes one season's earlier-season averages from local data only (no
 * network requests):
 *
 *   npm run earlier-season                      # the active season
 *   npm run earlier-season -- --season 2027
 *
 * data/{season}/earlier-season-averages.json: players of the season with
 * no games last season but games the season before, with their games and
 * average then (from data/{season-1}/players-normalised.json). They
 * project that plain average until they play (lib/planner/earlierSeason.ts).
 * Run after building the season's players (npm run update:weekly does).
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
const { buildEarlierSeasonFile } = await import("../lib/planner/earlierSeason");

const seasonIndex = process.argv.indexOf("--season");
const season = seasonIndex === -1 ? ACTIVE_SEASON : Number(process.argv[seasonIndex + 1]);
if (!Number.isInteger(season) || season < 2020 || season > 2100) {
  console.error(`--season must be a season year such as 2027 (got "${process.argv[seasonIndex + 1]}").`);
  process.exit(1);
}

const playersPath = path.join(ROOT, "data", String(season), "players-normalised.json");
const lastSeasonPath = path.join(ROOT, "data", String(season - 1), "players-normalised.json");
if (!existsSync(playersPath)) {
  console.error(`No ${path.relative(ROOT, playersPath)}: nothing to build.`);
  process.exit(1);
}
// Without last season's players (2026 has no 2025 file) there is nothing
// to look up: skip, so the weekly update carries on.
if (!existsSync(lastSeasonPath)) {
  console.log(`No ${path.relative(ROOT, lastSeasonPath)}: no earlier-season averages for ${season}. Skipped.`);
  process.exit(0);
}

const players = JSON.parse(readFileSync(playersPath, "utf8")) as Player[];
const lastSeason = JSON.parse(readFileSync(lastSeasonPath, "utf8")) as Player[];
const file = buildEarlierSeasonFile(season, players, lastSeason);
const out = path.join(ROOT, "data", String(season), "earlier-season-averages.json");
writeFileSync(out, `${JSON.stringify(file, null, 1)}\n`);

console.log(`Season ${season}: ${Object.keys(file.players).length} players with no ${season - 1} games and ${file.fromSeason} games.`);
console.log(`Wrote ${path.relative(ROOT, out)}.`);
