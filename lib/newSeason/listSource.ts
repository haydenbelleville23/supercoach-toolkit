/**
 * Reading a player list from a local file (--file), finding the records in
 * a response of any shape, and the content checks every non-default source
 * must pass before data/{season}/players-list.json is written.
 *
 * No network: a file saved by hand from the browser is read here, with the
 * same subscriber-field stripping and allow-listed extraction as a fetched
 * list (playersList.ts).
 */
import { existsSync, readFileSync, realpathSync } from "node:fs";
import path from "node:path";

import type { ListEntry, PlayersListFile } from "./playersList";
import { normaliseFeedId, stripSubscriberFields } from "./sources";
import { yearsIn } from "./playersPath";

// ---------------------------------------------------------------------------
// The file
// ---------------------------------------------------------------------------

/** Folders a --file may be in (relative to the project root): both hold local or gitignored data. */
export const ALLOWED_FILE_DIRS = ["scripts/output", "data"] as const;

/**
 * The file's real path, when it is inside scripts/output/ or data/ of this
 * project (absolute or relative paths; links are followed first). Throws a
 * plain-language error otherwise.
 */
export function resolveListFile(root: string, fileArg: string): string {
  const candidate = path.resolve(root, fileArg);
  if (!existsSync(candidate)) throw new Error(`No such file: ${fileArg}`);

  const real = realpathSync(candidate);
  const realRoot = realpathSync(root);
  const inside = ALLOWED_FILE_DIRS.some((dir) => {
    const relative = path.relative(path.join(realRoot, dir), real);
    return relative !== "" && !relative.startsWith("..") && !path.isAbsolute(relative);
  });
  if (!inside) {
    throw new Error(
      `--file must be inside this project's ${ALLOWED_FILE_DIRS.map((d) => `${d}/`).join(" or ")} (got ${fileArg}).`,
    );
  }
  return real;
}

export function readListFile(file: string): unknown {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    throw new Error(`${path.basename(file)} isn't valid JSON.`);
  }
}

// ---------------------------------------------------------------------------
// Where the records are
// ---------------------------------------------------------------------------

export type ListShape =
  | { kind: "array"; records: unknown[] }
  | { kind: "object"; key: string; records: unknown[] }
  | { kind: "unknown"; detail: string };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * A top-level array of records (the 2025/2026 shape), or an object with one
 * key holding them (the array with the most object entries). Anything else
 * is "unknown", with what was found.
 */
export function locateRecords(data: unknown): ListShape {
  if (Array.isArray(data)) return { kind: "array", records: data };

  if (isRecord(data)) {
    const arrays = Object.entries(data)
      .filter(([, value]) => Array.isArray(value))
      .map(([key, value]) => ({ key, records: value as unknown[], objects: (value as unknown[]).filter(isRecord).length }))
      .filter((entry) => entry.objects > 0)
      .sort((a, b) => b.objects - a.objects);
    if (arrays.length > 0) return { kind: "object", key: arrays[0].key, records: arrays[0].records };
    return {
      kind: "unknown",
      detail: `an object with keys ${Object.keys(data).sort().join(", ") || "(none)"}, none holding a list of records`,
    };
  }

  return { kind: "unknown", detail: data === null ? "null" : `a ${typeof data}` };
}

/**
 * The records ready for buildPlayersListFile: subscriber fields stripped,
 * located, then (only when enabled) adapted and stripped again.
 */
export function prepareRecords(
  data: unknown,
  adapter: ((raw: unknown) => Record<string, unknown>) | null,
  removed: Set<string> = new Set(),
): ListShape {
  const shape = locateRecords(stripSubscriberFields(data, removed));
  if (shape.kind === "unknown" || !adapter) return shape;
  return { ...shape, records: shape.records.map((record) => stripSubscriberFields(adapter(record), removed)) };
}

// ---------------------------------------------------------------------------
// Year mismatch
// ---------------------------------------------------------------------------

/**
 * Years that differ from the season: in a URL path (the {season} placeholder
 * is not a year), or in a file's path relative to the project and its
 * top-level "season" field.
 */
export function mismatchedYears({
  season,
  pathText,
  fileData,
}: {
  season: number;
  pathText: string;
  fileData?: unknown;
}): number[] {
  const years = new Set(yearsIn(pathText.replaceAll("{season}", "")));
  if (isRecord(fileData) && typeof fileData.season === "number") years.add(fileData.season);
  if (isRecord(fileData) && typeof fileData.season === "string" && /^20\d{2}$/.test(fileData.season)) {
    years.add(Number(fileData.season));
  }
  return [...years].filter((year) => year !== season).sort();
}

