import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { beforeEach, describe, expect, it } from "vitest";

import {
  estimateFromLaunchPrices,
  estimateFromPriceChanges,
  playersFromDetails,
  quantile,
  updateBaseMnFile,
  emptyBaseMnFile,
} from "@/lib/newSeason/baseMn";
import { runNewSeason } from "@/lib/newSeason/cli";
import type { ListEntry } from "@/lib/newSeason/playersList";
import type { SnapshotFile } from "@/lib/newSeason/snapshot";

import type { Player } from "@/types/player";

import { fakeFetch, makeDeps, tempRoot, writeFile } from "./helpers";

const TRUE_MN = 5450;

/** A small deterministic random number generator, so the tests never flake. */
function rng(seed: number) {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

const round100 = (value: number) => Math.round(value / 100) * 100;

function launchData({ outliers }: { outliers: number }) {
  const random = rng(7);
  const list = new Map<number, ListEntry>();
  const players: SnapshotFile["players"] = [];

  for (let id = 1; id <= 300; id += 1) {
    const average = 40 + random() * 80;
    const games = id % 10 === 0 ? 8 : 15 + Math.floor(random() * 8); // every 10th: too few games
    // Prices are rounded to $100, plus up to $300 of noise (2026 launch prices sit within about $1 of baseMN x average).
    let price = round100(TRUE_MN * average + (random() - 0.5) * 600);
    if (id <= outliers) price = round100(price * 0.7); // e.g. a long-injury discount
    list.set(id, {
      id, firstName: "P", lastName: String(id), team: "ADE", teamId: 1, positions: null, feedId: String(id),
      active: true, locked: false, injuryStatus: null, playedStatus: null,
      previousGames: games, previousAverage: Math.round(average * 100) / 100, previousTotal: null, price: null,
    });
    players.push({ id, feedId: String(id), name: `P ${id}`, team: "ADE", price, priceRound: 0 });
  }

  const snapshot = {
    version: 1, season: 2027, label: "launch", date: "2027-01-20", takenAt: "2027-01-20T01:00:00.000Z",
    playerCount: players.length, poolTotal: 0, priceSource: "player-details", previousSnapshot: null,
    newSincePrevious: [], withoutPrice: [], players,
  } as SnapshotFile;
  return { list, snapshot };
}

describe("base-mn from launch prices", () => {
  it("recovers a known baseMN from noisy, rounded prices with outliers", () => {
    const { list, snapshot } = launchData({ outliers: 12 });
    const estimate = estimateFromLaunchPrices({ snapshotName: "2027-01-20-launch.json", snapshot, list, prior: new Map() })!;

    expect(Math.abs(estimate.median - TRUE_MN)).toBeLessThan(5);
    expect(estimate.playersUsed).toBe(270);
    expect(estimate.excluded.tooFewGames).toBe(30);
    expect(estimate.mostDeviant).toHaveLength(10);
    // The discounted players are the most deviant ones.
    expect(estimate.mostDeviant.every((d) => d.id <= 12)).toBe(true);
    expect(estimate.mostDeviant[0].offBy).toBeLessThan(-1000);
    expect(estimate.wideSpread).toBe(false);
  });

  it("flags a wide spread (IQR over 20)", () => {
    const { list, snapshot } = launchData({ outliers: 120 });
    const estimate = estimateFromLaunchPrices({ snapshotName: "x", snapshot, list, prior: new Map() })!;
    expect(estimate.iqr).toBeGreaterThan(20);
    expect(estimate.wideSpread).toBe(true);
  });

  it("uses our last-season data (by feed_id) when the list has no previous totals, and skips non-launch prices", () => {
    const { list, snapshot } = launchData({ outliers: 0 });
    for (const entry of list.values()) {
      entry.previousGames = null;
      entry.previousAverage = null;
    }
    snapshot.players[0].priceRound = 3;
    const prior = new Map(
      snapshot.players.map((p) => [p.feedId as string, { id: p.id, name: "", team: null, positions: null, games: 20, average: p.price / TRUE_MN }]),
    );
    const estimate = estimateFromLaunchPrices({ snapshotName: "x", snapshot, list, prior })!;
    expect(estimate.averageSource).toEqual({ list: 0, lastSeasonData: 299 });
    expect(estimate.excluded.notLaunchPrice).toBe(1);
    expect(estimate.median).toBeCloseTo(TRUE_MN, 6);
  });

  it("matches 2026: its own round 0 prices against 2025 averages give about 5412", () => {
    // Offline check on committed data (no network): the method lands within
    // $1 of the backtested 5412.15.
    const dir = "data/2026/player-details";
    const ratios: number[] = [];
    for (const file of readdirSync(dir)) {
      if (!/^\d+\.json$/.test(file)) continue;
      const d = JSON.parse(readFileSync(path.join(dir, file), "utf8"));
      const r0 = d.player_stats?.find((s: { round: number }) => s.round === 0);
      if (r0?.price && d.previous_games >= 15 && d.previous_average > 0) ratios.push(r0.price / d.previous_average);
    }
    ratios.sort((a, b) => a - b);
    expect(ratios.length).toBeGreaterThan(300);
    expect(Math.abs(quantile(ratios, 0.5) - 5412.15)).toBeLessThan(1);
  });
});

describe("base-mn from price changes (later in the season)", () => {
  /** Histories priced by the scaled model itself: newPrice = k(0.75 old + 0.25 baseMN avg3), to $100. */
  function modelPlayers(): Player[] {
    const random = rng(11);
    const ks = [1, 1, 1, 0.985, 0.99, 0.995, 0.98, 0.992];
    return Array.from({ length: 200 }, (_, i) => {
      const scores: number[] = [];
      let price = round100(TRUE_MN * (40 + random() * 80));
      const history = [{ round: 0, score: null as number | null, price }];
      for (let round = 1; round <= 7; round += 1) {
        const score = Math.round(30 + random() * 100);
        scores.push(score);
        if (scores.length >= 3) {
          const avg3 = (scores.at(-1)! + scores.at(-2)! + scores.at(-3)!) / 3;
          price = round100(ks[round] * (0.75 * price + 0.25 * TRUE_MN * avg3));
        }
        history.push({ round, score, price });
      }
      return { id: i + 1, history } as unknown as Player;
    });
  }

  it("recovers baseMN round by round, whatever k is", () => {
    const estimate = estimateFromPriceChanges(modelPlayers(), { lastRound: 7, source: "test" })!;
    expect(estimate.rounds.map((r) => r.round)).toEqual([3, 4, 5, 6, 7]);
    for (const round of estimate.rounds) expect(Math.abs(round.baseMagicNumber - TRUE_MN)).toBeLessThan(10);
    expect(Math.abs(estimate.pooled.baseMagicNumber - TRUE_MN)).toBeLessThan(5);
  });

  it("reads the public details' player_stats (score only when the player played)", () => {
    const players = playersFromDetails(
      new Map([[7, { player_stats: [{ round: 1, points: 0, games: 0, price: 300000 }, { round: 0, points: 0, games: 0, price: 300000 }, { round: 2, points: 88, games: 1, price: 300000 }] }]]),
    );
    expect(players[0].history).toEqual([
      { round: 0, score: null, price: 300000 },
      { round: 1, score: null, price: 300000 },
      { round: 2, score: 88, price: 300000 },
    ]);
  });
});

describe("the base-mn file", () => {
  it("keeps both methods, selects launch prices by default and prints the difference", () => {
    const launch = { median: 5450.2 } as Parameters<typeof updateBaseMnFile>[1]["launch"];
    const changes = { pooled: { baseMagicNumber: 5452.7, samples: 400 } } as Parameters<typeof updateBaseMnFile>[1]["changes"];
    const result = updateBaseMnFile(emptyBaseMnFile(2027), { launch, changes, select: null, now: new Date(0) });
    expect("file" in result && result.file).toMatchObject({ baseMagicNumber: 5450.2, selected: "launch-prices", difference: 2.5 });

    const chosen = updateBaseMnFile(emptyBaseMnFile(2027), { launch, changes, select: "price-changes", now: new Date(0) });
    expect("file" in chosen && chosen.file.baseMagicNumber).toBe(5452.7);
    expect(updateBaseMnFile(emptyBaseMnFile(2027), { launch: null, changes: null, select: null, now: new Date(0) })).toEqual({
      error: "Neither method has data yet: nothing to write.",
    });
  });

  let root: string;
  beforeEach(() => {
    root = tempRoot();
  });

  it("is written by the command from the launch snapshot, and never replaces a backtested value without --force", async () => {
    const { list, snapshot } = launchData({ outliers: 3 });
    writeFile(root, "data/2027/players-list.json", { version: 1, season: 2027, fetchedAt: "", source: "", count: list.size, players: [...list.values()] });
    writeFile(root, "data/2027/snapshots/2027-01-20-launch.json", snapshot);
    const { fetch } = fakeFetch([]);
    const { deps, out } = makeDeps(root, fetch);

    expect(await runNewSeason(["base-mn", "--season", "2027"], deps)).toBe(0);
    const file = JSON.parse(readFileSync(path.join(root, "data/2027/base-mn.json"), "utf8"));
    expect(file.selected).toBe("launch-prices");
    expect(Math.abs(file.baseMagicNumber - TRUE_MN)).toBeLessThan(5);
    expect(file.methods.launchPrices.mostDeviant).toHaveLength(10);
    expect(out.join("\n")).toMatch(/no code constant was changed/);

    writeFile(root, "data/2026/base-mn.json", JSON.parse(readFileSync("data/2026/base-mn.json", "utf8")));
    const guarded = makeDeps(root, fetch);
    expect(await runNewSeason(["base-mn", "--season", "2026"], guarded.deps)).toBe(1);
    expect(guarded.err[0]).toMatch(/backtested value \(5412.15\); not replaced without --force/);
  });
});
