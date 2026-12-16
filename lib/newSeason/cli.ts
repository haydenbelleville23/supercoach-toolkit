/**
 * npm run new-season -- <command> [--season YYYY] [--dry-run] [options]
 *
 * The new-season data pipeline (see docs/new-season.md). Every command takes
 * --season (default: ACTIVE_SEASON) and --dry-run (print the URLs and
 * counts, make no request and write nothing).
 *
 *   probe                     at most 6 public requests; raw responses to scripts/output/ (gitignored)
 *   players [--force] [--file <path>] [--allow-path-year-mismatch]
 *                             the public player list (or a saved file) -> data/{season}/players-list.json,
 *                             diff and dated additions report; never writes under data/2026/
 *   inspect --file <path>     offline report on a saved player list (counts, field names, numbers only)
 *   details [--refresh]       per-player public details for the listed players (resumable, gitignored)
 *   fixtures [--validate-only] [--allow-warnings]
 *                             runs downloadFixtures.mjs, then validates, derives byes and reports
 *   snapshot --label launch|march|draft
 *                             every player's price and the pool total; never overwrites
 *   base-mn [--select launch-prices|price-changes] [--force]
 *                             estimates baseMN -> data/{season}/base-mn.json (no code is edited)
 *   status                    what exists for the season and the next command to run
 *
 * The players list path can be overridden with NEW_SEASON_PLAYERS_PATH
 * (lib/newSeason/playersPath.ts); a non-default source (that, or --file)
 * must pass content checks before anything is written.
 *
 * Network: public AFL SuperCoach endpoints only (lib/newSeason/http.ts).
 * Stops on 401, 403 or 429. Never scans or guesses player ids.
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

import { deriveSeasonPhase } from "@/lib/season/phase";
import { ACTIVE_SEASON } from "@/lib/season/seasonYear";
import { formatImportReport } from "@/lib/season/fixtureImport";

import {
  emptyBaseMnFile,
  estimateFromLaunchPrices,
  estimateFromPriceChanges,
  formatLaunchEstimate,
  formatPriceChanges,
  playersFromDetails,
  updateBaseMnFile,
  type BaseMnFile,
  type BaseMnMethod,
} from "./baseMn";
import { validateRawFixtures } from "./fixtures";
import { inspectList } from "./inspect";
import { activeAdapter } from "./listAdapter";
import {
  mismatchedYears,
  prepareRecords,
  priorFinalPrices,
  readListFile,
  resolveListFile,
  runContentChecks,
} from "./listSource";
import { PLAYERS_PATH_ENV, PlayersPathError, resolvePlayersSource, type PlayersSource } from "./playersPath";
import { CapError, createPublicClient, StopError, type FetchLike, type HttpResult } from "./http";
import {
  buildPlayersListFile,
  diffPlayersList,
  findAnomalies,
  formatDiff,
  fullName,
  listRecords,
  priorFromList,
  priorFromNormalised,
  type PlayersListFile,
  type PriorPlayer,
} from "./playersList";
import {
  buildSnapshot,
  listSnapshots,
  snapshotFileName,
  SNAPSHOT_LABELS,
  type SnapshotLabel,
} from "./snapshot";
import {
  fixtureRoundUrl,
  isoDate,
  normaliseFeedId,
  playerDetailUrl,
  seasonPaths,
  stripSubscriberFields,
  type SeasonPaths,
} from "./sources";

export const COMMANDS = ["probe", "players", "inspect", "details", "fixtures", "snapshot", "base-mn", "status"] as const;
export type Command = (typeof COMMANDS)[number];

/** Probe's whole budget, retries included. */
export const PROBE_MAX_REQUESTS = 6;
export const FIRST_ROUND = 0;
export const FINAL_ROUND = 24;

export interface Deps {
  root: string;
  fetch: FetchLike;
  sleep: (ms: number) => Promise<void>;
  now: () => Date;
  log: (line: string) => void;
  error: (line: string) => void;
  /** Runs scripts/downloadFixtures.mjs with these arguments; returns its exit code. */
  runFixtureDownloader: (args: string[]) => number;
  activeSeason?: number;
  /** NEW_SEASON_PLAYERS_PATH (undefined or empty: the default list path). */
  playersPath?: string;
}

export interface Options {
  command: Command;
  season: number;
  dryRun: boolean;
  force: boolean;
  refresh: boolean;
  validateOnly: boolean;
  allowWarnings: boolean;
  label: SnapshotLabel | null;
  select: BaseMnMethod | null;
  /** players/inspect: a saved list to read instead of requesting one. */
  file: string | null;
  allowPathYearMismatch: boolean;
}