// ---------------------------------------------------------------------------
// Content checks (every non-default source)
// ---------------------------------------------------------------------------

export const MIN_NEW_PLAYERS = 20;
export const MIN_PRICED_SHARE = 0.95;
export const MAX_SAME_PRICE_SHARE = 0.9;
/** The last round of the prior season, whose price a stale list would repeat. */
export const PRIOR_FINAL_ROUND = 24;

/** Last season's final (round-24) price by feed_id, from its players-normalised.json. */
export function priorFinalPrices(normalised: unknown[] | null): Map<string, number> | null {
  if (!Array.isArray(normalised)) return null;
  const prices = new Map<string, number>();
  for (const raw of normalised) {
    if (!isRecord(raw)) continue;
    const feedId = normaliseFeedId(raw.championDataId);
    if (!feedId) continue;
    const history = Array.isArray(raw.history) ? raw.history.filter(isRecord) : [];
    const final = history.find((row) => row.round === PRIOR_FINAL_ROUND);
    const price = typeof final?.price === "number" ? final.price : typeof raw.price === "number" ? raw.price : null;
    if (price !== null) prices.set(feedId, price);
  }
  return prices;
}

export interface ContentCheck {
  name: string;
  ok: boolean;
  detail: string;
}

/**
 * The three checks, each with a pass or a reason. A check that can't be
 * evaluated (no last-season data to compare with) fails, saying why.
 */
export function runContentChecks({
  file,
  priorSeason,
  priorFeedIds,
  priorPrices,
}: {
  file: PlayersListFile;
  priorSeason: number;
  /** Last season's players by feed_id (null when none could be loaded). */
  priorFeedIds: ReadonlySet<string> | null;
  /** Last season's round-24 prices by feed_id (null when unavailable). */
  priorPrices: Map<string, number> | null;
}): ContentCheck[] {
  const players: ListEntry[] = file.players;
  const checks: ContentCheck[] = [];

  if (!priorFeedIds || priorFeedIds.size === 0) {
    checks.push({
      name: `at least ${MIN_NEW_PLAYERS} players not in ${priorSeason}`,
      ok: false,
      detail: `can't be checked: no ${priorSeason} players to compare with.`,
    });
  } else {
    const fresh = players.filter((p) => !p.feedId || !priorFeedIds.has(p.feedId)).length;
    checks.push({
      name: `at least ${MIN_NEW_PLAYERS} players not in ${priorSeason}`,
      ok: fresh >= MIN_NEW_PLAYERS,
      detail: `${fresh} players aren't in the ${priorSeason} list.`,
    });
  }

  const priced = players.filter((p) => p.price !== null).length;
  const share = players.length === 0 ? 0 : priced / players.length;
  checks.push({
    name: `at least ${MIN_PRICED_SHARE * 100}% of players have a price`,
    ok: players.length > 0 && share >= MIN_PRICED_SHARE,
    detail:
      players.length === 0
        ? "can't be checked: the list has no players."
        : `${priced} of ${players.length} (${(share * 100).toFixed(1)}%) have a price.`,
  });

  const name = `no more than ${MAX_SAME_PRICE_SHARE * 100}% of linked players at their ${priorSeason} round-${PRIOR_FINAL_ROUND} price`;
  if (!priorPrices || priorPrices.size === 0) {
    checks.push({ name, ok: false, detail: `can't be checked: no ${priorSeason} round-${PRIOR_FINAL_ROUND} prices to compare with.` });
  } else {
    const compared = players.filter((p) => p.feedId && p.price !== null && priorPrices.has(p.feedId));
    if (compared.length === 0) {
      checks.push({ name, ok: false, detail: `can't be checked: no listed player with a price links to ${priorSeason}.` });
    } else {
      const same = compared.filter((p) => priorPrices.get(p.feedId as string) === p.price).length;
      const sameShare = same / compared.length;
      checks.push({
        name,
        ok: sameShare <= MAX_SAME_PRICE_SHARE,
        detail: `${same} of ${compared.length} (${(sameShare * 100).toFixed(1)}%) have the same price as their ${priorSeason} round-${PRIOR_FINAL_ROUND} price${sameShare > MAX_SAME_PRICE_SHARE ? ` (this looks like stale ${priorSeason} data)` : ""}.`,
      });
    }
  }

  return checks;
}
