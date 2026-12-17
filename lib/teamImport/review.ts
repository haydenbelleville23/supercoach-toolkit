import { SQUAD_RULES, type Position } from "@/lib/rules/squadRules";

import { SQUAD_SIZE } from "./importTeam";
import type { ImportResult, TileMatch, TileOrigin } from "./types";

/**
 * The review list for Import team: every player found, in team order
 * (grouped by line, then as read on the screenshot), with a status, the
 * closest alternatives and whether the user has dealt with it; plus the
 * "Set aside" group (matches beyond 31 and lines matched to nobody). Pure,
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
  /** Good rows start resolved; the others need a choice. */
  resolved: boolean;
  /** For a player only on last season's list: the name, club and positions read. */
  previous?: { name: string; team: string; positions: string[] };
  /** Where it was read; null for players added by hand. */
  origin: TileOrigin | null;
  /** The text it was read from (shown on rows that aren't Good). */
  readAs: string | null;
}

/** A match beyond 31, or a line matched to nobody: not in the team unless added. */
export interface SetAsideItem {
  itemId: string;
  kind: "extra" | "unmatched";
  /** The player suggested (extras only; null if not on this season's list). */
  playerId: number | null;
  previousName?: string;
  origin: TileOrigin | null;
  readAs: string;
}

export const STATUS_LABEL: Record<Exclude<RowStatus, "notInList">, string> = {
  good: "Good",
  check: "Check",
  doubtful: "Doubtful",
};

export const LINES: { line: Position; title: string }[] = [
  { line: "DEF", title: "Defenders" },
  { line: "MID", title: "Midfielders" },
  { line: "RUC", title: "Rucks" },
  { line: "FWD", title: "Forwards" },
];

/** Squad slots per line, on field and bench (the flex is extra, in any line). */
export const LINE_SIZE: Record<Position, number> = Object.fromEntries(
  LINES.map(({ line }) => [line, SQUAD_RULES.onField[line] + SQUAD_RULES.bench[line]]),
) as Record<Position, number>;

function toRow(match: TileMatch, index: number, status: RowStatus): ReviewRow {
  const best = match.best!;
  const alternatives = match.alternatives
    .filter((c) => !c.previousSeasonOnly && c.key !== best.key)
    .map((c) => c.playerId)
    .filter((id, i, all) => all.indexOf(id) === i);
  const common = { rowId: `row-${index}`, alternatives, origin: match.origin ?? null, readAs: match.read.raw };
  if (best.previousSeasonOnly) {
    return {
      ...common,
      status: "notInList",
      playerId: null,
      resolved: false,
      previous: { name: best.name, team: best.team, positions: best.positions },
    };
  }
  return { ...common, status, playerId: best.playerId, resolved: status === "good" };
}

export function buildReview(result: ImportResult): { rows: ReviewRow[]; setAside: SetAsideItem[] } {
  const rows = result.players
    .filter((m) => m.best)
    .map((m, i) => toRow(m, i, m.confidence === "high" ? "good" : "check"));
  const setAside: SetAsideItem[] = [
    ...result.doubtful
      .filter((m) => m.best)
      .map((m, i) => ({
        itemId: `extra-${i}`,
        kind: "extra" as const,
        playerId: m.best!.previousSeasonOnly ? null : m.best!.playerId,
        previousName: m.best!.previousSeasonOnly ? m.best!.name : undefined,
        origin: m.origin ?? null,
        readAs: m.read.raw,
      })),
    ...result.unmatched.map((m, i) => ({
      itemId: `unmatched-${i}`,
      kind: "unmatched" as const,
      playerId: null,
      origin: m.origin ?? null,
      readAs: m.read.raw,
    })),
  ];
  return { rows, setAside };
}

/** No squad tiles in any screenshot or text block. */
export const noSquadFound = (result: ImportResult) => result.sources.every((s) => !s.looksLikeSquad);

export interface LineGroup {
  line: Position;
  title: string;
  rows: ReviewRow[];
  count: number;
  /** Slots for this line, plus the flex when this line holds it. */
  expected: number;
  holdsFlex: boolean;
  /** "1 too many", "2 missing", or null when the count is right. */
  note: string | null;
}

export interface Grouping {
  groups: LineGroup[];
  /** The flex is free (no line has a spare player): 1 missing there. */
  flexMissing: boolean;
}

/**
 * Rows in team order: by line (a player's first listed position; the flex
 * player under his own), then as read (image 1 top to bottom, left to
 * right, then players new in image 2...; pasted order for text). Rows with
 * no reading position follow, by price, highest first; players added by
 * hand go last in their line.
 */
export function groupRows(
  rows: readonly ReviewRow[],
  info: (row: ReviewRow) => { positions: readonly string[]; price: number },
  /**
   * Where the squad check placed each row (row id -> slot position).
   * A dual-position player counts in the line he fills; a player it
   * couldn't place, or one in the flex slot, counts by his first position.
   */
  placement?: ReadonlyMap<string, Position | "FLEX">,
): Grouping {
  const placed = (row: ReviewRow) => placement?.get(row.rowId);
  const firstLine = (row: ReviewRow): Position => {
    const slot = placed(row);
    if (slot && slot !== "FLEX") return slot;
    const first = info(row).positions[0];
    return (LINES.some((l) => l.line === first) ? first : "MID") as Position;
  };
  const rank = (row: ReviewRow) => (row.origin === null ? 2 : row.origin.order === null ? 1 : 0);
  const sorted = [...rows].sort((a, b) => {
    const ra = rank(a);
    const rb = rank(b);
    if (ra !== rb) return ra - rb;
    if (ra === 0) return a.origin!.input - b.origin!.input || a.origin!.order! - b.origin!.order!;
    if (ra === 1) return info(b).price - info(a).price;
    return 0;
  });

  const groups = LINES.map(({ line, title }) => {
    const inLine = sorted.filter((r) => firstLine(r) === line);
    return { line, title, rows: inLine, count: inLine.length, expected: LINE_SIZE[line], holdsFlex: false, note: null as string | null };
  });
  // The flex player's line: where the squad check put him, else the
  // first line with a spare.
  const flexRow = rows.find((r) => placed(r) === "FLEX");
  const flexLine = flexRow
    ? groups.find((g) => g.line === firstLine(flexRow) && g.count > g.expected)
    : groups.find((g) => g.count > g.expected);
  if (flexLine) {
    flexLine.expected += SQUAD_RULES.onFieldFlex;
    flexLine.holdsFlex = true;
  }
  for (const g of groups) {
    const diff = g.count - g.expected;
    g.note = diff > 0 ? `${diff} too many` : diff < 0 ? `${-diff} missing` : null;
  }
  return { groups, flexMissing: !flexLine };
}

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
/**
 * A player added to the team: by hand (a group's picker), or from Set
 * aside (keeping where it was read). Chosen by the user, so resolved.
 */
export const addRow = (
  rows: ReviewRow[],
  playerId: number,
  from?: { status: RowStatus; origin: TileOrigin | null; readAs: string },
): ReviewRow[] => [
  ...rows,
  {
    rowId: `added-${++added}`,
    status: from?.status ?? "good",
    playerId,
    alternatives: [],
    resolved: true,
    origin: from?.origin ?? null,
    readAs: from?.readAs ?? null,
  },
];
