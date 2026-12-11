import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { PROBE_MAX_REQUESTS, runNewSeason } from "@/lib/newSeason/cli";
import { rawFixtureToCsv, validateRawFixtures } from "@/lib/newSeason/fixtures";
import { fixtureRoundUrl, playerDetailUrl, playersListUrl } from "@/lib/newSeason/sources";

import { fakeFetch, makeDeps, priorPlayers, rawPlayer, tempRoot, writeFile } from "./helpers";

const read = (root: string, rel: string) => JSON.parse(readFileSync(path.join(root, rel), "utf8"));
const detail = (id: number, price: number, extra: Record<string, unknown> = {}) => ({
  id,
  first_name: `First${id}`,
  last_name: `Last${id}`,
  player_stats: [{ round: 0, price, points: 0, games: 0, ppts: 50 }],
  ...extra,
});

let root: string;

beforeEach(() => {
  root = tempRoot();
  writeFile(root, "data/2026/players-normalised.json", priorPlayers([1001, 1002, 1003]));
});

function seedList(ids = [1, 2, 3]) {
  writeFile(root, "data/2027/players-list.json", {
    version: 1,
    season: 2027,
    fetchedAt: "2027-01-20T00:00:00.000Z",
    source: playersListUrl(2027),
    count: ids.length,
    players: ids.map((id) => ({
      id, firstName: `First${id}`, lastName: `Last${id}`, team: "ADE", teamId: 1, positions: null,
      feedId: String(1000 + id), active: true, locked: false, injuryStatus: null, playedStatus: null,
      previousGames: 20, previousAverage: 80, previousTotal: 1600, price: null,
    })),
  });
}

describe("--dry-run makes no requests and writes nothing", () => {
  it.each([
    ["probe"],
    ["players"],
    ["details"],
    ["fixtures"],
    ["snapshot", "--label", "launch"],
    ["base-mn"],
  ])("%s", async (...command) => {
    seedList();
    const before = readdirSync(path.join(root, "data/2027"));
    const { fetch } = fakeFetch([]);
    const { deps, out } = makeDeps(root, fetch);

    const code = await runNewSeason([...command, "--season", "2027", "--dry-run"], deps);

    expect(fetch).not.toHaveBeenCalled();
    expect(readdirSync(path.join(root, "data/2027"))).toEqual(before);
    expect(existsSync(path.join(root, "scripts"))).toBe(false);
    if (command[0] === "fixtures") {
      expect(deps.runFixtureDownloader).toHaveBeenCalledWith(["--season", "2027", "--dry-run"]);
    } else {
      expect(deps.runFixtureDownloader).not.toHaveBeenCalled();
    }
    if (command[0] !== "base-mn") expect(code).toBe(0);
    // fixtures: the downloader (mocked here) prints its own dry run.
    if (command[0] !== "fixtures") expect(out.join("\n")).toMatch(/Dry run|Neither method|no estimate/);
  });

  it("the details dry run lists the URLs it would request", async () => {
    seedList([1, 2]);
    const { fetch } = fakeFetch([]);
    const { deps, out } = makeDeps(root, fetch);
    await runNewSeason(["details", "--season", "2027", "--dry-run"], deps);
    expect(out).toContain(`  ${playerDetailUrl(2027, 1)}`);
    expect(out[0]).toMatch(/Dry run: 2 request\(s\) \(none made\)/);
  });
});

