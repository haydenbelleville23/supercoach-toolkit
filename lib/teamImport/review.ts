import { SQUAD_SIZE } from "./importTeam";
import type { ImportResult, TileMatch } from "./types";

/**
 * The review list for Import team: every player found, with a status,
 * the closest alternatives and whether the user has dealt with it. Pure,
 * so the rules for saving are tested without a browser.
 */

export type RowStatus = "good" | "check" | "doubtful" | "notInList";

export interface ReviewRow {
  rowId: string;
  status: RowStatus;
  /** This season's player id; null while a "not in the list" row is unresolved. */
  playerId: number | null;
  /** Closest other players (this season's ids), best first. */
  alternatives: number[];
  /** Good rows start resolved; Check, Doubtful and Not in the list need a choice. */
  resolved: boolean;
  /** For a player only on last season's list: the name and club read. */
  previous?: { name: string; team: string };
}

export const STATUS_LABEL: Record<Exclude<RowStatus, "notInList">, string> = {
  good: "Good",
  check: "Check",
  doubtful: "Doubtful",
};

/** Check, Doubtful and Not in the list first, then Good; otherwise as found. */
const ORDER: Record<RowStatus, number> = { notInList: 0, doubtful: 1, check: 2, good: 3 };

function toRow(match: TileMatch, index: number, status: RowStatus): ReviewRow {
  const best = match.best!;
  const alternatives = match.alternatives
    .filter((c) => !c.previousSeasonOnly && c.key !== best.key)
    .map((c) => c.playerId)
    .filter((id, i, all) => all.indexOf(id) === i);
  if (best.previousSeasonOnly) {
    return {
      rowId: `row-${index}`,
      status: "notInList",
      playerId: null,
      alternatives,
      resolved: false,
      previous: { name: best.name, team: best.team },
    };
  }
  return { rowId: `row-${index}`, status, playerId: best.playerId, alternatives, resolved: status === "good" };
}

export function buildReview(result: ImportResult): ReviewRow[] {
  const rows = [
    ...result.players.map((m) => ({ m, status: (m.confidence === "high" ? "good" : "check") as RowStatus })),
    ...result.doubtful.map((m) => ({ m, status: "doubtful" as RowStatus })),
  ]
    .filter(({ m }) => m.best)
    .map(({ m, status }, i) => toRow(m, i, status));
  return rows
    .map((row, i) => ({ row, i }))
    .sort((a, b) => ORDER[a.row.status] - ORDER[b.row.status] || a.i - b.i)
    .map(({ row }) => row);
}

/** No squad tiles in any screenshot or text block. */
export const noSquadFound = (result: ImportResult) => result.sources.every((s) => !s.looksLikeSquad);

export interface ReviewState {
  /** Distinct players chosen. */
  count: number;
  /** Rows still needing a choice. */
  unresolved: number;
  /** Ids listed more than once. */
  duplicates: number[];
  /** Why Save is disabled (empty when it can save). */
  blockers: string[];
  canSave: boolean;
}

export function reviewState(rows: readonly ReviewRow[], startingValuesValid: boolean): ReviewState {
  const ids = rows.flatMap((r) => (r.playerId === null ? [] : [r.playerId]));
  const count = new Set(ids).size;
  const duplicates = [...new Set(ids.filter((id, i) => ids.indexOf(id) !== i))];
  const unresolved = rows.filter((r) => !r.resolved).length;
  const blockers: string[] = [];
  if (unresolved > 0) blockers.push(`${unresolved} player${unresolved === 1 ? "" : "s"} to check`);
  if (count !== SQUAD_SIZE) blockers.push(`${count} of ${SQUAD_SIZE} players`);
  if (!startingValuesValid) blockers.push("set cash, trades and boosts");
  return { count, unresolved, duplicates, blockers, canSave: blockers.length === 0 };
}

/** Accept the row's player as it is. */
export const acceptRow = (rows: ReviewRow[], rowId: string) =>
  rows.map((r) => (r.rowId === rowId && r.playerId !== null ? { ...r, resolved: true } : r));

/** Change the row's player (an alternative or any other player): resolved. */
export const changeRow = (rows: ReviewRow[], rowId: string, playerId: number) =>
  rows.map((r) => (r.rowId === rowId ? { ...r, playerId, resolved: true } : r));

export const removeRow = (rows: ReviewRow[], rowId: string) => rows.filter((r) => r.rowId !== rowId);

let added = 0;
/** A player the user adds by hand. */
export const addRow = (rows: ReviewRow[], playerId: number): ReviewRow[] => [
  ...rows,
  { rowId: `added-${++added}`, status: "good", playerId, alternatives: [], resolved: true },
];
