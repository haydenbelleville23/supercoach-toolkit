import { NextResponse } from "next/server";

import { DEBUG_AS_OF_ROUND } from "@/lib/asOf/debugAsOfRound";
import { DFS_LIVE_URL } from "@/lib/liveMatch/dfsLiveUrl";
import { loadLiveFeed } from "@/lib/liveMatch/liveFeedSource";
import { SEASON_YEAR } from "@/lib/season/seasonYear";

// Rendered per request (never at build time, so `next build` makes no
// network request). The CDN still caches each response for 30 seconds.
export const dynamic = "force-dynamic";

const CACHE_HEADERS = {
  "Cache-Control": "public, s-maxage=30, stale-while-revalidate=60",
};

export async function GET() {
  // DEBUG_AS_OF_ROUND: the live feed is ignored, and never fetched.
  if (DEBUG_AS_OF_ROUND !== null) {
    return NextResponse.json(
      { error: `Live scores are off while viewing as of Round ${DEBUG_AS_OF_ROUND}.` },
      { status: 503 },
    );
  }

  // Anything unusable becomes a dormant feed (no games, no error for
  // visitors); the reason goes to the server log and a header.
  const { feed, problem } = await loadLiveFeed({ url: DFS_LIVE_URL, season: SEASON_YEAR, fetch });

  if (problem) console.error(`Live-score feed treated as dormant: ${problem}`);

  return NextResponse.json(feed, {
    headers: { ...CACHE_HEADERS, ...(problem ? { "X-Live-Feed": `dormant: ${problem}` } : {}) },
  });
}