describe("probe", () => {
  const list = [rawPlayer(41, 1001), rawPlayer(2, 1002)];

  it("makes 3 requests: the list, one player linked to 2026, one fixture round; saves raw responses without subscriber fields", async () => {
    const { fetch, calls } = fakeFetch([
      [playersListUrl(2027), { status: 200, body: list }],
      [playerDetailUrl(2027, 41), { status: 200, body: detail(41, 612300) }],
      [fixtureRoundUrl(2027, 1), { status: 200, body: [{ id: 1 }] }],
    ]);
    const { deps, out } = makeDeps(root, fetch);

    expect(await runNewSeason(["probe", "--season", "2027"], deps)).toBe(0);
    expect(calls).toHaveLength(3);

    const dir = path.join(root, "scripts/output/new-season/2027");
    const [run] = readdirSync(dir);
    const summary = read(dir, `${run}/summary.json`);
    expect(summary.detail.startingPrice).toBe(612300);
    expect(summary.ids.sameIdAsPrior).toBe(0);
    expect(summary.ids.verdict).toMatch(/mostly new/);
    expect(summary.listHas).toMatchObject({ team: true, feedId: true, previousTotals: true, price: false });
    expect(readFileSync(path.join(dir, run, "player-41.json"), "utf8")).not.toContain("ppts");
    expect(summary.subscriberFieldsRemoved).toEqual(["ppts"]);
    expect(out.join("\n")).toMatch(/Nothing else was changed/);
    expect(existsSync(path.join(root, "data/2027"))).toBe(false);
  });

  it(`never makes more than ${PROBE_MAX_REQUESTS} requests, retries included`, async () => {
    // Every request fails with 503: the list uses 4 attempts, the fixture
    // round would use 4 more, and the cap stops the run at 6.
    const { fetch, calls } = fakeFetch([[/./, { status: 503 }]]);
    const { deps, err } = makeDeps(root, fetch);
    expect(await runNewSeason(["probe", "--season", "2027"], deps)).toBe(1);
    expect(calls).toHaveLength(PROBE_MAX_REQUESTS);
    expect(err.join("\n")).toMatch(/Request cap reached \(6\)/);
  });

  it("stops on 429 after the first request and keeps a partial summary", async () => {
    const { fetch, calls } = fakeFetch([[playersListUrl(2027), { status: 429 }]]);
    const { deps, err } = makeDeps(root, fetch);
    expect(await runNewSeason(["probe", "--season", "2027"], deps)).toBe(1);
    expect(calls).toHaveLength(1);
    expect(err.join("\n")).toMatch(/Stopped: HTTP 429/);
  });
});

describe("details", () => {
  it("downloads listed players only, skips saved ones, strips subscriber fields, and resumes", async () => {
    seedList([1, 2, 3]);
    writeFile(root, "data/2027/player-details/1.json", detail(1, 100000));
    const { fetch, calls } = fakeFetch([
      [playerDetailUrl(2027, 2), { status: 200, body: detail(2, 200000) }],
      [playerDetailUrl(2027, 3), { status: 200, body: detail(3, 300000) }],
    ]);
    const { deps } = makeDeps(root, fetch);

    expect(await runNewSeason(["details", "--season", "2027"], deps)).toBe(0);
    expect(calls).toEqual([playerDetailUrl(2027, 2), playerDetailUrl(2027, 3)]);
    expect(readFileSync(path.join(root, "data/2027/player-details/2.json"), "utf8")).not.toContain("ppts");

    const again = fakeFetch([]);
    expect(await runNewSeason(["details", "--season", "2027"], makeDeps(root, again.fetch).deps)).toBe(0);
    expect(again.calls).toEqual([]);
  });

  it("stops the whole run on 401 and can be resumed later", async () => {
    seedList([1, 2, 3]);
    const { fetch, calls } = fakeFetch([
      [playerDetailUrl(2027, 1), { status: 200, body: detail(1, 100000) }],
      [playerDetailUrl(2027, 2), { status: 401 }],
    ]);
    const { deps, err } = makeDeps(root, fetch);
    expect(await runNewSeason(["details", "--season", "2027"], deps)).toBe(1);
    expect(calls).toHaveLength(2);
    expect(err.join("\n")).toMatch(/Saved 1 of 3 this run; re-run "details" later to resume/);
  });

  it("needs the players list first (ids are never guessed)", async () => {
    const { fetch } = fakeFetch([]);
    const { deps, err } = makeDeps(root, fetch);
    expect(await runNewSeason(["details", "--season", "2027"], deps)).toBe(1);
    expect(err[0]).toMatch(/run "players" first/);
  });
});