export function parseOptions(argv: string[], activeSeason: number): Options | string {
  const [command, ...rest] = argv;
  if (!COMMANDS.includes(command as Command)) {
    return `Usage: npm run new-season -- <${COMMANDS.join("|")}> [--season YYYY] [--dry-run]`;
  }

  const value = (name: string) => {
    const i = rest.indexOf(`--${name}`);
    return i === -1 ? undefined : rest[i + 1];
  };

  const seasonText = value("season");
  const season = seasonText === undefined ? activeSeason : Number(seasonText);
  if (!Number.isInteger(season) || season < 2020 || season > 2100) {
    return `--season must be a season year such as 2027 (got "${seasonText}").`;
  }

  const label = value("label") ?? null;
  if (label !== null && !SNAPSHOT_LABELS.includes(label as SnapshotLabel)) {
    return `--label must be one of ${SNAPSHOT_LABELS.join(", ")} (got "${label}").`;
  }
  if (command === "snapshot" && label === null) {
    return `snapshot needs --label ${SNAPSHOT_LABELS.join("|")}.`;
  }

  const file = value("file") ?? null;
  if (rest.includes("--file") && (file === null || file.startsWith("--"))) return "--file needs a path.";
  if (command === "inspect" && file === null) return "inspect needs --file <path> (a saved player list).";
  if (file !== null && command !== "players" && command !== "inspect") return "--file is only for players and inspect.";

  const select = value("select") ?? null;
  if (select !== null && select !== "launch-prices" && select !== "price-changes") {
    return `--select must be launch-prices or price-changes (got "${select}").`;
  }

  return {
    command: command as Command,
    season,
    dryRun: rest.includes("--dry-run"),
    force: rest.includes("--force"),
    refresh: rest.includes("--refresh"),
    validateOnly: rest.includes("--validate-only"),
    allowWarnings: rest.includes("--allow-warnings"),
    label: label as SnapshotLabel | null,
    select: select as BaseMnMethod | null,
    file,
    allowPathYearMismatch: rest.includes("--allow-path-year-mismatch"),
  };
}

// ---------------------------------------------------------------------------
// Files
// ---------------------------------------------------------------------------

function readJson<T>(file: string): T | null {
  if (!existsSync(file)) return null;
  return JSON.parse(readFileSync(file, "utf8")) as T;
}

function writeJson(file: string, value: unknown): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

/** A dated file name in dir that doesn't replace an existing file. */
function freshName(dir: string, stem: string): string {
  for (let n = 1; ; n += 1) {
    const name = n === 1 ? `${stem}.json` : `${stem}-${n}.json`;
    if (!existsSync(path.join(dir, name))) return name;
  }
}

/** Last season's players by feed_id: its normalised players, else its saved list. */
export function loadPriorSeason(root: string, season: number): { season: number; players: Map<string, PriorPlayer> } {
  const prior = seasonPaths(root, season - 1);
  const normalised = readJson<unknown[]>(prior.playersNormalised);
  if (Array.isArray(normalised)) return { season: season - 1, players: priorFromNormalised(normalised) };
  const list = readJson<PlayersListFile>(prior.playersList);
  return { season: season - 1, players: list ? priorFromList(list) : new Map() };
}

function readDetails(paths: SeasonPaths, ids: Iterable<number>): Map<number, unknown> {
  const details = new Map<number, unknown>();
  for (const id of ids) {
    const file = path.join(paths.details, `${id}.json`);
    if (existsSync(file)) details.set(id, JSON.parse(readFileSync(file, "utf8")));
  }
  return details;
}

function countDetailFiles(paths: SeasonPaths): number {
  if (!existsSync(paths.details)) return 0;
  return readdirSync(paths.details).filter((name) => /^\d+\.json$/.test(name)).length;
}

function fieldNames(records: unknown[], sample = 50): string[] {
  const names = new Set<string>();
  for (const record of records.slice(0, sample)) {
    if (record && typeof record === "object") for (const key of Object.keys(record)) names.add(key);
  }
  return [...names].sort();
}

/** The players-list source, or null after reporting the broken rule. */
function playersSource(o: Options, deps: Deps): PlayersSource | null {
  try {
    return resolvePlayersSource(o.season, deps.playersPath);
  } catch (error) {
    if (error instanceof PlayersPathError) {
      deps.error(error.message);
      return null;
    }
    throw error;
  }
}

/** Last season's feed_ids and final prices, for the content checks and inspect. */
function priorData(root: string, season: number) {
  const prior = loadPriorSeason(root, season);
  const normalised = readJson<unknown[]>(seasonPaths(root, season - 1).playersNormalised);
  return {
    season: prior.season,
    feedIds: prior.players.size > 0 ? new Set(prior.players.keys()) : null,
    finalPrices: priorFinalPrices(normalised),
  };
}

