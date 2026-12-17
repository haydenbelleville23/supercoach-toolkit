import { CURRENT_COMPLETED_ROUND } from "@/data/season";
import type { ScaledRoundContext } from "@/lib/priceEngine/estimateScaledRoundContexts";
import { buildPlayerRows, type ScoreEdits } from "@/lib/projector/buildPlayerRows";
import { calculateScaledProjectionRows } from "@/lib/projector/calculateScaledProjectionRows";
import { getScaledRoundContexts } from "@/lib/projector/getScaledRoundContexts";
import type { Player } from "@/types/player";
import type { SeasonProjectionRow } from "@/types/projection";

/**
 * The Projector's Comparison view: the same score every remaining round,
 * in three columns. Prices come from the Season projection's own path
 * (buildPlayerRows + calculateScaledProjectionRows) with the score typed
 * in as an edit for every round; there is no second price calculation.
 */

export type ProjectorView = "season" | "comparison";

export const COMPARISON_COLUMNS = 3;
export const DEFAULT_COMPARISON_SCORES = ["70", "80", "90"] as const;
export const MIN_COMPARISON_SCORE = 0;
export const MAX_COMPARISON_SCORE = 200;

/** A whole number from 0 to 200, or null (empty, text, decimals, out of range). */
export function parseComparisonScore(text: string): number | null {
  const trimmed = text.trim();
  if (!/^\d{1,3}$/.test(trimmed)) return null;
  const score = Number(trimmed);
  return score >= MIN_COMPARISON_SCORE && score <= MAX_COMPARISON_SCORE ? score : null;
}

/** Three score texts from "70,80,90" (missing ones empty; extras dropped). */
export function parseComparisonParam(value: string | null | undefined): string[] | null {
  if (value === null || value === undefined) return null;
  const parts = value.split(",").slice(0, COMPARISON_COLUMNS).map((p) => p.trim());
  while (parts.length < COMPARISON_COLUMNS) parts.push("");
  return parts;
}

/** "70,80,90"; a column that isn't a valid score is left empty ("70,,90"). */
export function formatComparisonParam(texts: readonly string[]): string {
  return texts.map((t) => {
    const score = parseComparisonScore(t);
    return score === null ? "" : String(score);
  }).join(",");
}

export function parseProjectorView(value: string | null | undefined): ProjectorView {
  return value === "comparison" ? "comparison" : "season";
}

/**
 * The URL's query with the view and scores set (other params, such as
 * ?p=, kept). Season projection drops both, so its links look as before.
 */
export function projectorViewQuery(
  current: URLSearchParams,
  view: ProjectorView,
  texts: readonly string[],
): string {
  const next = new URLSearchParams(current);
  if (view === "comparison") {
    next.set("view", "comparison");
    next.set("c", formatComparisonParam(texts));
  } else {
    next.delete("view");
    next.delete("c");
  }
  const query = next.toString();
  return query === "" ? "" : `?${query}`;
}

/** Remembered comparison scores, per season (same style as the other tools). */
export function comparisonStorageKey(season: number): string {
  return `footynomics.projector-comparison.${season}`;
}

/** The first round the table shows: the round after the last completed one. */
export const isComparisonRound = (round: number) => round > CURRENT_COMPLETED_ROUND;

/**
 * Price after each remaining round if he scores `score` in every round
 * from the first projected round on (byes hold the price). Rounds already
 * played are left out; rounds no club plays aren't in the rows at all.
 *
 * The league estimate for each round (k) is the baseline projection's;
 * only this player's own contribution is swapped for the score, exactly
 * as when one score is typed into Season projection.
 */
export function comparisonRows(
  player: Player,
  score: number,
  contexts: Map<number, ScaledRoundContext> = getScaledRoundContexts(),
): SeasonProjectionRow[] {
  const base = buildPlayerRows(player, "projected", {}, { matchup: false });
  const edits: ScoreEdits = Object.fromEntries(
    base.filter((row) => isComparisonRound(row.round)).map((row) => [row.round, score]),
  );
  const rows = buildPlayerRows(player, "projected", edits, { matchup: false });
  return calculateScaledProjectionRows(rows, player, contexts).filter((row) => isComparisonRound(row.round));
}
