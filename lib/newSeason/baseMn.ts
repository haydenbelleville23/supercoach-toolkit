/**
 * Estimating a season's base magic number (baseMN) for the scaled price
 * engine, written to data/{season}/base-mn.json (never to a code constant).
 *
 * 1. Launch prices: a starting price is about baseMN x last season's
 *    average, so for players with enough games last season,
 *    baseMN_i = price / average. The median is the estimate; the quartiles
 *    show the spread, and the most deviant players are listed (they may be
 *    priced by another rule, e.g. after a long injury or as a discount).
 * 2. Price changes (later, once players have three scores): the 3b/a
 *    regression from estimateBaseMagicNumber, round by round and pooled.
 */
import { buildScaledRoundInputs } from "@/lib/priceEngine/buildScaledRoundInputs";
import { estimateBaseMagicNumber, type BaseMagicNumberSample } from "@/lib/priceEngine/baseMagicNumber";

import type { Player } from "@/types/player";

import type { ListEntry, PriorPlayer } from "./playersList";
import type { SnapshotFile } from "./snapshot";

export const MIN_LAST_SEASON_GAMES = 15;
/** An interquartile range wider than this is flagged. */
export const WIDE_IQR = 20;
/** Rounds with fewer eligible price changes than this are skipped. */
export const MIN_ROUND_SAMPLES = 30;

const round2 = (value: number) => Math.round(value * 100) / 100;

/** Linear-interpolation quantile of sorted values (q from 0 to 1). */
export function quantile(sorted: readonly number[], q: number): number {
  if (sorted.length === 0) return NaN;
  const pos = (sorted.length - 1) * q;
  const low = Math.floor(pos);
  const high = Math.ceil(pos);
  return sorted[low] + (sorted[high] - sorted[low]) * (pos - low);
}

export interface LaunchPricesEstimate {
  method: "launch-prices";
  snapshot: string;
  minGames: number;
  playersUsed: number;
  /** Where last season's games and average came from. */
  averageSource: { list: number; lastSeasonData: number };
  excluded: { notLaunchPrice: number; tooFewGames: number; noAverage: number };
  median: number;
  q1: number;
  q3: number;
  iqr: number;
  wideSpread: boolean;
  /** The 10 players furthest from the median (by |baseMN_i - median|). */
  mostDeviant: { id: number; name: string; team: string | null; price: number; average: number; games: number; baseMN: number; offBy: number }[];
}

export function estimateFromLaunchPrices({
  snapshotName,
  snapshot,
  list,
  prior,
  minGames = MIN_LAST_SEASON_GAMES,
}: {
  snapshotName: string;
  snapshot: SnapshotFile;
  list: Map<number, ListEntry>;
  prior: Map<string, PriorPlayer>;
  minGames?: number;
}): LaunchPricesEstimate | null {
  const rows: LaunchPricesEstimate["mostDeviant"] = [];
  const excluded = { notLaunchPrice: 0, tooFewGames: 0, noAverage: 0 };
  const averageSource = { list: 0, lastSeasonData: 0 };

  for (const p of snapshot.players) {
    if (p.priceRound !== null && p.priceRound !== 0) {
      excluded.notLaunchPrice += 1;
      continue;
    }

    const entry = list.get(p.id);
    const last = p.feedId ? prior.get(p.feedId) : undefined;

    // AFL SuperCoach's own last-season figures (in the list) first; our
    // last-season data (linked by feed_id) when the list has none.
    let games: number | null = null;
    let average: number | null = null;
    let fromList = false;
    if (entry?.previousGames != null && entry.previousAverage != null && entry.previousGames > 0) {
      games = entry.previousGames;
      average = entry.previousAverage;
      fromList = true;
    } else if (last?.games != null && last.average != null) {
      games = last.games;
      average = last.average;
    }

    if (games === null || average === null || average <= 0) {
      excluded.noAverage += 1;
      continue;
    }
    if (games < minGames) {
      excluded.tooFewGames += 1;
      continue;
    }

    if (fromList) averageSource.list += 1;
    else averageSource.lastSeasonData += 1;
    rows.push({ id: p.id, name: p.name, team: p.team, price: p.price, average, games, baseMN: p.price / average, offBy: 0 });
  }

  if (rows.length === 0) return null;

  const sorted = rows.map((r) => r.baseMN).sort((a, b) => a - b);
  const median = quantile(sorted, 0.5);
  const q1 = quantile(sorted, 0.25);
  const q3 = quantile(sorted, 0.75);

  for (const r of rows) r.offBy = r.baseMN - median;

  return {
    method: "launch-prices",
    snapshot: snapshotName,
    minGames,
    playersUsed: rows.length,
    averageSource,
    excluded,
    median: round2(median),
    q1: round2(q1),
    q3: round2(q3),
    iqr: round2(q3 - q1),
    wideSpread: q3 - q1 > WIDE_IQR,
    mostDeviant: [...rows]
      .sort((a, b) => Math.abs(b.offBy) - Math.abs(a.offBy))
      .slice(0, 10)
      .map((r) => ({ ...r, average: round2(r.average), baseMN: round2(r.baseMN), offBy: round2(r.offBy) })),
  };
}

export interface PriceChangesEstimate {
  method: "price-changes";
  source: string;
  rounds: { round: number; samples: number; baseMagicNumber: number }[];
  pooled: { samples: number; baseMagicNumber: number };
}

