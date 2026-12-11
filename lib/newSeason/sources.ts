/**
 * The public AFL SuperCoach endpoints the new-season pipeline uses (the same
 * ones as the existing downloaders), where its files go, and the
 * subscriber-only field names that are never stored.
 */
import path from "node:path";

const API = (season: number) => `https://www.supercoach.com.au/${season}/api/afl/classic/v1`;

/** The public player list (no query: no paging, round or subscriber parameters). */
export const playersListUrl = (season: number) => `${API(season)}/players`;

/** One player's public detail, with the same embeds as downloadPlayerDetails.mjs. */
export const DETAIL_EMBED = ["notes", "odds", "player_stats", "player_match_stats", "positions", "trades"].join(",");
export const playerDetailUrl = (season: number, id: number) =>
  `${API(season)}/players/${id}?embed=${encodeURIComponent(DETAIL_EMBED)}`;

/** One round of the public fixture, as downloadFixtures.mjs requests it. */
export const fixtureRoundUrl = (season: number, round: number) =>
  `${API(season)}/real_fixture?round=${round}&page=1&page_size=9998`;

/** Subscriber-only fields (as in buildPlayersDataset.mjs). Never stored, at any depth. */
export const SUBSCRIBER_FIELDS: ReadonlySet<string> = new Set([
  "be1", "be2", "be3",
  "pp1", "pp2", "pp3",
  "ppc1", "ppc2", "ppc3", "ppcs",
  "ppts", "ppts1", "ppts2", "ppts3",
  "pmin", "pmax", "prange",
  "bp1", "bp2", "bp3",
  "pavg3", "own", "ccow",
]);

/** A copy with every subscriber-only field removed, at any depth. Reports what was removed. */
export function stripSubscriberFields(value: unknown, removed: Set<string> = new Set()): unknown {
  if (Array.isArray(value)) return value.map((item) => stripSubscriberFields(item, removed));
  if (typeof value !== "object" || value === null) return value;

  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) {
    if (SUBSCRIBER_FIELDS.has(key)) {
      removed.add(key);
      continue;
    }
    out[key] = stripSubscriberFields(item, removed);
  }
  return out;
}

/** Where a season's pipeline files live (relative to the project root). */
export function seasonPaths(root: string, season: number) {
  const dir = path.join(root, "data", String(season));
  return {
    dir,
    playersList: path.join(dir, "players-list.json"),
    additionsDir: path.join(dir, "additions"),
    snapshotsDir: path.join(dir, "snapshots"),
    baseMn: path.join(dir, "base-mn.json"),
    fixtures: path.join(dir, "fixtures-raw.json"),
    playersNormalised: path.join(dir, "players-normalised.json"),
    /** Raw per-player responses: gitignored for 2027 on (see .gitignore). */
    details: path.join(dir, "player-details"),
    detailFailures: path.join(dir, "player-details", "_failures.json"),
    /** Raw probe responses: under scripts/output/, which is gitignored. */
    probeDir: path.join(root, "scripts", "output", "new-season", String(season)),
  };
}

export type SeasonPaths = ReturnType<typeof seasonPaths>;

/** "CD_I1019038", 1019038 or "1019038" -> "1019038"; empty -> null. */
export function normaliseFeedId(value: unknown): string | null {
  if (value === null || value === undefined || value === "") return null;
  const text = String(value).trim().replace(/^CD_I/, "");
  return text === "" ? null : text;
}

/** YYYY-MM-DD in the machine's local time zone (the date you ran it), for dated file names. */
export const isoDate = (now: Date) =>
  `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
