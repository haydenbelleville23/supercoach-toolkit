/**
 * A returning player who didn't play last season but did the season
 * before (e.g. 2027: no 2026 games, games in 2025) projects his plain
 * average from that season until he plays (projectScore), not the
 * debutant line and not shrunk.
 *
 * Built per season from local data by `npm run earlier-season`:
 * data/{season}/earlier-season-averages.json, from last season's
 * players-normalised.json (whose previousGames and previousAverage are the
 * season before last). Only players with no games last season are listed.
 */
import type { Player } from "@/types/player";

export interface EarlierSeasonEntry {
  games: number;
  average: number;
}

export interface EarlierSeasonFile {
  /** The season these players are listed in. */
  season: number;
  /** The season the averages are from (season - 2). */
  fromSeason: number;
  /** By championDataId. */
  players: Record<string, EarlierSeasonEntry>;
}

type PriorFields = Pick<Player, "championDataId" | "previousGames" | "previousAverage">;

const playedLastSeason = (p: Pick<Player, "previousGames" | "previousAverage">) => p.previousGames > 0 && p.previousAverage > 0;

/**
 * Players of `season` with no games last season whose last-season record
 * (lastSeasonPlayers: last season's players-normalised.json) shows games
 * the season before: their games and average then.
 */
export function buildEarlierSeasonFile(
  season: number,
  players: readonly PriorFields[],
  lastSeasonPlayers: readonly (PriorFields & Pick<Player, "games">)[],
): EarlierSeasonFile {
  const lastSeason = new Map(lastSeasonPlayers.filter((p) => p.championDataId).map((p) => [p.championDataId!, p]));
  const out: Record<string, EarlierSeasonEntry> = {};
  for (const p of players) {
    if (!p.championDataId || playedLastSeason(p)) continue;
    const before = lastSeason.get(p.championDataId);
    if (!before || before.games > 0 || !playedLastSeason(before)) continue;
    out[p.championDataId] = { games: before.previousGames, average: before.previousAverage };
  }
  return {
    season,
    fromSeason: season - 2,
    players: Object.fromEntries(Object.entries(out).sort(([a], [b]) => a.localeCompare(b))),
  };
}