/** Minimal player histories from per-player public details (round, score, price). */
export function playersFromDetails(details: Map<number, unknown>): Player[] {
  const players: Player[] = [];
  for (const [id, detail] of details) {
    const stats = (detail as { player_stats?: unknown } | null)?.player_stats;
    if (!Array.isArray(stats)) continue;
    const history = stats
      .filter((row) => typeof row?.round === "number")
      .map((row) => ({
        round: row.round as number,
        score: typeof row.games === "number" && row.games > 0 && typeof row.points === "number" ? row.points : null,
        price: typeof row.price === "number" ? row.price : null,
      }))
      .sort((a, b) => a.round - b.round);
    players.push({ id, history } as unknown as Player);
  }
  return players;
}

/**
 * 3b/a from real price changes, per round from round 1 up to lastRound,
 * using only eligible players (played, three or more scores), and pooled
 * over every round with at least MIN_ROUND_SAMPLES.
 */
export function estimateFromPriceChanges(
  players: Player[],
  { firstRound = 1, lastRound, source }: { firstRound?: number; lastRound: number; source: string },
): PriceChangesEstimate | null {
  const rounds: PriceChangesEstimate["rounds"] = [];
  const pooled: BaseMagicNumberSample[] = [];

  for (let round = firstRound; round <= lastRound; round += 1) {
    const inputs = buildScaledRoundInputs(players, round);
    const samples = inputs.players
      .filter((p) => p.category === "eligible" && p.actualPrice !== null && p.actualPrice !== p.oldPrice)
      .map((p) => ({ oldPrice: p.oldPrice, newPrice: p.actualPrice as number, threeRoundAverage: p.threeRoundAverage }));
    if (samples.length < MIN_ROUND_SAMPLES) continue;
    const estimate = estimateBaseMagicNumber(samples);
    if (!estimate) continue;
    rounds.push({ round, samples: samples.length, baseMagicNumber: round2(estimate.baseMagicNumber) });
    pooled.push(...samples);
  }

  // k changes every round, so the pooled fit is the median of the rounds'
  // estimates rather than one regression over mixed k.
  if (rounds.length === 0) return null;
  const sorted = rounds.map((r) => r.baseMagicNumber).sort((a, b) => a - b);
  return {
    method: "price-changes",
    source,
    rounds,
    pooled: { samples: pooled.length, baseMagicNumber: round2(quantile(sorted, 0.5)) },
  };
}

export type BaseMnMethod = "launch-prices" | "price-changes";

export interface BaseMnFile {
  version: 1;
  season: number;
  baseMagicNumber: number | null;
  selected: BaseMnMethod | "backtest" | null;
  updatedAt: string | null;
  methods: {
    launchPrices?: LaunchPricesEstimate;
    priceChanges?: PriceChangesEstimate;
    backtest?: { description: string; baseMagicNumber: number };
  };
  /** price-changes minus launch-prices, when both exist. */
  difference?: number;
}

export function emptyBaseMnFile(season: number): BaseMnFile {
  return { version: 1, season, baseMagicNumber: null, selected: null, updatedAt: null, methods: {} };
}

/**
 * The new file: both methods kept, the chosen one's value as the season's
 * baseMN. Without --select, launch prices win when there are any.
 */
export function updateBaseMnFile(
  existing: BaseMnFile,
  {
    launch,
    changes,
    select,
    now,
  }: { launch: LaunchPricesEstimate | null; changes: PriceChangesEstimate | null; select: BaseMnMethod | null; now: Date },
): { file: BaseMnFile } | { error: string } {
  const methods = { ...existing.methods };
  if (launch) methods.launchPrices = launch;
  if (changes) methods.priceChanges = changes;

  const choice: BaseMnMethod | null =
    select ?? (methods.launchPrices ? "launch-prices" : methods.priceChanges ? "price-changes" : null);
  if (choice === null) return { error: "Neither method has data yet: nothing to write." };

  const value =
    choice === "launch-prices" ? methods.launchPrices?.median : methods.priceChanges?.pooled.baseMagicNumber;
  if (value === undefined) return { error: `--select ${choice}: that method has no estimate yet.` };

  const file: BaseMnFile = {
    version: 1,
    season: existing.season,
    baseMagicNumber: value,
    selected: choice,
    updatedAt: now.toISOString(),
    methods,
  };
  if (methods.launchPrices && methods.priceChanges) {
    file.difference = round2(methods.priceChanges.pooled.baseMagicNumber - methods.launchPrices.median);
  }
  return { file };
}

export function formatLaunchEstimate(e: LaunchPricesEstimate): string[] {
  return [
    `Launch prices (${e.snapshot}): ${e.playersUsed} players with ${e.minGames}+ games last season`,
    `  last-season figures: ${e.averageSource.list} from the list, ${e.averageSource.lastSeasonData} from our data`,
    `  excluded: ${e.excluded.tooFewGames} with too few games, ${e.excluded.noAverage} with no average, ${e.excluded.notLaunchPrice} without a launch price`,
    `  median ${e.median}  Q1 ${e.q1}  Q3 ${e.q3}  IQR ${e.iqr}${e.wideSpread ? `  WIDE SPREAD (IQR over ${WIDE_IQR})` : ""}`,
    "  most deviant (may be priced by another rule, e.g. a long injury):",
    ...e.mostDeviant.map(
      (d) =>
        `    ${d.name} (${d.team ?? "-"}, ${d.id}): $${d.price.toLocaleString("en-AU")} / ${d.average} avg over ${d.games} = ${d.baseMN} (${d.offBy >= 0 ? "+" : ""}${d.offBy})`,
    ),
  ];
}

export function formatPriceChanges(e: PriceChangesEstimate): string[] {
  return [
    `Price changes (${e.source}): median of ${e.rounds.length} round(s) = ${e.pooled.baseMagicNumber} (${e.pooled.samples} samples)`,
    ...e.rounds.map((r) => `  R${r.round}: ${r.baseMagicNumber} (${r.samples})`),
  ];
}

