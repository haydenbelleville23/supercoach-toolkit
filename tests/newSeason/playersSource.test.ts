import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { beforeEach, describe, expect, it } from "vitest";

import { PROBE_MAX_REQUESTS, runNewSeason } from "@/lib/newSeason/cli";
import { inspectList } from "@/lib/newSeason/inspect";
import {
  activeAdapter,
  adaptRecord,
  applyMapping,
  LIST_ADAPTER_ENABLED,
  LIST_ADAPTER_MAPPING,
} from "@/lib/newSeason/listAdapter";
import { locateRecords, prepareRecords } from "@/lib/newSeason/listSource";
import {
  CREDENTIAL_WORDS,
  DEFAULT_PLAYERS_PATH,
  PlayersPathError,
  resolvePlayersSource,
  validatePlayersPath,
} from "@/lib/newSeason/playersPath";

import { fakeFetch, makeDeps, rawPlayer, tempRoot, writeFile } from "./helpers";

const SOFT_LAUNCH = "/2026/api/afl/classic/v1/teampicker/players";
const SOFT_LAUNCH_URL = `https://www.supercoach.com.au${SOFT_LAUNCH}`;

// ---------------------------------------------------------------------------
// Data: 100 players in 2026 (with round-24 prices) and a 2027 list.
// ---------------------------------------------------------------------------

const PRIOR_FEEDS = Array.from({ length: 100 }, (_, i) => 1000 + i);
const r24Price = (feed: number) => 200_000 + feed * 100;

function writePrior(root: string) {
  writeFile(
    root,
    "data/2026/players-normalised.json",
    PRIOR_FEEDS.map((feed, i) => ({
      id: 500 + i,
      championDataId: `CD_I${feed}`,
      name: `Prior ${feed}`,
      team: "ADE",
      positions: ["MID"],
      games: 20,
      average: 80,
      price: r24Price(feed),
      history: [
        { round: 23, price: r24Price(feed) - 5000 },
        { round: 24, price: r24Price(feed) },
      ],
    })),
  );
}

/**
 * A 2027 list: the 100 linked players (prices moved unless samePrice says
 * how many keep their 2026 round-24 price), `fresh` new players, and
 * `unpriced` of the linked players with no price.
 */
function list2027({ fresh = 25, samePrice = 0, unpriced = 0, extra = {} as Record<string, unknown> } = {}) {
  const linked = PRIOR_FEEDS.map((feed, i) =>
    rawPlayer(2000 + i, feed, {
      price: i < unpriced ? null : i < samePrice ? r24Price(feed) : r24Price(feed) + 7000,
      positions: [{ position: "MID" }],
      ...extra,
    }),
  );
  const rookies = Array.from({ length: fresh }, (_, i) =>
    rawPlayer(3000 + i, 9000 + i, { price: 123_000, positions: [{ position: "FWD" }], previous_games: 0, ...extra }),
  );
  return [...linked, ...rookies];
}

let root: string;
beforeEach(() => {
  root = tempRoot();
  writePrior(root);
});

const read = (rel: string) => JSON.parse(readFileSync(path.join(root, rel), "utf8"));
const listWritten = () => existsSync(path.join(root, "data/2027/players-list.json"));

// ---------------------------------------------------------------------------
// 1. The path setting
// ---------------------------------------------------------------------------

