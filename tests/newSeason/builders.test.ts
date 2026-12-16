import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";

import { beforeEach, describe, expect, it } from "vitest";

import { validatePlayers } from "@/lib/players/validatePlayers";

import { tempRoot, writeFile } from "./helpers";

const REPO = process.cwd();
const run = (cwd: string, script: string, ...args: string[]) =>
  spawnSync(process.execPath, ["--no-warnings", path.join(REPO, script), ...args], { cwd, encoding: "utf8" });

/** A launch-day 2027 detail: a real 2026 record, reshaped (round 0 only, new id). */
function detail2027(fromId: number, id: number, feedId: string, over: Record<string, unknown> = {}) {
  const real = JSON.parse(readFileSync(path.join(REPO, `data/2026/player-details/${fromId}.json`), "utf8"));
  const round0 = { ...real.player_stats.find((s: { round: number }) => s.round === 0), player_id: id, points: 0, games: 0 };
  return {
    ...real,
    id,
    feed_id: feedId,
    previous_games: 20,
    previous_average: 80.5,
    previous_total: 1610,
    player_stats: [round0],
    player_match_stats: [],
    ...over,
  };
}

const FIXTURES = {
  season: 2027,
  downloadedAt: "2027-01-20T00:00:00.000Z",
  rounds: [0, 1].map((round) => ({
    round,
    response: [
      { id: round * 10 + 1, season: "2027", round, kickoff: `2027-03-0${round + 5}T19:30:00+11:00`, location: "MCG",
        team1: { id: 3, abbrev: "CAR", name: "Carlton" }, team2: { id: 12, abbrev: "RIC", name: "Richmond" },
        team1_score: null, team2_score: null, status: "pre" },
    ],
  })),
};

let root: string;
const ids = [1, 2, 3];
const sources = [100, 357, 12];

beforeEach(() => {
  root = tempRoot();
  writeFile(root, "data/2027/players-list.json", {
    version: 1, season: 2027, fetchedAt: "", source: "", count: 3,
    players: ids.map((id) => ({ id, firstName: "", lastName: "", feedId: String(5000 + id) })),
  });
  ids.forEach((id, i) => writeFile(root, `data/2027/player-details/${id}.json`, detail2027(sources[i], id, String(5000 + id))));
  writeFile(root, "data/2027/fixtures-raw.json", FIXTURES);
});

