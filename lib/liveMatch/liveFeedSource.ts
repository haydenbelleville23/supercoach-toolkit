/**
 * Loads the live feed for /api/live-scores. Anything short of a usable feed
 * for the season shown becomes a dormant feed (no games), so visitors never
 * see an error: a failed request, a 404 or other error status, a body that
 * isn't JSON, or games that belong to another season (DFS game ids are
 * "CD_M{season}...", e.g. CD_M20260142901). The reason is kept for the
 * server log and a response header, never shown on the page.
 */
import { normaliseDfsLiveFeed, type DfsLiveFeed, type RawDfsFeed } from "./dfsAustralia";

export const DORMANT_FEED: DfsLiveFeed = { updatedAt: null, status: "DORMANT", fixtures: [], players: [] };

/** The season in a DFS game id ("CD_M20260142901" -> 2026), or null. */
export function seasonOfGameId(providerId: string): number | null {
  const match = /^CD_M(\d{4})/.exec(providerId);
  return match ? Number(match[1]) : null;
}

/**
 * True when the feed's games are this season's: at least one game id, and
 * every game id names the season. A feed with no games has nothing to check.
 */
export function feedBelongsToSeason(feed: DfsLiveFeed, season: number): boolean {
  if (feed.fixtures.length === 0) return true;
  return feed.fixtures.every((fixture) => seasonOfGameId(fixture.providerId) === season);
}

export type LiveFeedResult = { feed: DfsLiveFeed; problem: string | null };

type FetchLike = (
  url: string,
  init: { headers: Record<string, string>; next?: { revalidate: number } },
) => Promise<{ ok: boolean; status: number; text(): Promise<string> }>;

export async function loadLiveFeed({
  url,
  season,
  fetch,
}: {
  url: string;
  season: number;
  fetch: FetchLike;
}): Promise<LiveFeedResult> {
  let response: Awaited<ReturnType<FetchLike>>;
  try {
    response = await fetch(url, { headers: { Accept: "application/json" }, next: { revalidate: 30 } });
  } catch (error) {
    return { feed: DORMANT_FEED, problem: `request failed (${error instanceof Error ? error.message : String(error)})` };
  }

  if (!response.ok) return { feed: DORMANT_FEED, problem: `HTTP ${response.status}` };

  let raw: unknown;
  try {
    raw = JSON.parse(await response.text());
  } catch {
    return { feed: DORMANT_FEED, problem: "not JSON" };
  }
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return { feed: DORMANT_FEED, problem: "not a feed object" };
  }

  const feed = normaliseDfsLiveFeed(raw as RawDfsFeed);
  if (!feedBelongsToSeason(feed, season)) {
    return { feed: DORMANT_FEED, problem: `games aren't from ${season}` };
  }
  return { feed, problem: null };
}