function reportStop(deps: Deps, error: unknown, progress: string): number {
  if (error instanceof StopError) {
    deps.error(`Stopped: ${error.message}. ${progress} Don't retry or work around this.`);
    return 1;
  }
  if (error instanceof CapError) {
    deps.error(`Stopped: ${error.message} ${progress}`);
    return 1;
  }
  throw error;
}

// ---------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------

async function probe(o: Options, deps: Deps, paths: SeasonPaths): Promise<number> {
  const prior = loadPriorSeason(deps.root, o.season);
  const source = playersSource(o, deps);
  if (!source) return 2;
  const listUrl = source.url;
  const fixtureUrl = fixtureRoundUrl(o.season, 1);

  if (o.dryRun) {
    deps.log(`Dry run: probe for ${o.season} (no requests made). Budget: at most ${PROBE_MAX_REQUESTS} requests, retries included.`);
    deps.log(`Players list path: ${source.pathTemplate}${source.overridden ? ` (from ${PLAYERS_PATH_ENV})` : " (default)"}`);
    deps.log(`  1. ${listUrl}`);
    deps.log(`  2. ${playerDetailUrl(o.season, 0).replace("/players/0?", "/players/{id}?")}  (one player linked to ${prior.season} by feed_id; ${prior.players.size} ${prior.season} players to link to)`);
    deps.log(`  3. ${fixtureUrl}`);
    deps.log(`Would save raw responses to ${path.relative(deps.root, paths.probeDir)} (gitignored).`);
    return 0;
  }

  const client = createPublicClient({ fetch: deps.fetch, sleep: deps.sleep, maxRequests: PROBE_MAX_REQUESTS });
  const stamp = deps.now().toISOString().replace(/[:.]/g, "-");
  const outDir = path.join(paths.probeDir, `probe-${stamp}`);
  const summary: Record<string, unknown> = { season: o.season, at: deps.now().toISOString() };
  const removed = new Set<string>();
  const save = (name: string, data: unknown) => writeJson(path.join(outDir, name), stripSubscriberFields(data, removed));

  deps.log(`Probe: ${o.season} (at most ${PROBE_MAX_REQUESTS} public requests)`);

  // A step that fails (after its retries) is recorded and the probe goes on;
  // 401/403/429 and the request cap stop everything.
  let failedSteps = 0;
  async function step(name: string, url: string): Promise<HttpResult | null> {
    try {
      return await client.getJson(url);
    } catch (error) {
      if (error instanceof StopError || error instanceof CapError) throw error;
      failedSteps += 1;
      summary[name] = { url, error: error instanceof Error ? error.message : String(error) };
      deps.error(`  ${name}: failed (${error instanceof Error ? error.message : String(error)})`);
      return null;
    }
  }

  try {
    // 1. The player list.
    const list = await step("list", listUrl);
    if (list) save("players-list.json", list.data);
    const records = list ? listRecords(list.data) : null;
    const ids = (records ?? []).map((r) => (r as { id?: unknown })?.id).filter((id): id is number => typeof id === "number");
    const linked = (records ?? [])
      .map((r) => ({ id: (r as { id?: unknown }).id as number, feedId: normaliseFeedId((r as { feed_id?: unknown }).feed_id) }))
      .filter((r) => typeof r.id === "number" && r.feedId !== null && prior.players.has(r.feedId));
    const sameId = linked.filter((r) => prior.players.get(r.feedId as string)?.id === r.id).length;
    const fields = fieldNames(records ?? []);

    if (list) summary.list = { url: listUrl, status: list.status, isArray: records !== null, count: records?.length ?? 0, fields };
    summary.ids = {
      uniqueIds: new Set(ids).size,
      linkedToPrior: linked.length,
      sameIdAsPrior: sameId,
      verdict:
        linked.length === 0
          ? `no player links to ${prior.season} by feed_id`
          : sameId / linked.length > 0.9
            ? `ids are mostly the same as ${prior.season}`
            : `ids are mostly new (${sameId} of ${linked.length} linked players keep their ${prior.season} id): link by feed_id`,
    };
    summary.listHas = {
      price: fields.includes("price"),
      team: fields.includes("team"),
      positions: fields.includes("positions"),
      previousTotals: ["previous_games", "previous_average", "previous_total"].every((f) => fields.includes(f)),
      feedId: fields.includes("feed_id"),
    };
    if (list) deps.log(`  list: HTTP ${list.status}, ${records ? `${records.length} players` : "not a list"}`);

    // 2. One player we can link to last season.
    const pick = linked[0];
    if (pick) {
      const url = playerDetailUrl(o.season, pick.id);
      const detail = await step("detail", url);
      if (detail) save(`player-${pick.id}.json`, detail.data);
      const d = (detail?.data ?? {}) as Record<string, unknown>;
      const stats = Array.isArray(d.player_stats) ? (d.player_stats as Record<string, unknown>[]) : [];
      const round0 = stats.find((s) => s.round === 0);
      if (detail) summary.detail = {
        url,
        status: detail.status,
        id: pick.id,
        priorId: prior.players.get(pick.feedId as string)?.id ?? null,
        fields: Object.keys(d).sort(),
        playerStatsRounds: stats.map((s) => s.round),
        startingPrice: typeof round0?.price === "number" ? round0.price : null,
        team: d.team ?? null,
        positions: d.positions ?? null,
        previousTotals: { games: d.previous_games ?? null, average: d.previous_average ?? null, total: d.previous_total ?? null },
      };
      if (detail) deps.log(`  detail ${pick.id}: HTTP ${detail.status}, starting price ${typeof round0?.price === "number" ? round0.price : "not present"}`);
    } else {
      summary.detail = { skipped: `no listed player links to ${prior.season} by feed_id` };
      deps.log(`  detail: skipped (no listed player links to ${prior.season})`);
    }

    // 3. One fixture round.
    const fixture = await step("fixture", fixtureUrl);
    if (fixture) save("fixture-round-1.json", fixture.data);
    if (fixture) summary.fixture = {
      url: fixtureUrl,
      status: fixture.status,
      games: Array.isArray(fixture.data) ? fixture.data.length : 0,
      fields: Array.isArray(fixture.data) ? fieldNames(fixture.data, 1) : [],
    };
    if (fixture) deps.log(`  fixture round 1: HTTP ${fixture.status}, ${Array.isArray(fixture.data) ? fixture.data.length : 0} games`);
  } catch (error) {
    summary.stopped = error instanceof Error ? error.message : String(error);
    summary.requests = client.log;
    summary.subscriberFieldsRemoved = [...removed];
    writeJson(path.join(outDir, "summary.json"), summary);
    return reportStop(deps, error, `${client.requestCount} request(s) made; partial results in ${path.relative(deps.root, outDir)}.`);
  }

  summary.requests = client.log;
  summary.subscriberFieldsRemoved = [...removed];
  writeJson(path.join(outDir, "summary.json"), summary);

  deps.log("");
  deps.log(JSON.stringify({ list: summary.list, ids: summary.ids, listHas: summary.listHas, detail: summary.detail, fixture: summary.fixture }, null, 2));
  if (removed.size > 0) deps.log(`Subscriber-only fields were present and NOT saved: ${[...removed].join(", ")}.`);
  deps.log(`Requests made: ${client.requestCount} (cap ${PROBE_MAX_REQUESTS}). Saved to ${path.relative(deps.root, outDir)}. Nothing else was changed.`);
  return failedSteps > 0 ? 1 : 0;
}

