import { describe, expect, it } from "vitest";

import { anchorForFirstRound, parseSnapshotAnchor, type SnapshotAnchor } from "@/lib/newSeason/anchor";
import { latestSnapshotAnchor } from "@/lib/newSeason/anchorFile";
import {
  PRE_DEBUT_ROOKIE_SCORE,
  priorSeasonPoolAverage,
  priorSeasonProjection,
  projectionBasis,
  projectScore,
  usesLastSeason,
  type ProjectionMethod,
} from "@/lib/planner/projectScore";
import { CURRENT_SEASON_FULL_GAMES, PRIOR_SEASON_SHRINK_GAMES, PRIOR_SEASON_SHRINK_TARGET } from "@/lib/planner/projectionConfig";
import { calculateScaledPlayerPrice } from "@/lib/priceEngine/calculateScaledPlayerPrice";
import { calculateScaledRoundPrices } from "@/lib/priceEngine/calculateScaledRoundPrices";
import { estimateScaledRoundContexts } from "@/lib/priceEngine/estimateScaledRoundContexts";
import { homeBannerText } from "@/lib/season/homeBanner";
import type { Player } from "@/types/player";

import { tempRoot, writeFile } from "./helpers";

const POOL = 70;
const METHODS: ProjectionMethod[] = ["seasonAverage", "seasonAverageRookie50", "seasonAverageRookie50Matchup"];

function player(id: number, prevGames: number, prevAvg: number, scores: (number | null)[] = [], price = 500_000, team = "CAR"): Player {
  return {
    id, championDataId: null, name: `P${id}`, team, teamName: team, positions: ["MID"], price,
    games: scores.filter((s) => s !== null).length, average: 0, average3: 0, average5: 0, recentScores: [],
    history: [
      { round: 0, score: null, price, priceChange: null, games: 0, opponent: null, homeAway: null },
      ...scores.map((score, i) => ({ round: i + 1, score, price, priceChange: 0, games: score === null ? 0 : 1, opponent: null, homeAway: null as null })),
    ],
    breakeven: 0, ownership: null, previousGames: prevGames, previousAverage: prevAvg, active: true, availability: null,
  };
}

describe("the prior-season fallback in 2027 (shrunk toward 50)", () => {
  it("pulls a returning player with few games toward 50, not the pool", () => {
    // 1 game at 24: w = 1/9, so about 47 (toward the pool of ~72 it would be about 67).
    const oneGame = priorSeasonProjection(player(1, 1, 24), POOL, 2027)!;
    expect(oneGame).toBeCloseTo((1 / 9) * 24 + (8 / 9) * 50, 9);
    expect(oneGame).toBeCloseTo(47.1, 1);
    expect(projectScore(player(1, 1, 24), 1, -1, { method: "seasonAverageRookie50Matchup", poolAverage: POOL, season: 2027, matchup: () => 3 })).toBeCloseTo(oneGame + 3, 9);
    expect(priorSeasonProjection(player(1, 1, 24), POOL, 2026)!).toBeGreaterThan(60);
  });

  it("keeps a regular close to his own average", () => {
    const regular = priorSeasonProjection(player(2, 20, 100), POOL, 2027)!;
    expect(regular).toBeCloseTo((20 / 28) * 100 + (8 / 28) * 50, 9);
    expect(regular).toBeGreaterThan(85);
    expect(priorSeasonProjection(player(3, 24, 100), POOL, 2027)!).toBeGreaterThan(87);
  });

  it("is a named per-season setting: 2026 the pool average, 2027 50", () => {
    expect(PRIOR_SEASON_SHRINK_TARGET).toEqual({ 2026: "pool", 2027: 50 });
  });
});