describe("snapshot", () => {
  it("records prices and the pool total, keeps history and never overwrites", async () => {
    seedList([1, 2]);
    writeFile(root, "data/2027/player-details/1.json", detail(1, 100000));
    writeFile(root, "data/2027/player-details/2.json", detail(2, 250000));
    const { fetch } = fakeFetch([]);

    const first = makeDeps(root, fetch);
    expect(await runNewSeason(["snapshot", "--label", "launch", "--season", "2027"], first.deps)).toBe(0);
    const launch = read(root, "data/2027/snapshots/2027-01-20-launch.json");
    expect(launch).toMatchObject({ playerCount: 2, poolTotal: 350000, priceSource: "player-details", previousSnapshot: null });

    // March: a new player, and the same day and label again.
    seedList([1, 2, 3]);
    writeFile(root, "data/2027/player-details/3.json", detail(3, 123400));
    const later = makeDeps(root, fetch, { now: () => new Date(2027, 0, 20, 15, 0, 0) });
    await runNewSeason(["snapshot", "--label", "launch", "--season", "2027"], later.deps);
    const second = read(root, "data/2027/snapshots/2027-01-20-launch-2.json");
    expect(second.newSincePrevious).toEqual([{ id: 3, name: "First3 Last3", team: "ADE", price: 123400 }]);
    expect(second.previousSnapshot).toBe("2027-01-20-launch.json");
    expect(read(root, "data/2027/snapshots/2027-01-20-launch.json")).toEqual(launch);

    const march = makeDeps(root, fetch, { now: () => new Date(2027, 2, 5, 12) });
    await runNewSeason(["snapshot", "--label", "march", "--season", "2027"], march.deps);
    expect(readdirSync(path.join(root, "data/2027/snapshots")).sort()).toEqual([
      "2027-01-20-launch-2.json",
      "2027-01-20-launch.json",
      "2027-03-05-march.json",
    ]);
    expect(read(root, "data/2027/snapshots/2027-03-05-march.json").previousSnapshot).toBe("2027-01-20-launch-2.json");
  });

  it("rejects an unknown label", async () => {
    const { fetch } = fakeFetch([]);
    const { deps, err } = makeDeps(root, fetch);
    expect(await runNewSeason(["snapshot", "--label", "june", "--season", "2027"], deps)).toBe(2);
    expect(err[0]).toMatch(/--label must be one of launch, march, draft/);
  });
});

describe("fixtures", () => {
  it("the committed 2026 file passes the importer's checks, with byes derived", () => {
    const raw = JSON.parse(readFileSync("data/2026/fixtures-raw.json", "utf8"));
    const report = validateRawFixtures(raw, { season: 2026, firstRound: 0, finalRound: 24 });
    expect(report.errors).toEqual([]);
    expect(report.games.length).toBe(207);
    expect(Object.values(report.byesPerTeam).every((n) => n >= 1)).toBe(true);
    expect(rawFixtureToCsv(raw).split("\n")[0]).toBe("round,home,away,venue,kickoff");
  });

  it("validates after the download, and puts the previous file back when the new one fails", async () => {
    const good = JSON.parse(readFileSync("data/2026/fixtures-raw.json", "utf8"));
    writeFile(root, "data/2026/fixtures-raw.json", good);
    const broken = { ...good, rounds: [{ round: 1, response: [{ ...good.rounds[1].response[0], team2: good.rounds[1].response[0].team1 }] }] };
    const downloader = vi.fn(() => {
      writeFile(root, "data/2026/fixtures-raw.json", broken);
      return 0;
    });
    const { fetch } = fakeFetch([]);
    const { deps, err } = makeDeps(root, fetch, { runFixtureDownloader: downloader });

    expect(await runNewSeason(["fixtures", "--season", "2026"], deps)).toBe(1);
    expect(downloader).toHaveBeenCalledWith(["--season", "2026"]);
    expect(read(root, "data/2026/fixtures-raw.json")).toEqual(good);
    expect(err.join("\n")).toMatch(/the previous file was put back/);
    expect(readdirSync(path.join(root, "scripts/output/new-season/2026")).some((n) => n.startsWith("fixtures-rejected-"))).toBe(true);
  });

  it("--validate-only checks the saved file without downloading", async () => {
    writeFile(root, "data/2026/fixtures-raw.json", JSON.parse(readFileSync("data/2026/fixtures-raw.json", "utf8")));
    const { fetch } = fakeFetch([]);
    const { deps, out } = makeDeps(root, fetch);
    expect(await runNewSeason(["fixtures", "--season", "2026", "--validate-only"], deps)).toBe(0);
    expect(deps.runFixtureDownloader).not.toHaveBeenCalled();
    expect(out.join("\n")).toMatch(/Fixtures OK: 207 games in 25 rounds/);
    expect(out.join("\n")).toMatch(/Byes per team/);
  });
});

describe("status", () => {
  it("says what exists and the next command", async () => {
    seedList([1]);
    const { fetch } = fakeFetch([]);
    const { deps, out } = makeDeps(root, fetch);
    expect(await runNewSeason(["status", "--season", "2027"], deps)).toBe(0);
    expect(out.join("\n")).toMatch(/players list: {4}1 players/);
    expect(out.join("\n")).toMatch(/phase: {11}preseason/);
    expect(out.at(-1)).toBe("Next: npm run new-season -- probe --season 2027");
  });

  it("defaults to ACTIVE_SEASON", async () => {
    const { fetch } = fakeFetch([]);
    const { deps, out } = makeDeps(root, fetch, { activeSeason: 2027 });
    await runNewSeason(["status"], deps);
    expect(out[0]).toBe("Season 2027 (the active season)");
  });
});