async function players(o: Options, deps: Deps, paths: SeasonPaths): Promise<number> {
  // 2026's files are final: this command never writes under data/2026/.
  if (path.resolve(paths.dir) === path.resolve(deps.root, "data", "2026")) {
    deps.error("The players command never writes under data/2026/. Nothing was written.");
    return 1;
  }

  const previous = readJson<PlayersListFile>(paths.playersList);

  // Where the list comes from: a saved file (no request), or the URL.
  let source: PlayersSource | null = null;
  let filePath: string | null = null;
  if (o.file !== null) {
    try {
      filePath = resolveListFile(deps.root, o.file);
    } catch (error) {
      deps.error(`${error instanceof Error ? error.message : String(error)} Nothing was written.`);
      return 1;
    }
  } else {
    source = playersSource(o, deps);
    if (!source) return 2;
  }
  const nonDefault = filePath !== null || (source?.overridden ?? false);
  const sourceLabel = filePath !== null ? `file:${path.relative(deps.root, filePath).replaceAll("\\", "/")}` : (source as PlayersSource).url;

  if (o.dryRun) {
    deps.log(
      filePath !== null
        ? `Dry run: no request; would read ${sourceLabel}.`
        : `Dry run: 1 request (none made): ${sourceLabel}${source?.overridden ? ` (path from ${PLAYERS_PATH_ENV})` : ""}`,
    );
    deps.log(`Saved list: ${previous ? `${previous.count} players (${previous.fetchedAt})` : "none yet"}.`);
    if (nonDefault) deps.log("A non-default source: the content checks must pass before anything is written.");
    deps.log(`Would write ${path.relative(deps.root, paths.playersList)} and a dated report in ${path.relative(deps.root, paths.additionsDir)}.`);
    return 0;
  }

  let data: unknown;
  if (filePath !== null) {
    try {
      data = readListFile(filePath);
    } catch (error) {
      deps.error(`${error instanceof Error ? error.message : String(error)} Nothing was written.`);
      return 1;
    }
  } else {
    const client = createPublicClient({ fetch: deps.fetch, sleep: deps.sleep });
    try {
      data = (await client.getJson((source as PlayersSource).url)).data;
    } catch (error) {
      return reportStop(deps, error, "Nothing was written.");
    }
  }

  // A year in the path or file that isn't --season needs saying so.
  const years = mismatchedYears({
    season: o.season,
    pathText: filePath !== null ? path.relative(deps.root, filePath) : (source as PlayersSource).pathTemplate,
    fileData: filePath !== null ? data : undefined,
  });
  if (years.length > 0) {
    const where = filePath !== null ? "The file" : "The configured path";
    if (!o.allowPathYearMismatch) {
      deps.error(
        `${where} mentions ${years.join(", ")}, not ${o.season}. If that's expected (e.g. a soft-launch path), re-run with --allow-path-year-mismatch; the content checks still decide. Nothing was written.`,
      );
      return 1;
    }
    deps.log(`--allow-path-year-mismatch: ${where.toLowerCase()} mentions ${years.join(", ")}; the content checks decide.`);
  }

  const shape = prepareRecords(data, activeAdapter());
  // The default list is always a top-level array; other sources may hold it under a key.
  const records = shape.kind === "array" || (nonDefault && shape.kind === "object") ? shape.records : null;
  if (records === null) {
    deps.error(
      nonDefault
        ? "The source doesn't hold a list of players (run inspect on it to see why). Nothing was written."
        : "The players endpoint didn't return a list (it may not be open for this season yet). Nothing was written.",
    );
    return 1;
  }

  const now = deps.now();
  const { file, rejected } = buildPlayersListFile(records, { season: o.season, fetchedAt: now.toISOString(), source: sourceLabel });
  const prior = loadPriorSeason(deps.root, o.season);
  const diff = diffPlayersList(file, previous, prior.players, prior.season);
  const anomalies = findAnomalies(records, file, previous, rejected);

  for (const line of formatDiff(diff)) deps.log(line);

  // Every non-default source must pass the content checks (no override).
  let checks: ReturnType<typeof runContentChecks> = [];
  if (nonDefault) {
    const priorInfo = priorData(deps.root, o.season);
    checks = runContentChecks({
      file,
      priorSeason: priorInfo.season,
      priorFeedIds: priorInfo.feedIds,
      priorPrices: priorInfo.finalPrices,
    });
    deps.log("Content checks (a non-default source):");
    for (const check of checks) deps.log(`  ${check.ok ? "PASS" : "FAIL"} ${check.name}: ${check.detail}`);
    const failed = checks.filter((check) => !check.ok);
    if (failed.length > 0) {
      deps.error(`Refusing to write players-list.json: ${failed.length} content check(s) failed (${failed.map((c) => c.name).join("; ")}).`);
      return 1;
    }
  }

  if (anomalies.length > 0) {
    for (const anomaly of anomalies) deps.error(`ANOMALY: ${anomaly}`);
    if (!o.force) {
      deps.error("Refusing to write players-list.json (re-run with --force once you've checked).");
      return 1;
    }
    deps.log("--force: writing despite the anomalies above.");
  }

  writeJson(paths.playersList, file);
  const reportName = freshName(paths.additionsDir, `${isoDate(now)}-players`);
  writeJson(path.join(paths.additionsDir, reportName), {
    version: 1,
    season: o.season,
    at: now.toISOString(),
    source: sourceLabel,
    anomalies,
    forced: anomalies.length > 0,
    contentChecks: checks,
    ...diff,
  });
  deps.log(`Wrote ${path.relative(deps.root, paths.playersList)} (${file.count} players) and ${path.relative(deps.root, path.join(paths.additionsDir, reportName))}.`);
  return 0;
}