describe("the prior-season fallback", () => {
  it("shrinks last season's average toward the pool by w = g / (g + 8), in all three methods", () => {
    // Pinned to 2026, whose target is the pool average (PRIOR_SEASON_SHRINK_TARGET).
    const p = player(1, 22, 110);
    const w = 22 / (22 + PRIOR_SEASON_SHRINK_GAMES);
    const expected = w * 110 + (1 - w) * POOL;
    expect(PRIOR_SEASON_SHRINK_GAMES).toBe(8);
    expect(priorSeasonProjection(p, POOL, 2026)).toBeCloseTo(expected, 9);
    for (const method of METHODS) {
      expect(projectScore(p, 1, -1, { method, poolAverage: POOL, season: 2026, matchup: () => 0 })).toBeCloseTo(expected, 9);
    }
    // The matchup method still adds the opponent to it.
    expect(projectScore(p, 1, -1, { method: "seasonAverageRookie50Matchup", poolAverage: POOL, season: 2026, matchup: () => 4 })).toBeCloseTo(expected + 4, 9);
    // Few games last season: pulled harder toward the pool.
    expect(priorSeasonProjection(player(2, 2, 110), POOL, 2026)).toBeCloseTo((2 / 10) * 110 + (8 / 10) * POOL, 9);
    expect(projectionBasis(p, -1)).toBe("lastSeason");
  });

  it("keeps a player with no history at all at 50 in every method, with no matchup", () => {
    const rookie = player(3, 0, 0);
    for (const method of METHODS) {
      expect(projectScore(rookie, 1, -1, { method, poolAverage: POOL, matchup: () => 9 })).toBe(PRE_DEBUT_ROOKIE_SCORE);
    }
    expect(projectionBasis(rookie, -1)).toBe("rookie50");
    expect(usesLastSeason("rookie50")).toBe(false);
  });

  it("blends by games played, and the current season takes over completely at 3 games", () => {
    const prior = priorSeasonProjection(player(4, 22, 110), POOL)!;
    const one = player(4, 22, 110, [60]);
    const two = player(4, 22, 110, [60, 90]);
    const three = player(4, 22, 110, [60, 90, 120]);
    expect(CURRENT_SEASON_FULL_GAMES).toBe(3);
    expect(projectScore(one, 5, 1, { poolAverage: POOL })).toBeCloseTo((1 / 3) * 60 + (2 / 3) * prior, 9);
    expect(projectScore(two, 5, 2, { poolAverage: POOL })).toBeCloseTo((2 / 3) * 75 + (1 / 3) * prior, 9);
    expect(projectScore(three, 5, 3, { poolAverage: POOL })).toBe(90);
    expect(projectionBasis(two, 2)).toBe("blend");
    expect(projectionBasis(three, 3)).toBe("current");
    // A rookie's own games count at once (nothing to blend with).
    expect(projectScore(player(5, 0, 0, [70]), 5, 1, { poolAverage: POOL })).toBe(70);
  });

  it("lets overrides win in the Trade Planner's price paths", async () => {
    const { createPriceProjector } = await import("@/lib/planner/pricePaths");
    const p = player(6, 22, 110);
    const fixtures = [0, 1, 2].map((round) => ({ round, homeTeam: "CAR", awayTeam: "RIC" }));
    const plain = createPriceProjector({ players: [p], contexts: new Map(), fixtures, completedRound: -1, lastRound: 2, projection: { poolAverage: POOL } });
    const overridden = createPriceProjector({
      players: [p], contexts: new Map(), fixtures, completedRound: -1, lastRound: 2,
      scoreOverrides: { [p.id]: { 1: 33 } }, projection: { poolAverage: POOL },
    });
    expect(plain.getPath(p.id)[1].score).toBeCloseTo(priorSeasonProjection(p, POOL)!, 9);
    expect(overridden.getPath(p.id)[1]).toMatchObject({ score: 33, overridden: true });
    expect(overridden.getPath(p.id)[0].score).toBeCloseTo(priorSeasonProjection(p, POOL)!, 9);
  });

  it("uses a games-weighted pool average", () => {
    expect(priorSeasonPoolAverage([player(7, 10, 100), player(8, 30, 60), player(9, 0, 0)])).toBe((1000 + 1800) / 40);
    expect(priorSeasonPoolAverage([player(9, 0, 0)])).toBeNull();
  });
});