describe("NEW_SEASON_PLAYERS_PATH validation", () => {
  it("accepts the soft-launch path, as a path or a full URL, and the default", () => {
    expect(validatePlayersPath(SOFT_LAUNCH)).toBe(SOFT_LAUNCH);
    expect(validatePlayersPath(SOFT_LAUNCH_URL)).toBe(SOFT_LAUNCH);
    expect(validatePlayersPath("  HTTPS://WWW.SuperCoach.com.au/2026/API/afl/classic/v1/TeamPicker/players ")).toBe(SOFT_LAUNCH);
    expect(validatePlayersPath(DEFAULT_PLAYERS_PATH)).toBe(DEFAULT_PLAYERS_PATH);

    const source = resolvePlayersSource(2027, SOFT_LAUNCH);
    expect(source).toEqual({ url: SOFT_LAUNCH_URL, pathTemplate: SOFT_LAUNCH, overridden: true });
    expect(resolvePlayersSource(2027, undefined)).toEqual({
      url: "https://www.supercoach.com.au/2027/api/afl/classic/v1/players",
      pathTemplate: DEFAULT_PLAYERS_PATH,
      overridden: false,
    });
    expect(resolvePlayersSource(2027, "").overridden).toBe(false);
    // Setting the default explicitly isn't a non-default source.
    expect(resolvePlayersSource(2027, DEFAULT_PLAYERS_PATH).overridden).toBe(false);
  });

  it.each([
    ["http://www.supercoach.com.au" + SOFT_LAUNCH, "https only"],
    [`${SOFT_LAUNCH}?subid=1`, "no query string"],
    [`${SOFT_LAUNCH}?round=1`, "no query string"],
    [`${SOFT_LAUNCH}#x`, "no fragment"],
    [`https://evil.example${SOFT_LAUNCH}`, "host exactly www.supercoach.com.au"],
    [`https://www.supercoach.com.au.evil.example${SOFT_LAUNCH}`, "host exactly www.supercoach.com.au"],
    [`https://supercoach.com.au${SOFT_LAUNCH}`, "host exactly www.supercoach.com.au"],
    [`https://me:pw@www.supercoach.com.au${SOFT_LAUNCH}`, "no userinfo"],
    [`https://www.supercoach.com.au@evil.example${SOFT_LAUNCH}`, "no userinfo"],
    [`https://www.supercoach.com.au:8443${SOFT_LAUNCH}`, "no port"],
    ["/2026/api/afl/classic/v1/team%70icker/players", "no percent-encoded characters"],
    ["/2026/api/afl/classic/v1/%2e%2e/players", "no percent-encoded characters"],
    ["/2026/api/afl\\classic/v1/players", "no backslashes"],
    ["/2026/api/afl/classic/v1/../v2/players", 'no "." or ".." segments'],
    ["/2026/api/afl/classic/v1/./players", 'no "." or ".." segments'],
    ["/2026/api/afl/classic/v1/players.json", "letters, digits, / _ - and {season} only"],
    ["/2026/api/afl/classic/v1/players~1", "letters, digits, / _ - and {season} only"],
    ["/2026/api/afl/classic/v1/players/{id}", "letters, digits, / _ - and {season} only"],
    ["/2026/api/afl/classic/v1/author/players", "no credential-like words"],
    ["/2026/api/afl/classic/v1/players-cf", "a public AFL SuperCoach API path (/YYYY/api/afl/classic/v1/...)"],
    ["/api/afl/players", "a public AFL SuperCoach API path (/YYYY/api/afl/classic/v1/...)"],
    ["ftp://www.supercoach.com.au/x", "https only"],
    ["players", "a path or an https URL"],
  ])("refuses %s (rule: %s)", (setting, rule) => {
    let caught: unknown;
    try {
      resolvePlayersSource(2027, setting);
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(PlayersPathError);
    expect((caught as PlayersPathError).rule).toBe(rule);
    expect((caught as Error).message).toContain(`rule: ${rule}`);
  });

  it.each(CREDENTIAL_WORDS)("refuses the credential-like word %s anywhere in the path, any case", (word) => {
    expect(() => validatePlayersPath(`/2026/api/afl/classic/v1/x${word.toUpperCase()}y/players`)).toThrow(
      /rule: no credential-like words/,
    );
  });
});

// ---------------------------------------------------------------------------
// 2. The file source
// ---------------------------------------------------------------------------

describe("players --file", () => {
  it("reads a saved list with no request, strips subscriber fields and keeps allow-listed fields only", async () => {
    writeFile(root, "scripts/output/new-season/2027/teampicker-players.json", list2027({ extra: { own: 12.3, be1: 99, secret_note: "x" } }));
    const { fetch } = fakeFetch([]);
    const { deps, out } = makeDeps(root, fetch);

    const code = await runNewSeason(["players", "--season", "2027", "--file", "scripts/output/new-season/2027/teampicker-players.json"], deps);

    expect(code).toBe(0);
    expect(fetch).not.toHaveBeenCalled();
    const saved = read("data/2027/players-list.json");
    expect(saved.count).toBe(125);
    expect(saved.source).toBe("file:scripts/output/new-season/2027/teampicker-players.json");
    expect(Object.keys(saved.players[0]).sort()).toEqual(
      ["active", "feedId", "firstName", "id", "injuryStatus", "lastName", "locked", "playedStatus", "positions", "previousAverage", "previousGames", "previousTotal", "price", "team", "teamId"].sort(),
    );
    const text = readFileSync(path.join(root, "data/2027/players-list.json"), "utf8");
    expect(text).not.toMatch(/"own"|"be1"|secret_note/);
    // A file with no year in its name still runs the content checks.
    expect(out.join("\n")).toMatch(/Content checks \(a non-default source\):/);
    expect(out.filter((l) => l.startsWith("  PASS"))).toHaveLength(3);
  });

  it("accepts an absolute path inside the project, and refuses paths outside scripts/output/ or data/", async () => {
    writeFile(root, "scripts/output/list.json", list2027());
    const { fetch } = fakeFetch([]);
    const absolute = path.join(root, "scripts/output/list.json");
    expect(await runNewSeason(["players", "--season", "2027", "--file", absolute], makeDeps(root, fetch).deps)).toBe(0);

    const outside = path.join(mkdtempSync(path.join(os.tmpdir(), "outside-")), "list.json");
    writeFile(path.dirname(outside), "list.json", list2027());
    writeFile(root, "notes/list.json", list2027());
    for (const file of [outside, "notes/list.json", "scripts/output/../../notes/list.json", "data/../notes/list.json"]) {
      const { deps, err } = makeDeps(root, fetch);
      expect(await runNewSeason(["players", "--season", "2027", "--file", file], deps)).toBe(1);
      expect(err.join("\n")).toMatch(/--file must be inside this project's scripts\/output\/ or data\//);
    }
    expect(fetch).not.toHaveBeenCalled();
  });

  it("finds the players under a key in an object", async () => {
    writeFile(root, "scripts/output/wrapped.json", { meta: { count: 125 }, players: list2027() });
    const { deps } = makeDeps(root, fakeFetch([]).fetch);
    expect(await runNewSeason(["players", "--season", "2027", "--file", "scripts/output/wrapped.json"], deps)).toBe(0);
    expect(read("data/2027/players-list.json").count).toBe(125);
  });
});

// ---------------------------------------------------------------------------
// 4. The year rule and the content checks
// ---------------------------------------------------------------------------

describe("the year rule and content checks", () => {
  const run = (args: string[], fetchRules: Parameters<typeof fakeFetch>[0] = [], playersPath?: string) => {
    const { fetch, calls } = fakeFetch(fetchRules);
    const made = makeDeps(root, fetch, { playersPath });
    return runNewSeason(["players", "--season", "2027", ...args], made.deps).then((code) => ({ code, calls, ...made }));
  };

  it("refuses a different year in the path unless --allow-path-year-mismatch; then the checks decide", async () => {
    const first = await run([], [[SOFT_LAUNCH_URL, { status: 200, body: list2027() }]], SOFT_LAUNCH);
    expect(first.code).toBe(1);
    expect(first.err.join("\n")).toMatch(/configured path mentions 2026, not 2027.*--allow-path-year-mismatch/);
    expect(listWritten()).toBe(false);

    const second = await run(["--allow-path-year-mismatch"], [[SOFT_LAUNCH_URL, { status: 200, body: list2027() }]], SOFT_LAUNCH);
    expect(second.code).toBe(0);
    expect(second.calls).toEqual([SOFT_LAUNCH_URL]);
    expect(read("data/2027/players-list.json").source).toBe(SOFT_LAUNCH_URL);
  });

  it("refuses a different year in the file name or its season field", async () => {
    writeFile(root, "scripts/output/players-2026.json", list2027());
    expect((await run(["--file", "scripts/output/players-2026.json"])).code).toBe(1);
    writeFile(root, "scripts/output/players.json", { season: 2026, players: list2027() });
    const result = await run(["--file", "scripts/output/players.json"]);
    expect(result.code).toBe(1);
    expect(result.err.join("\n")).toMatch(/file mentions 2026/);
    expect((await run(["--file", "scripts/output/players.json", "--allow-path-year-mismatch"])).code).toBe(0);
  });

  it.each([
    ["fewer than 20 players not in 2026", { fresh: 19 }, /FAIL at least 20 players not in 2026: 19 players/],
    ["under 95% priced", { unpriced: 7 }, /FAIL at least 95% of players have a price: 118 of 125 \(94\.4%\)/],
    ["over 90% of linked players at their 2026 round-24 price", { samePrice: 91 }, /FAIL no more than 90% of linked players at their 2026 round-24 price: 91 of 100 \(91\.0%\).*stale 2026 data/],
  ])("refuses to write when %s, saying which check failed", async (_name, shape, message) => {
    writeFile(root, "scripts/output/list.json", list2027(shape));
    const result = await run(["--file", "scripts/output/list.json"]);
    expect(result.code).toBe(1);
    expect(result.out.join("\n")).toMatch(message);
    expect(result.err.join("\n")).toMatch(/Refusing to write players-list\.json: 1 content check\(s\) failed/);
    expect(listWritten()).toBe(false);
  });

  it("passes at the limits (20 new, 95% priced, 90% same price)", async () => {
    writeFile(root, "scripts/output/list.json", list2027({ fresh: 20, samePrice: 90 }));
    expect((await run(["--file", "scripts/output/list.json"])).code).toBe(0);
  });

  it("refuses when a check can't be evaluated (no 2026 data), and says why", async () => {
    const bare = tempRoot();
    writeFile(bare, "scripts/output/list.json", list2027());
    const { deps, out, err } = makeDeps(bare, fakeFetch([]).fetch);
    expect(await runNewSeason(["players", "--season", "2027", "--file", "scripts/output/list.json"], deps)).toBe(1);
    expect(out.join("\n")).toMatch(/FAIL at least 20 players not in 2026: can't be checked: no 2026 players to compare with/);
    expect(out.join("\n")).toMatch(/can't be checked: no 2026 round-24 prices/);
    expect(err.join("\n")).toMatch(/content check\(s\) failed/);
    expect(existsSync(path.join(bare, "data/2027/players-list.json"))).toBe(false);
  });

  it("runs the checks for a configured path with no year in it too", async () => {
    const result = await run(
      [],
      [["https://www.supercoach.com.au/2027/api/afl/classic/v1/teampicker/players", { status: 200, body: list2027({ fresh: 3 }) }]],
      "/{season}/api/afl/classic/v1/teampicker/players",
    );
    expect(result.code).toBe(1);
    expect(result.out.join("\n")).toMatch(/FAIL at least 20 players not in 2026/);
  });

  it("doesn't run them for the default path (behaviour as before)", async () => {
    const result = await run([], [["https://www.supercoach.com.au/2027/api/afl/classic/v1/players", { status: 200, body: list2027({ fresh: 3 }) }]]);
    expect(result.code).toBe(0);
    expect(result.out.join("\n")).not.toMatch(/Content checks/);
  });

  it("--force doesn't override a failed content check", async () => {
    writeFile(root, "scripts/output/list.json", list2027({ fresh: 2 }));
    expect((await run(["--file", "scripts/output/list.json", "--force"])).code).toBe(1);
    expect(listWritten()).toBe(false);
  });

  it("stops on 403 from a configured path and writes nothing", async () => {
    const result = await run(["--allow-path-year-mismatch"], [[SOFT_LAUNCH_URL, { status: 403 }]], SOFT_LAUNCH);
    expect(result.code).toBe(1);
    expect(result.calls).toEqual([SOFT_LAUNCH_URL]);
    expect(result.err.join("\n")).toMatch(/Stopped: HTTP 403.*Don't retry/);
    expect(listWritten()).toBe(false);
  });

  it("refuses a broken path setting before any request, naming the rule", async () => {
    const result = await run([], [], `${SOFT_LAUNCH}?subid=1`);
    expect(result.code).toBe(2);
    expect(result.calls).toEqual([]);
    expect(result.err.join("\n")).toMatch(/NEW_SEASON_PLAYERS_PATH refused \(rule: no query string\)/);
  });

  it("never writes under data/2026/, whatever the source", async () => {
    writeFile(root, "scripts/output/list.json", list2027());
    for (const args of [[], ["--file", "scripts/output/list.json"], ["--dry-run"]]) {
      const { fetch, calls } = fakeFetch([]);
      const { deps, err } = makeDeps(root, fetch);
      expect(await runNewSeason(["players", "--season", "2026", ...args], deps)).toBe(1);
      expect(err.join("\n")).toMatch(/never writes under data\/2026\//);
      expect(calls).toEqual([]);
    }
    expect(existsSync(path.join(root, "data/2026/players-list.json"))).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// 3. Probe and inspect
// ---------------------------------------------------------------------------

describe("probe with the configured path", () => {
  it("--dry-run prints the path it would use; the cap stays at 6", async () => {
    const { fetch, calls } = fakeFetch([]);
    const { deps, out } = makeDeps(root, fetch, { playersPath: SOFT_LAUNCH });
    expect(await runNewSeason(["probe", "--season", "2027", "--dry-run"], deps)).toBe(0);
    expect(calls).toEqual([]);
    expect(out.join("\n")).toContain(`Players list path: ${SOFT_LAUNCH} (from NEW_SEASON_PLAYERS_PATH)`);
    expect(out.join("\n")).toContain(`1. ${SOFT_LAUNCH_URL}`);
    expect(out.join("\n")).toContain(`at most ${PROBE_MAX_REQUESTS} requests`);
    expect(PROBE_MAX_REQUESTS).toBe(6);
  });

  it("requests the configured path", async () => {
    const { fetch, calls } = fakeFetch([
      [SOFT_LAUNCH_URL, { status: 200, body: list2027() }],
      [/\/players\/\d+\?/, { status: 200, body: { id: 2000 } }],
      [/real_fixture/, { status: 200, body: [] }],
    ]);
    const { deps } = makeDeps(root, fetch, { playersPath: SOFT_LAUNCH });
    await runNewSeason(["probe", "--season", "2027"], deps);
    expect(calls[0]).toBe(SOFT_LAUNCH_URL);
    expect(calls.length).toBeLessThanOrEqual(PROBE_MAX_REQUESTS);
  });
});

describe("inspect", () => {
  const inspectFile = async (value: unknown, name = "scripts/output/new-season/2027/saved.json") => {
    writeFile(root, name, value);
    const { fetch, calls } = fakeFetch([]);
    const { deps, out, err } = makeDeps(root, fetch);
    const code = await runNewSeason(["inspect", "--season", "2027", "--file", name], deps);
    return { code, calls, text: [...out, ...err].join("\n") };
  };

  it("reports a top-level array: shape, counts, fields, null rates, prices, linking, verdict", async () => {
    const { code, calls, text } = await inspectFile(list2027({ unpriced: 2 }));
    expect(code).toBe(0);
    expect(calls).toEqual([]);
    expect(text).toMatch(/Top level: an array of records/);
    expect(text).toMatch(/Players: 125\./);
    expect(text).toMatch(/First player's fields: .*feed_id.*first_name/);
    expect(text).toMatch(/ {2}price: 100\.0%/);
    expect(text).toMatch(/ {2}price: 1\.6%/);
    expect(text).toMatch(/Prices \(123 priced\): min 123000, Q1 \d+, median \d+, Q3 \d+, max 316900; 25 at the minimum\./);
    expect(text).toMatch(/Linked to 2026 by feed_id: 100; new \(not in 2026\): 25\./);
    expect(text).toMatch(/Verdict: USABLE/);
  });

  it("reports an object holding the players under a key", async () => {
    const { text } = await inspectFile({ status: "ok", data: list2027() });
    expect(text).toMatch(/Top level: an object; the players are under the key "data"\./);
    expect(text).toMatch(/Players: 125\./);
  });

  it("reports an unexpected shape clearly", async () => {
    const { text } = await inspectFile({ status: "ok", message: "closed" });
    expect(text).toMatch(/neither an array nor an object holding a list of records \(found an object with keys message, status/);
    expect(text).toMatch(/Verdict: NOT USABLE/);
  });

  it("prints no player names or ids, and counts subscriber field names without their values", async () => {
    const { text } = await inspectFile(list2027({ extra: { own: 76.5432, be1: 98765, ppts: 4321 } }));
    expect(text).not.toMatch(/First\d+|Last\d+/);
    for (const id of [2000, 2042, 3000, 3024]) expect(text).not.toMatch(new RegExp(`\\b${id}\\b`));
    expect(text).toMatch(/Subscriber-only field names found \(removed; names only\): 3 \(be1, own, ppts\)\./);
    expect(text).not.toMatch(/76\.5432|98765|4321/);
  });

  it("says what an adapter would map, without guessing, for another shape", async () => {
    const nested = list2027().map((p) => ({
      player_id: p.id,
      name: { first: p.first_name, last: p.last_name },
      club: { code: "ADE" },
      feed_id: p.feed_id,
      pricing: { current: (p as { price?: number | null }).price },
    }));
    const { text } = await inspectFile(nested);
    expect(text).toMatch(/don't match the 2025\/2026 list shape/);
    expect(text).toMatch(/missing: id, first_name, last_name, team_id, team\.abbrev, positions, price/);
    expect(text).toMatch(/fields the records do have: club\.code, feed_id, name\.first, name\.last, player_id, pricing\.current/);
    expect(text).toMatch(/"id": "\?",/);
    expect(text).toMatch(/"feed_id": "feed_id",/);
    expect(text).toMatch(/Verdict: NOT READY: no usable records/);
    expect(text).not.toMatch(/First\d+/);
  });

  it("refuses a file outside scripts/output/ or data/", async () => {
    const { code, text } = await inspectFile(list2027(), "elsewhere/saved.json");
    expect(code).toBe(1);
    expect(text).toMatch(/--file must be inside/);
  });

  it("needs --file", async () => {
    const { deps, err } = makeDeps(root, fakeFetch([]).fetch);
    expect(await runNewSeason(["inspect", "--season", "2027"], deps)).toBe(2);
    expect(err.join("\n")).toMatch(/inspect needs --file/);
  });
});

// ---------------------------------------------------------------------------
// 6. The adapter hook
// ---------------------------------------------------------------------------

describe("the list adapter hook", () => {
  const nested = {
    player_id: 77,
    name: { first: "Ann", last: "Bee" },
    club: { id: 3, code: "CAR" },
    roles: [{ position: "DEF" }],
    ids: { champion: "CD_I1234" },
    pricing: { current: 250_000 },
    prev: { games: 12, avg: 71.5 },
    own: 5.5,
  };
  const mapping = {
    id: "player_id",
    first_name: "name.first",
    last_name: "name.last",
    team_id: "club.id",
    "team.abbrev": "club.code",
    positions: "roles",
    feed_id: "ids.champion",
    price: "pricing.current",
    previous_games: "prev.games",
    previous_average: "prev.avg",
  } as const;

  it("is off by default, with an empty mapping", () => {
    expect(LIST_ADAPTER_ENABLED).toBe(false);
    expect(LIST_ADAPTER_MAPPING).toEqual({});
    expect(activeAdapter()).toBeNull();
  });

  it("maps a nested shape field to field (pure; unmapped and missing fields left out)", () => {
    const adapted = applyMapping(nested, { ...mapping, locked: "flags.locked" });
    expect(adapted).toEqual({
      id: 77,
      first_name: "Ann",
      last_name: "Bee",
      team_id: 3,
      team: { abbrev: "CAR" },
      positions: [{ position: "DEF" }],
      feed_id: "CD_I1234",
      price: 250_000,
      previous_games: 12,
      previous_average: 71.5,
    });
    expect(nested.name.first).toBe("Ann");
    expect(adaptRecord(nested, {})).toEqual({});
  });

  it("feeds the players pipeline once enabled, with subscriber fields stripped", () => {
    const removed = new Set<string>();
    const shape = prepareRecords([nested], (raw) => adaptRecord(raw, mapping), removed);
    expect(shape.kind).toBe("array");
    expect(removed).toEqual(new Set(["own"]));
    const report = inspectList({
      data: [nested],
      season: 2027,
      priorSeason: 2026,
      priorFeedIds: new Set(["1234"]),
      adapter: (raw) => adaptRecord(raw, mapping),
    });
    expect(report.lines.join("\n")).toMatch(/Linked to 2026 by feed_id: 1; new \(not in 2026\): 0\./);
    expect(locateRecords("nope").kind).toBe("unknown");
  });
});
