import { SEASON_YEAR } from "@/lib/season/seasonYear";

/**
 * The DFS Australia live-scoring feed. One place, so /api/live-scores and
 * the manual snapshot tool (npm run live:snapshot) request the same URL.
 *
 * DFS Australia publishes one file per season, named liveScoring{year}.json
 * (2026: liveScoring2026.json). The year is the season the site shows, so
 * changing ACTIVE_SEASON moves the feed with it. Only this name is ever
 * requested: no other file names are tried. If DFS names a new season's
 * file differently, change it here.
 */
export function dfsLiveUrl(season: number): string {
  return `https://dfsaustralia-apps.com/shiny/afl-live-scoring/liveScoring${season}.json`;
}

export const DFS_LIVE_URL = dfsLiveUrl(SEASON_YEAR);