describe("the anchor total from the latest snapshot", () => {
  const anchor = (over: Partial<SnapshotAnchor> = {}): SnapshotAnchor => ({
    season: 2027, snapshot: "2027-01-20-launch.json", label: "launch", takenAt: "", poolTotal: 9_000_000, playerCount: 10, priceRound: 0, ...over,
  });

  it("applies while the snapshot's prices are the ones before the first projected round", () => {
    expect(anchorForFirstRound(anchor(), 0)).toBe(9_000_000);
    expect(anchorForFirstRound(anchor(), 1)).toBe(9_000_000);
    expect(anchorForFirstRound(anchor(), 5)).toBeNull();
    expect(anchorForFirstRound(anchor({ priceRound: 4 }), 5)).toBe(9_000_000);
    expect(anchorForFirstRound(null, 0)).toBeNull();
    expect(parseSnapshotAnchor(JSON.stringify(anchor()), 2027)?.poolTotal).toBe(9_000_000);
    expect(parseSnapshotAnchor(JSON.stringify(anchor()), 2026)).toBeNull();
    expect(parseSnapshotAnchor("", 2027)).toBeNull();
  });

  it("reads the latest snapshot's pool total and price round from the folder", () => {
    const root = tempRoot();
    const snap = (takenAt: string, poolTotal: number) => ({
      version: 1, season: 2027, label: "launch", date: "", takenAt, playerCount: 1, poolTotal, priceSource: "player-details",
      previousSnapshot: null, newSincePrevious: [], withoutPrice: [], players: [{ id: 1, feedId: null, name: "", team: null, price: poolTotal, priceRound: 0 }],
    });
    writeFile(root, "snaps/2027-01-20-launch.json", snap("2027-01-20T01:00:00Z", 1_000_000));
    writeFile(root, "snaps/2027-03-05-march.json", snap("2027-03-05T01:00:00Z", 1_200_000));
    expect(latestSnapshotAnchor(`${root}/snaps`)).toMatchObject({ snapshot: "2027-03-05-march.json", poolTotal: 1_200_000, priceRound: 0 });
    expect(latestSnapshotAnchor(`${root}/missing`)).toBeNull();
  });

  it("drives the first projected price changes (after the third game) on launch day, synthetic data", () => {
    // 60 returning players at $470k (2 teams, all play every round from Round 0;
    // enough for the k guard's 50), and 2 debutants who aren't assumed to play.
    // Nothing has been played yet.
    const players = [
      ...Array.from({ length: 60 }, (_, i) => player(100 + i, 20, 60 + (i % 20) * 2, [], 470_000, i % 2 ? "CAR" : "RIC")),
      player(200, 0, 0, [], 230_000),
      player(201, 0, 0, [], 230_000),
    ];
    const pool = priorSeasonPoolAverage(players);
    const base = {
      players,
      firstRound: 0,
      lastRound: 3,
      baseMagicNumber: 5412.15,
      teamHasGame: () => true,
      fallbackScore: (p: Player) => priorSeasonProjection(p, pool),
    };
    const dataTotal = 60 * 470_000 + 2 * 230_000;
    const snapshotTotal = dataTotal + 300_000; // a player in the snapshot but not the data

    const withSnapshot = estimateScaledRoundContexts({ ...base, anchorTotal: snapshotTotal });
    const withoutSnapshot = estimateScaledRoundContexts(base);

    // Rounds 0 and 1: under three games, so no price changes (k = 1, nothing in the pool).
    expect(withSnapshot.get(0)!.anchorTotal).toBe(snapshotTotal);
    expect(withSnapshot.get(0)!.poolRawSum).toBe(0);
    expect(withSnapshot.get(1)!.anchorTotal).toBe(snapshotTotal);
    expect(withoutSnapshot.get(0)!.anchorTotal).toBe(dataTotal);

    // Round 2 is everyone's third game: the first price changes.
    const r2 = withSnapshot.get(2)!;
    expect(r2.kGuarded).toBe(false);
    expect(r2.eligibleCount).toBe(60);
    const inputs = players.map((p) => {
      const returning = p.previousGames > 0;
      return {
        playerId: p.id,
        oldPrice: p.price,
        category: returning ? ("eligible" as const) : ("didNotPlay" as const),
        threeRoundAverage: returning ? (priorSeasonProjection(p, pool) as number) : 0,
      };
    });
    const expected = calculateScaledRoundPrices({ players: inputs, baseMagicNumber: 5412.15, anchorTotal: snapshotTotal });
    expect(r2.anchorTotal).toBe(snapshotTotal);
    expect(r2.k).toBeCloseTo(expected.k, 12);
    expect(r2.k).not.toBeCloseTo(withoutSnapshot.get(2)!.k, 6);

    // A player's own projected price that round uses the snapshot-anchored k.
    const p = players[5];
    const projected = priorSeasonProjection(p, pool) as number;
    const own = calculateScaledPlayerPrice({ context: r2, playerId: p.id, oldPrice: p.price, previousScores: [projected, projected], score: projected });
    expect(own.k).toBeCloseTo(expected.k, 12);
    expect(own.price).toBe(expected.players.find((row) => row.playerId === p.id)!.predictedPrice);
  });
});

describe("the home banner", () => {
  it("only says the fixtures are in when they are", () => {
    expect(homeBannerText({ season: 2027, playersState: "none", hasFixtures: true })).toBe(
      "2027 fixtures are in. Prices and players open when AFL SuperCoach launches.",
    );
    expect(homeBannerText({ season: 2027, playersState: "none", hasFixtures: false })).toBe(
      "Fixtures are coming. Prices and players open when AFL SuperCoach launches.",
    );
    expect(homeBannerText({ season: 2027, playersState: "beforeRound1", hasFixtures: true })).toBe(
      "2027 fixtures are in. 2027 prices are in. Before Round 1: projections use last season's averages.",
    );
  });
});
