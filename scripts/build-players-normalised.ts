/**
 * Builds data/{season}/players-normalised.json: the normalised Player
 * records the app uses (about 2MB), so pages never bundle the raw
 * players-complete.json.
 *
 *   node scripts/build-players-normalised.ts                 # ACTIVE_SEASON
 *   node scripts/build-players-normalised.ts --season 2027
 *   node scripts/build-players-normalised.ts --season 2027 --from-list
 *   ... --accept-detail-mismatch    (write despite >5% team mismatches)
 *
 * A season with players-list.json is built list-first: the list gives
 * every player's identity, team and positions; details (when present) only
 * add history and the latest price. Players without details are built from
 * the list alone (automatic; --from-list ignores all details). No network.
 *
 * Run after buildPlayersDataset.mjs (npm run build:players runs both).
 * Everything comes from public data: each player's price, games and
 * averages from their round-by-round history, and the breakeven for the
 * next round from our scaled engine (lib/newSeason/buildNormalised.ts).
 *
 * Nothing is written, and the exit code is 1, when the result fails its
 * checks: the Player type, missing or extra players against
 * players-list.json, missing prices or stale rounds.
 */

import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import * as nodeModule from "node:module";
import path from "node:path";
import process from "node:process";
import { fileURLToPath, pathToFileURL } from "node:url";

import type { Player } from "../types/player";
import type { SuperCoachPlayer } from "../types/supercoach";

/** The project (for "@/..." imports); data paths are relative to the working directory. */
const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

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
      target = pathToFileURL(path.join(REPO, target.slice(2))).href;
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
const { buildNormalisedPlayers, formatCrossCheck } = await import("../lib/newSeason/buildNormalised");
const { listSnapshots } = await import("../lib/newSeason/snapshot");

const seasonIndex = process.argv.indexOf("--season");
const SEASON = seasonIndex === -1 ? ACTIVE_SEASON : Number(process.argv[seasonIndex + 1]);

if (!Number.isInteger(SEASON) || SEASON < 2020 || SEASON > 2100) {
  console.error(`--season must be a season year such as 2027 (got "${process.argv[seasonIndex + 1]}").`);
  process.exit(1);
}

const FROM_LIST = process.argv.includes("--from-list");
const ACCEPT_DETAIL_MISMATCH = process.argv.includes("--accept-detail-mismatch");

const dir = (season: number) => path.resolve(`data/${season}`);
const INPUT_FILE = path.join(dir(SEASON), "players-complete.json");
const FIXTURES_FILE = path.join(dir(SEASON), "fixtures-raw.json");
const LIST_FILE = path.join(dir(SEASON), "players-list.json");
const OUTPUT_FILE = path.join(dir(SEASON), "players-normalised.json");
const LAST_SEASON_FILE = path.join(dir(SEASON - 1), "players-normalised.json");

async function readJson<T>(file: string): Promise<T | null> {
  return existsSync(file) ? (JSON.parse(await readFile(file, "utf8")) as T) : null;
}

async function main() {
  console.log(`Building normalised player dataset (${SEASON})`);
  console.log("----------------------------------");

  const list = await readJson<Parameters<typeof buildNormalisedPlayers>[0]["list"]>(LIST_FILE);
  if (FROM_LIST && !list) {
    throw new Error(`--from-list needs ${path.relative(process.cwd(), LIST_FILE)} (npm run new-season -- players).`);
  }

  // With a list, details are optional (list-first); without one, required.
  const rawPlayers = FROM_LIST ? [] : await readJson<SuperCoachPlayer[]>(INPUT_FILE);
  if (!rawPlayers && !list) {
    throw new Error(`No ${path.relative(process.cwd(), INPUT_FILE)}: run \`npm run build:players -- --season ${SEASON}\`.`);
  }
  const fixtures = await readJson<NonNullable<Parameters<typeof buildNormalisedPlayers>[0]["fixtures"]>>(FIXTURES_FILE);
  if (!fixtures && !list) {
    throw new Error(`No ${path.relative(process.cwd(), FIXTURES_FILE)}: get the fixtures first (npm run new-season -- fixtures).`);
  }

  const snapshots = listSnapshots(path.join(dir(SEASON), "snapshots"));
  const build = buildNormalisedPlayers({
    rawPlayers: rawPlayers ?? [],
    fixtures,
    list,
    snapshot: snapshots.at(-1)?.file ?? null,
    lastSeason: await readJson<Player[]>(LAST_SEASON_FILE),
    fromList: FROM_LIST,
    acceptDetailMismatch: ACCEPT_DETAIL_MISMATCH,
  });

  if (list) {
    console.log(`List-first: built ${build.fromListOnly} players from the list alone, ${build.withDetails} with details.`);
    if (build.crossCheck) for (const line of formatCrossCheck(build.crossCheck)) console.log(line);
  }
  for (const warning of build.warnings) console.warn(`WARNING: ${warning}`);

  if (build.errors.length > 0) {
    console.error("");
    console.error(`NOT written: ${build.errors.length} problem(s).`);
    for (const error of build.errors.slice(0, 30)) console.error(`  ${error}`);
    process.exit(1);
  }

  const output = JSON.stringify(build.players);
  await writeFile(OUTPUT_FILE, output, "utf8");

  console.log(`Players: ${build.players.length}`);
  console.log(
    build.round >= 0
      ? `Prices as of Round ${build.round}; breakevens for Round ${build.round + 1}`
      : "Prices from the list (no rounds priced yet); no breakevens (shown as a dash).",
  );
  if (build.filledFromLastSeason > 0) {
    console.log(`Last-season figures filled from data/${SEASON - 1} (by feed_id): ${build.filledFromLastSeason}`);
  }
  console.log(`Size: ${(output.length / 1_000_000).toFixed(2)}MB -> ${path.relative(process.cwd(), OUTPUT_FILE)}`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
