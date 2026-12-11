import { existsSync, readFileSync } from "node:fs";

import { describe, expect, it, vi } from "vitest";

import { DFS_LIVE_URL, dfsLiveUrl } from "@/lib/liveMatch/dfsLiveUrl";
import { DORMANT_FEED, feedBelongsToSeason, loadLiveFeed, seasonOfGameId } from "@/lib/liveMatch/liveFeedSource";
import { SEASON_YEAR } from "@/lib/season/seasonYear";

const URL_2027 = dfsLiveUrl(2027);

const rawFeed = (season: number) => ({
  updatedAt: "2027-03-12 09:00:00",
  status: "LIVE",
  fixtures: [
    { id: 1, providerId: `CD_M${season}0140101`, status: "LIVE", homeTeam: "CAR", awayTeam: "RIC", homeScore: 20, awayScore: 14 },
  ],
  players: [],
});

const reply = (status: number, body: string) =>
  vi.fn(async () => ({ ok: status >= 200 && status < 300, status, text: async () => body }));

describe("the live feed address", () => {
  it("is built from the season shown, as liveScoring{year}.json", () => {
    expect(URL_2027).toBe("https://dfsaustralia-apps.com/shiny/afl-live-scoring/liveScoring2027.json");
    expect(DFS_LIVE_URL).toBe(dfsLiveUrl(SEASON_YEAR));
  });
});

describe("loading the live feed", () => {
  it("passes through this season's games", async () => {
    const fetch = reply(200, JSON.stringify(rawFeed(2027)));
    const { feed, problem } = await loadLiveFeed({ url: URL_2027, season: 2027, fetch });
    expect(problem).toBeNull();
    expect(feed.fixtures).toHaveLength(1);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith(URL_2027, expect.anything());
  });

  it("treats another season's games as dormant (and tries no other file)", async () => {
    const fetch = reply(200, JSON.stringify(rawFeed(2026)));
    const { feed, problem } = await loadLiveFeed({ url: URL_2027, season: 2027, fetch });
    expect(feed).toEqual(DORMANT_FEED);
    expect(problem).toBe("games aren't from 2027");
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("treats a 404, a failed request, non-JSON and a non-object body as dormant", async () => {
    for (const fetch of [
      reply(404, "Not found"),
      reply(500, "oops"),
      reply(200, "<html>maintenance</html>"),
      reply(200, "[1,2,3]"),
      vi.fn(async () => {
        throw new Error("network down");
      }),
    ]) {
      const { feed, problem } = await loadLiveFeed({ url: URL_2027, season: 2027, fetch });
      expect(feed).toEqual(DORMANT_FEED);
      expect(problem).toBeTruthy();
    }
  });

  it("reads the season from DFS game ids", () => {
    expect(seasonOfGameId("CD_M20260142901")).toBe(2026);
    expect(seasonOfGameId("")).toBeNull();
    expect(feedBelongsToSeason({ ...DORMANT_FEED }, 2027)).toBe(true);
    expect(
      feedBelongsToSeason(
        { ...DORMANT_FEED, fixtures: [{ providerId: "", id: 1 } as (typeof DORMANT_FEED.fixtures)[number]] },
        2027,
      ),
    ).toBe(false);
  });
});

describe("/api/live-scores at build time", () => {
  it("is dynamic, so next build never fetches the feed", () => {
    const source = readFileSync("app/api/live-scores/route.ts", "utf8");
    expect(source).toMatch(/export const dynamic = "force-dynamic"/);
    expect(source).not.toMatch(/export const revalidate/);
    expect(source).toMatch(/s-maxage=30, stale-while-revalidate=60/);
  });

  it.skipIf(!existsSync(".next/prerender-manifest.json"))("isn't in the build's pre-rendered routes", () => {
    const manifest = JSON.parse(readFileSync(".next/prerender-manifest.json", "utf8"));
    expect(Object.keys(manifest.routes ?? {})).not.toContain("/api/live-scores");
  });
});
