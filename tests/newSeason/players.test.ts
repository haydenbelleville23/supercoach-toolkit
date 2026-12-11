import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { beforeEach, describe, expect, it } from "vitest";

import { runNewSeason } from "@/lib/newSeason/cli";
import { diffPlayersList, buildPlayersListFile, findAnomalies, priorFromNormalised } from "@/lib/newSeason/playersList";
import { playersListUrl } from "@/lib/newSeason/sources";

import { fakeFetch, makeDeps, priorPlayers, rawPlayer, tempRoot, writeFile } from "./helpers";

const LIST = playersListUrl(2027);
const read = (root: string, rel: string) => JSON.parse(readFileSync(path.join(root, rel), "utf8"));

let root: string;

beforeEach(() => {
  root = tempRoot();
  // 2026: feed ids 1001-1020. Player 1003 played for ADE as a MID.
  writeFile(root, "data/2026/players-normalised.json", priorPlayers(Array.from({ length: 20 }, (_, i) => 1001 + i)));
});

const list = (n: number, extra: unknown[] = []) => [
  ...Array.from({ length: n }, (_, i) => rawPlayer(i + 1, 1001 + i)),
  ...extra,
];

async function runPlayers(body: unknown, args: string[] = []) {
  const { fetch, calls } = fakeFetch([[LIST, { status: 200, body }]]);
  const { deps, out, err } = makeDeps(root, fetch);
  const code = await runNewSeason(["players", "--season", "2027", ...args], deps);
  return { code, out, err, calls };
}

describe("players: the public list", () => {
  it("writes the allow-listed fields only, and diffs against 2026 by feed_id", async () => {
    const body = list(20, [
      rawPlayer(99, 7777), // a rookie: no 2026 match
    ]);
    (body[2] as Record<string, unknown>).team = { id: 2, abbrev: "BRL", name: "Brisbane" };
    (body[4] as Record<string, unknown>).ppts = 99; // a subscriber field: never stored
    const { code, out, calls } = await runPlayers(body);

    expect(code).toBe(0);
    expect(calls).toEqual([LIST]);
    const file = read(root, "data/2027/players-list.json");
    expect(file.count).toBe(21);
    expect(Object.keys(file.players[0]).sort()).toEqual(
      ["active", "feedId", "firstName", "id", "injuryStatus", "lastName", "locked", "playedStatus", "positions", "previousAverage", "previousGames", "previousTotal", "price", "team", "teamId"].sort(),
    );
    expect(JSON.stringify(file)).not.toContain("ppts");
    expect(out.join("\n")).toMatch(/Linked to 2026 by feed_id: 20/);
    expect(out.join("\n")).toMatch(/Not linked to 2026: 1: First99 Last99 \(99\)/);
    expect(out.join("\n")).toMatch(/Changed club since 2026: 1: First3 Last3 ADE -> BRL/);
    expect(readdirSync(path.join(root, "data/2027/additions"))).toEqual(["2027-01-20-players.json"]);
  });

  it("refuses to write on anomalies (and exits non-zero) unless --force", async () => {
    // Duplicate id and a missing feed_id.
    const body = list(20, [rawPlayer(5, 2005), rawPlayer(50, null)]);
    const refused = await runPlayers(body);
    expect(refused.code).toBe(1);
    expect(refused.err.join("\n")).toMatch(/Duplicate ids: 5/);
    expect(refused.err.join("\n")).toMatch(/1 player\(s\) have no feed_id: 50/);
    expect(existsSync(path.join(root, "data/2027/players-list.json"))).toBe(false);
    expect(existsSync(path.join(root, "data/2027/additions"))).toBe(false);

    const forced = await runPlayers(body, ["--force"]);
    expect(forced.code).toBe(0);
    expect(read(root, "data/2027/additions/2027-01-20-players.json").forced).toBe(true);
  });

  it("refuses a count drop of more than 10% against the saved list", async () => {
    expect((await runPlayers(list(20))).code).toBe(0);
    const dropped = await runPlayers(list(17));
    expect(dropped.code).toBe(1);
    expect(dropped.err.join("\n")).toMatch(/dropped from 20 to 17 \(15%/);
    expect(read(root, "data/2027/players-list.json").count).toBe(20);

    expect((await runPlayers(list(18))).code).toBe(0); // exactly 10%: allowed
  });

  it("is safe to re-run: the same list changes nothing but adds a dated report each time; March additions are reported", async () => {
    await runPlayers(list(20));
    const first = read(root, "data/2027/players-list.json");
    const again = await runPlayers(list(20));
    expect(again.code).toBe(0);
    expect(read(root, "data/2027/players-list.json").players).toEqual(first.players);
    expect(read(root, "data/2027/additions/2027-01-20-players-2.json").added).toEqual([]);

    const march = await runPlayers(list(20, [rawPlayer(30, 9001), rawPlayer(31, 1015)]));
    expect(march.code).toBe(0);
    const report = read(root, "data/2027/additions/2027-01-20-players-3.json");
    expect(report.added.map((p: { id: number }) => p.id)).toEqual([30, 31]);
    expect(report.unlinked.map((p: { id: number }) => p.id)).toEqual([30]);
    expect(readdirSync(path.join(root, "data/2027/additions"))).toHaveLength(3);
  });

  it("stops on 403 and writes nothing", async () => {
    const { fetch } = fakeFetch([[LIST, { status: 403 }]]);
    const { deps, err } = makeDeps(root, fetch);
    expect(await runNewSeason(["players", "--season", "2027"], deps)).toBe(1);
    expect(err.join("\n")).toMatch(/Stopped: HTTP 403/);
    expect(existsSync(path.join(root, "data/2027"))).toBe(false);
  });

  it("stops when the endpoint doesn't return a list", async () => {
    const result = await runPlayers({ message: "closed" });
    expect(result.code).toBe(1);
    expect(existsSync(path.join(root, "data/2027/players-list.json"))).toBe(false);
  });
});

describe("the list diff (pure)", () => {
  it("reports removals and position changes against the saved list", () => {
    const meta = { season: 2027, fetchedAt: "x", source: "x" };
    const before = buildPlayersListFile([rawPlayer(1, 1001, { positions: [{ position: "MID" }] }), rawPlayer(2, 1002)], meta).file;
    const after = buildPlayersListFile([rawPlayer(1, 1001, { positions: [{ position: "MID" }, { position: "FWD" }] })], meta).file;
    const diff = diffPlayersList(after, before, priorFromNormalised(priorPlayers([1001])), 2026);
    expect(diff.removed.map((p) => p.id)).toEqual([2]);
    expect(diff.positionChanges).toEqual([{ id: 1, name: "First1 Last1", from: "MID", to: "MID/FWD" }]);
    expect(diff.positionChangesSincePrior).toEqual([{ id: 1, name: "First1 Last1", from: "MID", to: "MID/FWD" }]);
    expect(findAnomalies([rawPlayer(1, 1001)], after, before, 0)).toEqual([
      "The player count dropped from 2 to 1 (50%, more than 10%).",
    ]);
  });
});