/** Offline: what a saved list holds (counts, field names and numbers only). */
function inspect(o: Options, deps: Deps): number {
  let data: unknown;
  try {
    data = readListFile(resolveListFile(deps.root, o.file as string));
  } catch (error) {
    deps.error(error instanceof Error ? error.message : String(error));
    return 1;
  }

  const prior = priorData(deps.root, o.season);
  const result = inspectList({
    data,
    season: o.season,
    priorSeason: prior.season,
    priorFeedIds: prior.feedIds,
    adapter: activeAdapter(),
  });
  for (const line of result.lines) deps.log(line);
  return 0;
}

async function details(o: Options, deps: Deps, paths: SeasonPaths): Promise<number> {
  const list = readJson<PlayersListFile>(paths.playersList);
  if (!list) {
    deps.error(`No ${path.relative(deps.root, paths.playersList)}: run "players" first. Player ids are never guessed.`);
    return 1;
  }

  const todo = list.players.filter((p) => o.refresh || !existsSync(path.join(paths.details, `${p.id}.json`)));
  const skipped = list.players.length - todo.length;

  if (o.dryRun) {
    deps.log(`Dry run: ${todo.length} request(s) (none made); ${skipped} already saved${o.refresh ? "" : " (use --refresh to re-download)"}.`);
    for (const p of todo.slice(0, 5)) deps.log(`  ${playerDetailUrl(o.season, p.id)}`);
    if (todo.length > 5) deps.log(`  ... and ${todo.length - 5} more (about ${Math.ceil((todo.length * 0.25) / 60)} min at 250ms apart)`);
    return 0;
  }

  const client = createPublicClient({ fetch: deps.fetch, sleep: deps.sleep });
  const failures: { id: number; name: string; error: string }[] = [];
  let saved = 0;
  mkdirSync(paths.details, { recursive: true });

  for (let i = 0; i < todo.length; i += 1) {
    const p = todo[i];
    try {
      const result = await client.getJson(playerDetailUrl(o.season, p.id));
      if (result.status === 404 || result.data === null || typeof result.data !== "object") {
        failures.push({ id: p.id, name: fullName(p), error: result.status === 404 ? "HTTP 404" : "not a player object" });
        continue;
      }
      writeJson(path.join(paths.details, `${p.id}.json`), stripSubscriberFields(result.data));
      saved += 1;
      if ((i + 1) % 50 === 0) deps.log(`  ${i + 1}/${todo.length}`);
    } catch (error) {
      if (error instanceof StopError || error instanceof CapError) {
        writeJson(paths.detailFailures, failures);
        return reportStop(deps, error, `Saved ${saved} of ${todo.length} this run; re-run "details" later to resume.`);
      }
      failures.push({ id: p.id, name: fullName(p), error: error instanceof Error ? error.message : String(error) });
    }
  }

  writeJson(paths.detailFailures, failures);
  deps.log(`Details: ${saved} saved, ${skipped} already saved, ${failures.length} failed (${client.requestCount} requests).`);
  return failures.length > 0 ? 1 : 0;
}

