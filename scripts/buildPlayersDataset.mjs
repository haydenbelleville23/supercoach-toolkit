/**
 * Builds data/{season}/players-complete.json from the public per-player
 * detail files in data/{season}/player-details/ (one file per player id).
 *
 *   node scripts/buildPlayersDataset.mjs                 # ACTIVE_SEASON
 *   node scripts/buildPlayersDataset.mjs --season 2027
 *
 * The player list: data/{season}/players-list.json when it exists (the
 * public list saved by `npm run new-season -- players`), else the ids
 * already in the detail folder (2026). With a list, listed players without
 * a detail file are left out here and built from the list alone by
 * build-players-normalised.ts (list-first); --from-list skips the details
 * entirely. Each player's
 * round-by-round records (the detail file's player_stats) are stored as
 * player_stat_history, which the normaliser reads. Subscriber-only
 * SuperCoach fields are stripped defensively, although the public
 * endpoint does not return them.
 */

import {
  mkdir,
  readFile,
  readdir,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import process from "node:process";

import { ACTIVE_SEASON } from "../lib/season/seasonYear.ts";

function argValue(name) {
  const index = process.argv.indexOf(`--${name}`);
  return index === -1 ? undefined : process.argv[index + 1];
}

const seasonArg = argValue("season");
const FROM_LIST = process.argv.includes("--from-list");
const SEASON = seasonArg === undefined ? ACTIVE_SEASON : Number(seasonArg);

if (!Number.isInteger(SEASON) || SEASON < 2020 || SEASON > 2100) {
  console.error(`--season must be a season year such as 2027 (got "${seasonArg}").`);
  process.exit(1);
}

const PLAYERS_LIST_FILE = path.resolve(`data/${SEASON}/players-list.json`);

const PLAYER_DETAILS_DIRECTORY = path.resolve(
  `data/${SEASON}/player-details`,
);

const OUTPUT_FILE = path.resolve(
  `data/${SEASON}/players-complete.json`,
);

const REPORT_FILE = path.resolve(
  `data/${SEASON}/players-complete-report.json`,
);

/** Subscriber-only fields that must never be stored. */
const SUBSCRIBER_FIELDS = [
  "be1", "be2", "be3",
  "pp1", "pp2", "pp3",
  "ppc1", "ppc2", "ppc3", "ppcs",
  "ppts", "ppts1", "ppts2", "ppts3",
  "pmin", "pmax", "prange",
  "bp1", "bp2", "bp3",
  "pavg3", "own", "ccow",
];

async function readJson(filePath) {
  const contents = await readFile(filePath, "utf8");

  try {
    return JSON.parse(contents);
  } catch (error) {
    throw new Error(
      `Could not parse ${filePath}: ${error.message}`,
    );
  }
}

function stripSubscriberFields(record) {
  const clean = { ...record };

  for (const field of SUBSCRIBER_FIELDS) {
    delete clean[field];
  }

  return clean;
}

/** Ids from data/{season}/players-list.json, or null when there is no list. */
async function readListedPlayerIds() {
  let file;

  try {
    file = JSON.parse(await readFile(PLAYERS_LIST_FILE, "utf8"));
  } catch {
    return null;
  }

  if (!Array.isArray(file?.players)) {
    throw new Error(`${PLAYERS_LIST_FILE} has no players array.`);
  }

  return [...new Set(file.players.map((player) => player.id))]
    .filter((id) => Number.isInteger(id) && id > 0)
    .sort((a, b) => a - b);
}

/** Ids of the players already downloaded (e.g. 123.json -> 123). */
export async function readKnownPlayerIds(directory = PLAYER_DETAILS_DIRECTORY) {
  let fileNames;

  try {
    fileNames = await readdir(directory);
  } catch {
    return [];
  }

  return fileNames
    .filter((fileName) => /^\d+\.json$/.test(fileName))
    .map((fileName) => Number(fileName.replace(".json", "")))
    .filter((id) => Number.isInteger(id) && id > 0)
    .sort((a, b) => a - b);
}

function toCompletePlayer(detail) {
  const { player_stats: statHistory, ...rest } = stripSubscriberFields(detail);

  return {
    ...rest,
    positions: rest.positions ?? [],
    player_stat_history: (statHistory ?? []).map(stripSubscriberFields),
    player_match_stats: rest.player_match_stats ?? [],
    trades: rest.trades ?? [],
    notes: rest.notes ?? [],
    odds: rest.odds ?? [],
  };
}

async function main() {
  console.log("Building complete SuperCoach player dataset");
  console.log("-------------------------------------------");

  const listedIds = await readListedPlayerIds();
  const ids = listedIds ?? (await readKnownPlayerIds());

  console.log(`Season ${SEASON}; players from ${listedIds ? path.relative(process.cwd(), PLAYERS_LIST_FILE) : path.relative(process.cwd(), PLAYER_DETAILS_DIRECTORY)}`);

  let detailIds = ids;
  if (listedIds) {
    // List-first: details only add history, so missing ones are fine.
    const saved = new Set(FROM_LIST ? [] : await readKnownPlayerIds());
    detailIds = listedIds.filter((id) => saved.has(id));
    const missing = listedIds.length - detailIds.length;

    if (FROM_LIST) console.log("--from-list: detail files are not read.");
    if (missing > 0) {
      console.log(
        `${missing} of ${listedIds.length} listed player(s) have no detail file: build-players-normalised.ts builds them from the list alone.`,
      );
    }
    if (detailIds.length === 0) {
      // An empty dataset, so a stale one can't be used.
      await mkdir(path.dirname(OUTPUT_FILE), { recursive: true });
      await writeFile(OUTPUT_FILE, "[]\n", "utf8");
      console.log(`No detail files used: wrote an empty ${path.relative(process.cwd(), OUTPUT_FILE)}.`);
      return;
    }
  }

  if (detailIds.length === 0) {
    throw new Error(
      `No player detail files in ${PLAYER_DETAILS_DIRECTORY}. ` +
        "The player list is seeded from that folder, and there is no " +
        "public source for discovering players yet.",
    );
  }

  await mkdir(path.dirname(OUTPUT_FILE), { recursive: true });

  const completePlayers = [];
  const invalidDetails = [];

  for (const id of detailIds) {
    const detailFile = path.join(PLAYER_DETAILS_DIRECTORY, `${id}.json`);

    try {
      const detail = await readJson(detailFile);

      if (!detail || detail.id !== id) {
        throw new Error("The file does not hold this player's record.");
      }

      completePlayers.push(toCompletePlayer(detail));
    } catch (error) {
      invalidDetails.push({ id, error: error.message });
    }
  }

  const playersWithMatchHistory = completePlayers.filter(
    (player) => player.player_match_stats.length > 0,
  ).length;

  console.log("");
  console.log(`Detail files found:         ${detailIds.length}`);
  console.log(`Complete players:           ${completePlayers.length}`);
  console.log(`Players with match history: ${playersWithMatchHistory}`);
  console.log(`Invalid details:            ${invalidDetails.length}`);

  // A partial dataset would silently drop players, so stop without
  // touching the existing output files.
  if (invalidDetails.length > 0) {
    console.error("");
    console.error("Dataset NOT written: some player files are invalid.");

    for (const item of invalidDetails.slice(0, 20)) {
      console.error(`  ${item.id}: ${item.error}`);
    }

    console.error(
      SEASON === 2026
        ? "Run `npm run download:players -- --refresh` and try again."
        : `Run \`npm run new-season -- details --refresh --season ${SEASON}\` and try again.`,
    );

    process.exitCode = 1;
    return;
  }

  await writeFile(
    OUTPUT_FILE,
    `${JSON.stringify(completePlayers, null, 2)}\n`,
    "utf8",
  );

  const report = {
    season: SEASON,
    generatedAt: new Date().toISOString(),
    detailFilesFound: detailIds.length,
    listedPlayers: listedIds ? listedIds.length : null,
    completePlayers: completePlayers.length,
    playersWithMatchHistory,
    invalidDetails,
  };

  await writeFile(
    REPORT_FILE,
    `${JSON.stringify(report, null, 2)}\n`,
    "utf8",
  );

  console.log("");
  console.log("Dataset complete.");
  console.log(`Output: ${OUTPUT_FILE}`);
  console.log(`Report: ${REPORT_FILE}`);
}

// Only build when run directly (update-weekly imports readKnownPlayerIds).
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) {
  main().catch((error) => {
    console.error("");
    console.error("Dataset build failed:");
    console.error(error);

    process.exitCode = 1;
  });
}
