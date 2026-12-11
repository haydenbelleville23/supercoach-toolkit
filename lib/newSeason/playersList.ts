/**
 * The season's public player list, reduced to an allow-list of fields
 * (nothing else is ever stored), and the checks that run before it's
 * written: a diff against the file already saved and last season's
 * players, and anomalies that stop the write unless --force.
 */
import { normaliseFeedId } from "./sources";

export interface ListEntry {
  id: number;
  firstName: string;
  lastName: string;
  team: string | null;
  teamId: number | null;
  /** Position codes, e.g. ["MID", "FWD"]; null when the list doesn't carry them. */
  positions: string[] | null;
  feedId: string | null;
  active: boolean | null;
  locked: boolean | null;
  injuryStatus: string | null;
  playedStatus: string | null;
  previousGames: number | null;
  previousAverage: number | null;
  previousTotal: number | null;
  /** Starting or current price when the list carries one. */
  price: number | null;
}

export interface PlayersListFile {
  version: 1;
  season: number;
  fetchedAt: string;
  source: string;
  count: number;
  players: ListEntry[];
}

const num = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) ? value : null;
const str = (value: unknown): string | null => (typeof value === "string" && value.trim() !== "" ? value : null);
const bool = (value: unknown): boolean | null => (typeof value === "boolean" ? value : null);
const rec = (value: unknown): Record<string, unknown> | null =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null;

function positionsOf(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  const codes = value
    .map((item) => (typeof item === "string" ? item : str(rec(item)?.position)))
    .filter((code): code is string => code !== null);
  return codes.length > 0 ? codes : null;
}

/** One raw list record -> the stored entry (allow-list), or null without a usable id. */
export function toListEntry(raw: unknown): ListEntry | null {
  const r = rec(raw);
  const id = num(r?.id);
  if (!r || id === null || !Number.isInteger(id) || id <= 0) return null;

  const team = rec(r.team);

  return {
    id,
    firstName: str(r.first_name) ?? "",
    lastName: str(r.last_name) ?? "",
    team: str(team?.abbrev),
    teamId: num(r.team_id) ?? num(team?.id),
    positions: positionsOf(r.positions),
    feedId: normaliseFeedId(r.feed_id),
    active: bool(r.active),
    locked: bool(r.locked),
    injuryStatus: str(r.injury_suspension_status),
    playedStatus: str(rec(r.played_status)?.status),
    previousGames: num(r.previous_games),
    previousAverage: num(r.previous_average),
    previousTotal: num(r.previous_total),
    price: num(r.price),
  };
}

/** The response's player records: a top-level array (as observed for 2025). */
export function listRecords(data: unknown): unknown[] | null {
  return Array.isArray(data) ? data : null;
}

export function buildPlayersListFile(
  records: unknown[],
  { season, fetchedAt, source }: { season: number; fetchedAt: string; source: string },
): { file: PlayersListFile; rejected: number } {
  const players: ListEntry[] = [];
  let rejected = 0;
  for (const record of records) {
    const entry = toListEntry(record);
    if (entry) players.push(entry);
    else rejected += 1;
  }
  players.sort((a, b) => a.id - b.id);
  return { file: { version: 1, season, fetchedAt, source, count: players.length, players }, rejected };
}

export const fullName = (p: { firstName: string; lastName: string }) => `${p.firstName} ${p.lastName}`.trim();

/** Last season's players, keyed by feed_id. */
export interface PriorPlayer {
  id: number;
  name: string;
  team: string | null;
  positions: string[] | null;
  games: number | null;
  average: number | null;
}

/** From last season's players-normalised.json (Player records: championDataId is "CD_I" + feed_id). */
export function priorFromNormalised(players: unknown[]): Map<string, PriorPlayer> {
  const map = new Map<string, PriorPlayer>();
  for (const raw of players) {
    const p = rec(raw);
    const feedId = normaliseFeedId(p?.championDataId);
    const id = num(p?.id);
    if (!p || !feedId || id === null) continue;
    map.set(feedId, {
      id,
      name: str(p.name) ?? "",
      team: str(p.team),
      positions: Array.isArray(p.positions) ? (p.positions as string[]) : null,
      games: num(p.games),
      average: num(p.average),
    });
  }
  return map;
}

/** From last season's players-list.json (when there's no normalised file). */
export function priorFromList(file: PlayersListFile): Map<string, PriorPlayer> {
  const map = new Map<string, PriorPlayer>();
  for (const p of file.players) {
    if (!p.feedId) continue;
    map.set(p.feedId, { id: p.id, name: fullName(p), team: p.team, positions: p.positions, games: null, average: null });
  }
  return map;
}

export interface Change {
  id: number;
  name: string;
  from: string;
  to: string;
}

export interface PlayersDiff {
  count: number;
  previousCount: number | null;
  /** Versus the file already saved for this season (empty on the first run). */
  added: { id: number; name: string; team: string | null; feedId: string | null }[];
  removed: { id: number; name: string; team: string | null }[];
  teamChanges: Change[];
  positionChanges: Change[];
  /** Versus last season, by feed_id. */
  priorSeason: number;
  linkedToPrior: number;
  /** Players whose id is the same as last season's (ids usually change). */
  sameIdAsPrior: number;
  unlinked: { id: number; name: string; team: string | null; feedId: string | null }[];
  teamChangesSincePrior: Change[];
  positionChangesSincePrior: Change[];
}

const posText = (positions: string[] | null) => (positions ?? []).join("/");