function fixtures(o: Options, deps: Deps, paths: SeasonPaths): number {
  if (!o.validateOnly) {
    const args = ["--season", String(o.season), ...(o.dryRun ? ["--dry-run"] : [])];
    const before = existsSync(paths.fixtures) ? readFileSync(paths.fixtures, "utf8") : null;
    const code = deps.runFixtureDownloader(args);
    if (o.dryRun) return code;
    if (code !== 0 && (!existsSync(paths.fixtures) || readFileSync(paths.fixtures, "utf8") === before)) {
      deps.error("The fixture download didn't complete; nothing new to validate.");
      return code;
    }

    const result = validate();
    if (result !== 0) {
      // Keep the rejected download for inspection, and put the previous file back.
      const rejected = path.join(paths.probeDir, `fixtures-rejected-${deps.now().toISOString().replace(/[:.]/g, "-")}.json`);
      writeJson(rejected, JSON.parse(readFileSync(paths.fixtures, "utf8")));
      if (before === null) rmSync(paths.fixtures);
      else writeFileSync(paths.fixtures, before, "utf8");
      deps.error(`The download failed validation: ${before === null ? "removed it" : "the previous file was put back"}. Rejected copy: ${path.relative(deps.root, rejected)}. The CSV importer (npm run import:fixtures) is the fallback.`);
    }
    return result || code;
  }

  if (!existsSync(paths.fixtures)) {
    deps.error(`No ${path.relative(deps.root, paths.fixtures)} to validate.`);
    return 1;
  }
  return validate();

  function validate(): number {
    const raw = JSON.parse(readFileSync(paths.fixtures, "utf8"));
    const report = validateRawFixtures(raw, { season: o.season, firstRound: FIRST_ROUND, finalRound: FINAL_ROUND });
    deps.log(formatImportReport(report));
    if (report.errors.length > 0) return 1;
    if (report.warnings.length > 0 && !o.allowWarnings) {
      deps.error("Warnings above: re-run with --allow-warnings once checked.");
      return 1;
    }
    deps.log(`Fixtures OK: ${report.games.length} games in ${report.rounds.length} rounds.`);
    return 0;
  }
}

