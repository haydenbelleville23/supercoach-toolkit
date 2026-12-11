/**
 * Price snapshots: data/{season}/snapshots/{date}-{label}.json. Every
 * player's price, the player count, the pool total (the anchor total: the
 * sum of all prices) and the players new since the previous snapshot.
 * History is kept: an existing file is never overwritten (a second run on
 * the same day with the same label gets "-2", "-3", ...).
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { fullName, type PlayersListFile } from "./playersList";

export const SNAPSHOT_LABELS = ["launch", "march", "draft"] as const;
export type SnapshotLabel = (typeof SNAPSHOT_LABELS)[number];

export interface SnapshotPlayer {
  id: number;
  feedId: string | null;
  name: string;
  team: string | null;
  price: number;
  /** Round the price belongs to (0 = starting price); null when it came from the list. */
  priceRound: number | null;
}

export interface SnapshotFile {
  version: 1;
  season: number;
  label: SnapshotLabel;
  date: string;
  takenAt: string;
  playerCount: number;
  /** Sum of every player's price (the anchor total). */
  poolTotal: number;
  /** Prices from the list, the per-player details, or both. */
  priceSource: "players-list" | "player-details" | "mixed";
  previousSnapshot: string | null;
  newSincePrevious: { id: number; name: string; team: string | null; price: number }[];
  /** Listed players with no price anywhere (left out of the totals). */
  withoutPrice: { id: number; name: string }[];
  players: SnapshotPlayer[];
}

/** The latest priced round in a player's public detail (player_stats). */
export function priceFromDetail(detail: unknown): { round: number; price: number } | null {
  const stats = (detail as { player_stats?: unknown } | null)?.player_stats;
  if (!Array.isArray(stats)) return null;

  let best: { round: number; price: number } | null = null;
  for (const row of stats) {
    const round = (row as { round?: unknown })?.round;
    const price = (row as { price?: unknown })?.price;
    if (typeof round !== "number" || typeof price !== "number" || !Number.isFinite(price) || price <= 0) continue;
    if (!best || round > best.round) best = { round, price };
  }
  return best;
}

export function buildSnapshot({
  season,
  label,
  now,
  date,
  list,
  details,
  previous,
}: {
  season: number;
  label: SnapshotLabel;
  now: Date;
  date: string;
  list: PlayersListFile;
  /** Per-player detail responses by id (may be partial). */
  details: Map<number, unknown>;
  previous: { name: string; file: SnapshotFile } | null;
}): SnapshotFile {
  const players: SnapshotPlayer[] = [];
  const withoutPrice: { id: number; name: string }[] = [];
  let fromList = 0;
  let fromDetails = 0;

  for (const entry of list.players) {
    const fromDetail = details.has(entry.id) ? priceFromDetail(details.get(entry.id)) : null;
    // A player's own detail is the most specific; the list's price is the fallback.
    const price = fromDetail?.price ?? entry.price;
    if (price === null || price === undefined) {
      withoutPrice.push({ id: entry.id, name: fullName(entry) });
      continue;
    }
    if (fromDetail) fromDetails += 1;
    else fromList += 1;
    players.push({
      id: entry.id,
      feedId: entry.feedId,
      name: fullName(entry),
      team: entry.team,
      price,
      priceRound: fromDetail ? fromDetail.round : null,
    });
  }

  const previousIds = new Set(previous?.file.players.map((p) => p.id) ?? []);

  return {
    version: 1,
    season,
    label,
    date,
    takenAt: now.toISOString(),
    playerCount: players.length,
    poolTotal: players.reduce((sum, p) => sum + p.price, 0),
    priceSource: fromList > 0 && fromDetails > 0 ? "mixed" : fromDetails > 0 ? "player-details" : "players-list",
    previousSnapshot: previous?.name ?? null,
    newSincePrevious: previous
      ? players.filter((p) => !previousIds.has(p.id)).map(({ id, name, team, price }) => ({ id, name, team, price }))
      : [],
    withoutPrice,
    players,
  };
}

/** Saved snapshots, oldest first (by takenAt, then name). */
export function listSnapshots(dir: string): { name: string; file: SnapshotFile }[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => /^\d{4}-\d{2}-\d{2}-[a-z]+(-\d+)?\.json$/.test(name))
    .map((name) => ({ name, file: JSON.parse(readFileSync(path.join(dir, name), "utf8")) as SnapshotFile }))
    .sort((a, b) => a.file.takenAt.localeCompare(b.file.takenAt) || a.name.localeCompare(b.name));
}

/** A file name for a new snapshot that doesn't replace an existing one. */
export function snapshotFileName(dir: string, date: string, label: SnapshotLabel): string {
  for (let n = 1; ; n += 1) {
    const name = n === 1 ? `${date}-${label}.json` : `${date}-${label}-${n}.json`;
    if (!existsSync(path.join(dir, name))) return name;
  }
}
