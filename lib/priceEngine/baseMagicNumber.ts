import baseMn2026 from "@/data/2026/base-mn.json" with { type: "json" };
import baseMn2027 from "@/data/2027/base-mn.json" with { type: "json" };

/**
 * Season-wide base magic number for the scaled price model
 * (see calculateScaledRoundPrices.ts).
 *
 * Each season's value lives in data/{season}/base-mn.json, with the method
 * that produced it. 2026: 5412.15, fitted by scripts/backtest-pricing.ts
 * as ONE season-wide value across Rounds 2-18. A new season's comes from
 * its launch prices (npm run new-season -- base-mn).
 *
 * The weekly "magic number" is NOT this value; it is baseMN * k, which
 * changes every round.
 */
/** 2026's value. data/2026/base-mn.json holds the same number (a test checks). */
export const BASE_MAGIC_NUMBER_2026 = 5412.15;

/**
 * Reads one data/{season}/base-mn.json (written by `npm run new-season --
 * base-mn`). A missing, non-finite or implausible value gives null.
 */
export function parseBaseMnFile(value: unknown, season: number): number | null {
  if (typeof value !== "object" || value === null) return null;
  const file = value as { season?: unknown; baseMagicNumber?: unknown };
  if (file.season !== season) return null;
  const mn = file.baseMagicNumber;
  return typeof mn === "number" && Number.isFinite(mn) && mn > 1000 && mn < 20000 ? mn : null;
}

/**
 * The per-season files the engine reads. A new season needs its file here
 * (one import line); until its base-mn.json has a value, it has no baseMN.
 */
const SEASON_FILES: Record<number, unknown> = {
  2026: baseMn2026,
  2027: baseMn2027,
};

/** Each season's base magic number, from data/{season}/base-mn.json. */
export const BASE_MAGIC_NUMBERS: Record<number, number> = Object.fromEntries(
  Object.entries(SEASON_FILES).flatMap(([season, file]) => {
    const value = parseBaseMnFile(file, Number(season));
    return value === null ? [] : [[Number(season), value]];
  }),
);

/** The season's baseMN, or null when it has none yet. */
export function getBaseMagicNumber(season: number): number | null {
  return BASE_MAGIC_NUMBERS[season] ?? null;
}

/**
 * The season's baseMN, or the latest earlier season's when it has none yet
 * (a new season before its launch prices are measured). Null only when no
 * season up to this one has a value.
 */
export function getBaseMagicNumberOrLatest(
  season: number,
): { season: number; baseMagicNumber: number } | null {
  const known = Object.keys(BASE_MAGIC_NUMBERS)
    .map(Number)
    .filter((year) => year <= season)
    .sort((a, b) => b - a);

  return known.length === 0
    ? null
    : { season: known[0], baseMagicNumber: BASE_MAGIC_NUMBERS[known[0]] };
}

export interface BaseMagicNumberSample {
  /** Published price before the round. */
  oldPrice: number;
  /** Published price after the round. */
  newPrice: number;
  /** Three-round average used for this round's price change. */
  threeRoundAverage: number;
}

export interface BaseMagicNumberEstimate {
  /** Fitted weight on old price (0.75 * k). */
  a: number;
  /** Fitted weight on the three-round average (0.25 * k * baseMN). */
  b: number;
  /** a / 0.75. */
  k: number;
  /** 3 * b / a. */
  baseMagicNumber: number;
  samples: number;
}

/**
 * Estimates a season's base magic number from ONE round of real price
 * changes, without the grid-search solver.
 *
 * Fits newPrice = a * oldPrice + b * threeRoundAverage by least squares
 * (no intercept). Under the scaled model a = 0.75k and b = 0.25k * baseMN,
 * so baseMN = 3b / a regardless of k.
 *
 * Pass only players whose price changed under the normal formula
 * (played, three or more scores). Returns null with fewer than two samples
 * or degenerate data.
 */
export function estimateBaseMagicNumber(
  samples: BaseMagicNumberSample[],
): BaseMagicNumberEstimate | null {
  if (samples.length < 2) {
    return null;
  }

  let sxx = 0;
  let sxy = 0;
  let syy = 0;
  let sxp = 0;
  let syp = 0;

  for (const sample of samples) {
    const x = sample.oldPrice;
    const y = sample.threeRoundAverage;
    const p = sample.newPrice;

    sxx += x * x;
    sxy += x * y;
    syy += y * y;
    sxp += x * p;
    syp += y * p;
  }

  const determinant = sxx * syy - sxy * sxy;

  if (determinant === 0) {
    return null;
  }

  const a = (sxp * syy - syp * sxy) / determinant;
  const b = (syp * sxx - sxp * sxy) / determinant;

  if (a === 0) {
    return null;
  }

  return {
    a,
    b,
    k: a / 0.75,
    baseMagicNumber: (3 * b) / a,
    samples: samples.length,
  };
}