function snapshot(o: Options, deps: Deps, paths: SeasonPaths): number {
  const list = readJson<PlayersListFile>(paths.playersList);
  if (!list) {
    deps.error(`No ${path.relative(deps.root, paths.playersList)}: run "players" (and "details") first.`);
    return 1;
  }

  const history = listSnapshots(paths.snapshotsDir);
  const previous = history.at(-1) ?? null;
  const now = deps.now();
  const date = isoDate(now);
  const file = buildSnapshot({
    season: o.season,
    label: o.label as SnapshotLabel,
    now,
    date,
    list,
    details: readDetails(paths, list.players.map((p) => p.id)),
    previous,
  });
  const name = snapshotFileName(paths.snapshotsDir, date, o.label as SnapshotLabel);

  deps.log(`Snapshot ${name}: ${file.playerCount} priced players, pool total $${file.poolTotal.toLocaleString("en-AU")} (prices from ${file.priceSource}).`);
  deps.log(`New since ${previous ? previous.name : "(no earlier snapshot)"}: ${file.newSincePrevious.length}.`);
  if (file.withoutPrice.length > 0) deps.log(`Listed but without a price: ${file.withoutPrice.length} (run "details" for them).`);

  if (o.dryRun) {
    deps.log("Dry run: nothing written.");
    return 0;
  }
  writeJson(path.join(paths.snapshotsDir, name), file);
  deps.log(`Wrote ${path.relative(deps.root, path.join(paths.snapshotsDir, name))} (${history.length} earlier snapshot(s) kept).`);
  return 0;
}

function baseMn(o: Options, deps: Deps, paths: SeasonPaths): number {
  const existing = readJson<BaseMnFile>(paths.baseMn) ?? emptyBaseMnFile(o.season);
  if (existing.selected === "backtest" && !o.force) {
    deps.error(`${path.relative(deps.root, paths.baseMn)} holds a backtested value (${existing.baseMagicNumber}); not replaced without --force.`);
    return 1;
  }

  const list = readJson<PlayersListFile>(paths.playersList);
  const prior = loadPriorSeason(deps.root, o.season);
  const launchSnapshot = [...listSnapshots(paths.snapshotsDir)].reverse().find((s) => s.file.label === "launch") ?? null;

  const launch =
    launchSnapshot && list
      ? estimateFromLaunchPrices({
          snapshotName: launchSnapshot.name,
          snapshot: launchSnapshot.file,
          list: new Map(list.players.map((p) => [p.id, p])),
          prior: prior.players,
        })
      : null;

  // Method 2: our normalised data when it exists, else the raw details.
  const normalised = readJson<unknown[]>(paths.playersNormalised);
  const histories = Array.isArray(normalised)
    ? { players: normalised as Parameters<typeof estimateFromPriceChanges>[0], source: path.relative(deps.root, paths.playersNormalised) }
    : list
      ? { players: playersFromDetails(readDetails(paths, list.players.map((p) => p.id))), source: path.relative(deps.root, paths.details) }
      : null;
  const lastRound = histories
    ? Math.max(0, ...histories.players.flatMap((p) => (p.history ?? []).map((h) => h.round)))
    : 0;
  const changes = histories && lastRound >= 1 ? estimateFromPriceChanges(histories.players, { lastRound, source: histories.source }) : null;

  if (launch) for (const line of formatLaunchEstimate(launch)) deps.log(line);
  else deps.log(`Launch prices: no estimate (${launchSnapshot ? "no player qualified" : 'no "launch" snapshot yet'}).`);
  if (changes) for (const line of formatPriceChanges(changes)) deps.log(line);
  else deps.log("Price changes: not enough rounds of price changes yet (needs three scores per player).");

  const result = updateBaseMnFile(existing, { launch, changes, select: o.select, now: deps.now() });
  if ("error" in result) {
    deps.error(result.error);
    return 1;
  }
  if (result.file.difference !== undefined) {
    deps.log(`Difference (price changes - launch prices): ${result.file.difference >= 0 ? "+" : ""}${result.file.difference}`);
  }
  deps.log(`Selected: ${result.file.selected} = ${result.file.baseMagicNumber}`);

  if (o.dryRun) {
    deps.log("Dry run: nothing written.");
    return 0;
  }
  writeJson(paths.baseMn, result.file);
  deps.log(`Wrote ${path.relative(deps.root, paths.baseMn)}. The engine reads it per season; no code constant was changed.`);
  return 0;
}