describe("season-aware builders on synthetic 2027 inputs", () => {
  it("build players-complete.json from the list and details, then a valid players-normalised.json", () => {
    const complete = run(root, "scripts/buildPlayersDataset.mjs", "--season", "2027");
    expect(complete.status, complete.stderr).toBe(0);
    expect(complete.stdout).toMatch(/players from data[\\/]2027[\\/]players-list\.json/);

    const normalised = run(root, "scripts/build-players-normalised.ts", "--season", "2027");
    expect(normalised.status, normalised.stderr).toBe(0);
    expect(normalised.stdout).toMatch(/Players: 3/);
    expect(normalised.stdout).toMatch(/Prices as of Round 0/);

    const players = JSON.parse(readFileSync(path.join(root, "data/2027/players-normalised.json"), "utf8"));
    const { errors } = validatePlayers(players);
    expect(errors).toEqual([]);
    for (const p of players) {
      expect(p.price).toBeGreaterThan(0);
      expect(p.games).toBe(0);
      expect(p.previousGames).toBe(20);
      expect(p.previousAverage).toBe(80.5);
      expect(p.championDataId).toMatch(/^CD_I500\d$/);
    }
  });

  it("build a listed player with no detail file from the list alone (list-first)", () => {
    rmSync(path.join(root, "data/2027/player-details/2.json"));
    const list = JSON.parse(readFileSync(path.join(root, "data/2027/players-list.json"), "utf8"));
    list.players[1] = { ...list.players[1], firstName: "Ann", lastName: "Bee", team: "CAR", positions: ["MID"], price: 150_000 };
    writeFile(root, "data/2027/players-list.json", list);

    const complete = run(root, "scripts/buildPlayersDataset.mjs", "--season", "2027");
    expect(complete.status, complete.stderr).toBe(0);
    expect(complete.stdout).toMatch(/1 of 3 listed player\(s\) have no detail file/);

    const normalised = run(root, "scripts/build-players-normalised.ts", "--season", "2027");
    expect(normalised.status, normalised.stderr).toBe(0);
    expect(normalised.stdout).toMatch(/built 1 players from the list alone, 2 with details/);
    const players = JSON.parse(readFileSync(path.join(root, "data/2027/players-normalised.json"), "utf8"));
    expect(validatePlayers(players).errors).toEqual([]);
    expect(players.find((p: { id: number }) => p.id === 2)).toMatchObject({
      name: "Ann Bee", team: "CAR", positions: ["MID"], price: 150_000, games: 0, history: [], breakeven: null,
    });
  });

  it("refuse a listed player with neither details nor a list price", () => {
    expect(run(root, "scripts/buildPlayersDataset.mjs", "--season", "2027").status).toBe(0);
    const list = JSON.parse(readFileSync(path.join(root, "data/2027/players-list.json"), "utf8"));
    list.players.push({ id: 4, firstName: "No", lastName: "Price", feedId: "5004", price: null });
    list.count = 4;
    writeFile(root, "data/2027/players-list.json", list);

    const result = run(root, "scripts/build-players-normalised.ts", "--season", "2027");
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/1 player\(s\) have neither details nor a list price: No Price \(4\)/);
    expect(existsSync(path.join(root, "data/2027/players-normalised.json"))).toBe(false);
  });

  it("fail loudly on a missing price and on stale rounds", () => {
    const noPrice = detail2027(100, 1, "5001");
    noPrice.player_stats = [{ ...noPrice.player_stats[0], price: null }];
    writeFile(root, "data/2027/player-details/1.json", noPrice);
    const later = detail2027(357, 2, "5002");
    later.player_stats = [...later.player_stats, { ...later.player_stats[0], round: 1 }];
    writeFile(root, "data/2027/player-details/2.json", later);

    expect(run(root, "scripts/buildPlayersDataset.mjs", "--season", "2027").status).toBe(0);
    const result = run(root, "scripts/build-players-normalised.ts", "--season", "2027");
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/has no published price/);
    expect(result.stderr).toMatch(/aren't priced to Round 1 \(stale\)/);
  });

  it("fill last season's figures from our own data (by feed_id) when the public record has none", () => {
    writeFile(root, "data/2027/player-details/3.json", detail2027(12, 3, "5003", { previous_games: 0, previous_average: 0 }));
    writeFile(root, "data/2026/players-normalised.json", [{ id: 77, championDataId: "CD_I5003", games: 18, average: 91.234 }]);

    expect(run(root, "scripts/buildPlayersDataset.mjs", "--season", "2027").status).toBe(0);
    const result = run(root, "scripts/build-players-normalised.ts", "--season", "2027");
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toMatch(/Last-season figures filled from data\/2026 \(by feed_id\): 1/);
    const p3 = JSON.parse(readFileSync(path.join(root, "data/2027/players-normalised.json"), "utf8")).find((p: { id: number }) => p.id === 3);
    expect(p3).toMatchObject({ previousGames: 18, previousAverage: 91.23 });
  });

  it("the committed 2026 file passes the typed check", () => {
    const { errors, players } = validatePlayers(JSON.parse(readFileSync(path.join(REPO, "data/2026/players-normalised.json"), "utf8")));
    expect(errors).toEqual([]);
    expect(players).toHaveLength(812);
  });

  it("the 2026 details downloader stops at once on 403 (fetch stubbed: no network)", () => {
    writeFile(root, "data/2026/player-details/5.json", { id: 5, first_name: "A", last_name: "B" });
    writeFile(root, "data/2026/player-details/6.json", { id: 6, first_name: "C", last_name: "D" });
    writeFile(
      root,
      "stub-fetch.mjs",
      "globalThis.fetch = async (url) => { console.log('FETCH ' + url); return { status: 403, ok: false, statusText: 'Forbidden', json: async () => ({}) }; };",
    );
    const result = spawnSync(
      process.execPath,
      ["--no-warnings", "--import", `file:///${path.join(root, "stub-fetch.mjs").replace(/\\/g, "/")}`, path.join(REPO, "scripts/downloadPlayerDetails.mjs"), "--refresh"],
      { cwd: root, encoding: "utf8" },
    );
    expect(result.status).toBe(1);
    expect(result.stdout.match(/^FETCH /gm)).toHaveLength(1);
    expect(result.stderr).toMatch(/Stopped: HTTP 403 Forbidden for player 5/);
  });
});
