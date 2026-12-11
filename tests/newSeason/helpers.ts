import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { vi } from "vitest";

import type { Deps } from "@/lib/newSeason/cli";
import type { FetchLike } from "@/lib/newSeason/http";

export type Reply = { status: number; body?: unknown } | Error;

/** A fetch that answers by URL (first matching rule) and records every call. No network. */
export function fakeFetch(rules: [RegExp | string, Reply | ((url: string, n: number) => Reply)][]) {
  const calls: string[] = [];
  const fetch = vi.fn<FetchLike>(async (url) => {
    calls.push(url);
    const rule = rules.find(([match]) => (typeof match === "string" ? url === match : match.test(url)));
    if (!rule) throw new Error(`unexpected request ${url}`);
    const reply = typeof rule[1] === "function" ? rule[1](url, calls.filter((u) => u === url).length) : rule[1];
    if (reply instanceof Error) throw reply;
    return { status: reply.status, ok: reply.status >= 200 && reply.status < 300, json: async () => reply.body };
  });
  return { fetch, calls };
}

export function tempRoot(): string {
  return mkdtempSync(path.join(os.tmpdir(), "new-season-"));
}

export function writeFile(root: string, rel: string, value: unknown): void {
  const file = path.join(root, rel);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, typeof value === "string" ? value : JSON.stringify(value), "utf8");
}

export function makeDeps(root: string, fetch: FetchLike, over: Partial<Deps> = {}) {
  const out: string[] = [];
  const err: string[] = [];
  const deps: Deps = {
    root,
    fetch,
    sleep: async () => {},
    now: () => new Date(2027, 0, 20, 12, 0, 0),
    log: (line) => out.push(line),
    error: (line) => err.push(line),
    runFixtureDownloader: vi.fn(() => 0),
    activeSeason: 2026,
    ...over,
  };
  return { deps, out, err };
}

/** A raw public list record, shaped like the 2025 list. */
export function rawPlayer(id: number, feed: number | null, over: Record<string, unknown> = {}) {
  return {
    id,
    first_name: `First${id}`,
    last_name: `Last${id}`,
    team_id: 1,
    team: { id: 1, abbrev: "ADE", name: "Adelaide" },
    feed_id: feed === null ? null : String(feed),
    previous_games: 20,
    previous_average: 80,
    previous_total: 1600,
    active: true,
    locked: false,
    injury_suspension_status: null,
    played_status: { status: "pre", display: "Pre" },
    ...over,
  };
}

/** Last season's normalised players (only the fields the pipeline reads). */
export function priorPlayers(feeds: number[], over: (feed: number) => Record<string, unknown> = () => ({})) {
  return feeds.map((feed, i) => ({
    id: 500 + i,
    championDataId: `CD_I${feed}`,
    name: `Prior ${feed}`,
    team: "ADE",
    positions: ["MID"],
    games: 20,
    average: 80,
    ...over(feed),
  }));
}
