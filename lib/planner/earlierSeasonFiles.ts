import earlier2027 from "@/data/2027/earlier-season-averages.json";

import type { EarlierSeasonEntry, EarlierSeasonFile } from "./earlierSeason";

/**
 * Every season's earlier-season averages (npm run earlier-season), by
 * season. A few KB, so all are bundled. 2026 has none (no 2024 data), so
 * nothing changes there. A new season: generate its file, then add it
 * here (docs/new-season.md).
 */
export const EARLIER_SEASON_FILES: Readonly<Record<number, EarlierSeasonFile>> = {
  2027: earlier2027 as EarlierSeasonFile,
};

/** His games and average from the season before last, if he didn't play last season (see earlierSeason.ts). */
export function earlierSeasonAverage(
  player: { championDataId: string | null; previousGames: number; previousAverage: number },
  season: number,
): EarlierSeasonEntry | null {
  if (player.previousGames > 0 && player.previousAverage > 0) return null;
  if (!player.championDataId) return null;
  return EARLIER_SEASON_FILES[season]?.players[player.championDataId] ?? null;
}