function status(o: Options, deps: Deps, paths: SeasonPaths, activeSeason: number): number {
  const list = readJson<PlayersListFile>(paths.playersList);
  const detailCount = countDetailFiles(paths);
  const failures = readJson<unknown[]>(paths.detailFailures) ?? [];
  const fixturesFile = readJson<{ rounds?: { round: number; response: Record<string, unknown>[] }[] }>(paths.fixtures);
  const snapshots = listSnapshots(paths.snapshotsDir);
  const base = readJson<BaseMnFile>(paths.baseMn);
  const probes = existsSync(paths.probeDir) ? readdirSync(paths.probeDir).filter((n) => n.startsWith("probe-")) : [];
  const additions = existsSync(paths.additionsDir) ? readdirSync(paths.additionsDir).length : 0;

  const rounds = fixturesFile?.rounds ?? [];
  const games = rounds.flatMap((r) => r.response);
  const completed = rounds
    .filter((r) => r.response.length > 0 && r.response.every((g) => g.team1_score != null && g.team2_score != null))
    .map((r) => r.round);
  let completedRound = FIRST_ROUND - 1;
  for (const r of [...rounds].sort((a, b) => a.round - b.round)) {
    if (completed.includes(r.round)) completedRound = r.round;
    else if (r.response.length > 0) break;
  }
  const phase = deriveSeasonPhase({
    completedRound,
    firstRound: FIRST_ROUND,
    lastFixtureRound: rounds.length > 0 ? Math.max(...rounds.filter((r) => r.response.length > 0).map((r) => r.round)) : null,
  });

  const latest = snapshots.at(-1);
  const hasLaunch = snapshots.some((s) => s.file.label === "launch");
  const missingDetails = list ? list.players.filter((p) => !existsSync(path.join(paths.details, `${p.id}.json`))).length : 0;

  deps.log(`Season ${o.season}${o.season === activeSeason ? " (the active season)" : ` (ACTIVE_SEASON is ${activeSeason})`}`);
  deps.log(`  probe runs:      ${probes.length}${probes.length ? ` (latest ${probes.sort().at(-1)})` : ""}`);
  deps.log(`  players list:    ${list ? `${list.count} players, fetched ${list.fetchedAt}` : "none"}`);
  deps.log(`  additions:       ${additions} report(s)`);
  deps.log(`  details:         ${detailCount} file(s)${list ? `, ${missingDetails} listed player(s) missing` : ""}, ${failures.length} failure(s) last run`);
  deps.log(`  fixtures:        ${fixturesFile ? `${games.length} games in ${rounds.filter((r) => r.response.length > 0).length} rounds` : "none"}`);
  deps.log(`  snapshots:       ${snapshots.length}${latest ? ` (latest ${latest.name}: ${latest.file.playerCount} players, pool $${latest.file.poolTotal.toLocaleString("en-AU")})` : ""}`);
  deps.log(`  base-mn:         ${base?.baseMagicNumber != null ? `${base.baseMagicNumber} (${base.selected})` : "not set"}`);
  deps.log(`  normalised data: ${existsSync(paths.playersNormalised) ? "yes" : "no"}`);
  deps.log(`  phase:           ${phase}${completedRound >= FIRST_ROUND ? ` (completed to Round ${completedRound})` : ""}`);

  const next =
    probes.length === 0
      ? `npm run new-season -- probe --season ${o.season}`
      : !list
        ? `npm run new-season -- players --season ${o.season}`
        : missingDetails > 0
          ? `npm run new-season -- details --season ${o.season}`
          : !fixturesFile
            ? `npm run new-season -- fixtures --season ${o.season}`
            : !hasLaunch
              ? `npm run new-season -- snapshot --label launch --season ${o.season}`
              : base?.baseMagicNumber == null
                ? `npm run new-season -- base-mn --season ${o.season}`
                : o.season !== activeSeason
                  ? `Review, then set ACTIVE_SEASON to ${o.season} (docs/new-season.md, "Launch day")`
                  : `For the March additions or the draft: players, details, then snapshot --label march|draft`;
  deps.log(`Next: ${next}`);
  return 0;
}

export async function runNewSeason(argv: string[], deps: Deps): Promise<number> {
  const activeSeason = deps.activeSeason ?? ACTIVE_SEASON;
  const options = parseOptions(argv, activeSeason);
  if (typeof options === "string") {
    deps.error(options);
    return 2;
  }

  const paths = seasonPaths(deps.root, options.season);
  switch (options.command) {
    case "probe":
      return probe(options, deps, paths);
    case "players":
      return players(options, deps, paths);
    case "inspect":
      return inspect(options, deps);
    case "details":
      return details(options, deps, paths);
    case "fixtures":
      return fixtures(options, deps, paths);
    case "snapshot":
      return snapshot(options, deps, paths);
    case "base-mn":
      return baseMn(options, deps, paths);
    case "status":
      return status(options, deps, paths, activeSeason);
  }
}

/** The real dependencies, for scripts/new-season.ts. */
export function realDeps(root: string): Deps {
  return {
    root,
    fetch: (url, init) => globalThis.fetch(url, init),
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    now: () => new Date(),
    log: (line) => console.log(line),
    error: (line) => console.error(line),
    playersPath: process.env[PLAYERS_PATH_ENV],
    runFixtureDownloader: (args) =>
      spawnSync(process.execPath, ["--no-warnings", "scripts/downloadFixtures.mjs", ...args], { cwd: root, stdio: "inherit" }).status ?? 1,
  };
}