export function diffPlayersList(
  next: PlayersListFile,
  previous: PlayersListFile | null,
  prior: Map<string, PriorPlayer>,
  priorSeason: number,
): PlayersDiff {
  const prevById = new Map((previous?.players ?? []).map((p) => [p.id, p]));
  const nextIds = new Set(next.players.map((p) => p.id));

  const diff: PlayersDiff = {
    count: next.players.length,
    previousCount: previous ? previous.players.length : null,
    added: [],
    removed: [],
    teamChanges: [],
    positionChanges: [],
    priorSeason,
    linkedToPrior: 0,
    sameIdAsPrior: 0,
    unlinked: [],
    teamChangesSincePrior: [],
    positionChangesSincePrior: [],
  };

  for (const p of next.players) {
    const name = fullName(p);
    const before = prevById.get(p.id);

    if (previous && !before) diff.added.push({ id: p.id, name, team: p.team, feedId: p.feedId });
    if (before && before.team !== p.team) {
      diff.teamChanges.push({ id: p.id, name, from: before.team ?? "-", to: p.team ?? "-" });
    }
    if (before && before.positions && p.positions && posText(before.positions) !== posText(p.positions)) {
      diff.positionChanges.push({ id: p.id, name, from: posText(before.positions), to: posText(p.positions) });
    }

    const last = p.feedId ? prior.get(p.feedId) : undefined;
    if (!last) {
      diff.unlinked.push({ id: p.id, name, team: p.team, feedId: p.feedId });
      continue;
    }
    diff.linkedToPrior += 1;
    if (last.id === p.id) diff.sameIdAsPrior += 1;
    if (last.team && p.team && last.team !== p.team) {
      diff.teamChangesSincePrior.push({ id: p.id, name, from: last.team, to: p.team });
    }
    if (last.positions && p.positions && posText(last.positions) !== posText(p.positions)) {
      diff.positionChangesSincePrior.push({ id: p.id, name, from: posText(last.positions), to: posText(p.positions) });
    }
  }

  for (const p of previous?.players ?? []) {
    if (!nextIds.has(p.id)) diff.removed.push({ id: p.id, name: fullName(p), team: p.team });
  }

  return diff;
}

/** A drop of more than this share of players versus the saved file is an anomaly. */
export const MAX_COUNT_DROP = 0.1;

/** Reasons not to write the list (overridden only by --force). */
export function findAnomalies(
  records: unknown[],
  next: PlayersListFile,
  previous: PlayersListFile | null,
  rejected: number,
): string[] {
  const anomalies: string[] = [];

  if (next.players.length === 0) anomalies.push("The list has no players.");
  if (rejected > 0) anomalies.push(`${rejected} record(s) have no usable id.`);

  const seen = new Map<number, number>();
  for (const record of records) {
    const id = num(rec(record)?.id);
    if (id !== null) seen.set(id, (seen.get(id) ?? 0) + 1);
  }
  const duplicates = [...seen].filter(([, count]) => count > 1).map(([id]) => id);
  if (duplicates.length > 0) {
    anomalies.push(`Duplicate ids: ${duplicates.slice(0, 20).join(", ")}${duplicates.length > 20 ? ", ..." : ""}.`);
  }

  const missingFeed = next.players.filter((p) => !p.feedId);
  if (missingFeed.length > 0) {
    anomalies.push(
      `${missingFeed.length} player(s) have no feed_id: ${missingFeed
        .slice(0, 10)
        .map((p) => `${p.id} ${fullName(p)}`)
        .join(", ")}${missingFeed.length > 10 ? ", ..." : ""}.`,
    );
  }

  if (previous && previous.players.length > 0) {
    const drop = (previous.players.length - next.players.length) / previous.players.length;
    if (drop > MAX_COUNT_DROP) {
      anomalies.push(
        `The player count dropped from ${previous.players.length} to ${next.players.length} (${Math.round(drop * 100)}%, more than ${MAX_COUNT_DROP * 100}%).`,
      );
    }
  }

  return anomalies;
}

/** Plain-text summary of a diff for the console. */
export function formatDiff(diff: PlayersDiff): string[] {
  const list = (items: { id: number; name: string }[], max = 15) =>
    items.length === 0
      ? "none"
      : `${items.length}: ${items
          .slice(0, max)
          .map((p) => `${p.name || "?"} (${p.id})`)
          .join(", ")}${items.length > max ? ", ..." : ""}`;
  const changes = (items: Change[], max = 15) =>
    items.length === 0
      ? "none"
      : `${items.length}: ${items
          .slice(0, max)
          .map((c) => `${c.name} ${c.from} -> ${c.to}`)
          .join(", ")}${items.length > max ? ", ..." : ""}`;

  return [
    `Players: ${diff.count}${diff.previousCount === null ? " (first list for this season)" : ` (was ${diff.previousCount})`}`,
    `New since the saved list: ${diff.previousCount === null ? "n/a" : list(diff.added)}`,
    `Removed since the saved list: ${diff.previousCount === null ? "n/a" : list(diff.removed)}`,
    `Team changes since the saved list: ${changes(diff.teamChanges)}`,
    `Position changes since the saved list: ${changes(diff.positionChanges)}`,
    `Linked to ${diff.priorSeason} by feed_id: ${diff.linkedToPrior} (same id as ${diff.priorSeason}: ${diff.sameIdAsPrior})`,
    `Not linked to ${diff.priorSeason}: ${list(diff.unlinked)}`,
    `Changed club since ${diff.priorSeason}: ${changes(diff.teamChangesSincePrior)}`,
    `Changed positions since ${diff.priorSeason}: ${changes(diff.positionChangesSincePrior)}`,
  ];
}
