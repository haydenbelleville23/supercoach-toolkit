import { TRADE_RULES } from "@/lib/rules/squadRules";

import type { MyTeam } from "./types";

/**
 * My Team's starting numbers: cash in bank, season trades remaining and
 * boosts remaining. They have no defaults: each is null ("not set") until
 * the user enters it, and a real 0 counts as set. The Trade Planner runs
 * only once all three are set and valid (startingValues), so nothing is
 * ever planned on an assumed 0.
 */
export type StartingField = "cashInBank" | "tradesRemaining" | "boostsRemaining";

export const STARTING_FIELDS: readonly StartingField[] = ["cashInBank", "tradesRemaining", "boostsRemaining"];

/** Shown beside a blocked "continue" action. */
export const STARTING_VALUES_REASON = "Set cash, trades and boosts to continue.";

export type ParsedValue = { value: number; error: null } | { value: null; error: string | null };

const NOT_A_NUMBER = "Enter a number.";
const NEGATIVE = "Must be 0 or more.";

/**
 * Cash as typed: "450,000", "450000" or "$450,000" (cents allowed).
 * Empty: not set, no error. Text or a negative: an error.
 */
export function parseCash(text: string): ParsedValue {
  const trimmed = text.trim();
  if (trimmed === "") return { value: null, error: null };
  if (/^-/.test(trimmed.replace(/^\$\s*/, ""))) return { value: null, error: NEGATIVE };
  if (!/^\$?\s*(\d{1,3}(,\d{3})+|\d+)(\.\d+)?$/.test(trimmed)) return { value: null, error: NOT_A_NUMBER };
  return { value: Number(trimmed.replace(/[$,\s]/g, "")), error: null };
}

/**
 * Cash that may be below zero: the roll-forward confirm step shows a
 * negative result in red but still lets it be saved ("-12,000",
 * "-$12,000", "$-12,000"). My Team itself still asks for 0 or more.
 */
export function parseSignedCash(text: string): ParsedValue {
  const trimmed = text.trim();
  const negative = /^(-\s*\$?|\$\s*-)/.test(trimmed);
  if (!negative) return parseCash(trimmed);
  const parsed = parseCash(trimmed.replace(/^(-\s*|\$\s*-\s*)/, ""));
  return parsed.value === null ? parsed : { value: parsed.value === 0 ? 0 : -parsed.value, error: null };
}

/** A whole number of zero or more (at most `max`, if given). Empty: not set, no error. */
export function parseWhole(text: string, max?: number): ParsedValue {
  const trimmed = text.trim();
  if (trimmed === "") return { value: null, error: null };
  if (/^-\s*\d/.test(trimmed)) return { value: null, error: NEGATIVE };
  if (/^\d+\.\d+$/.test(trimmed)) return { value: null, error: "Must be a whole number." };
  if (!/^\d+$/.test(trimmed)) return { value: null, error: NOT_A_NUMBER };
  const value = Number(trimmed);
  if (max !== undefined && value > max) return { value: null, error: `At most ${max}.` };
  return { value, error: null };
}

/** Boosts: 0 to the season's boosts (TRADE_RULES.boostsPerSeason). */
export const parseBoosts = (text: string) => parseWhole(text, TRADE_RULES.boostsPerSeason);

/** Is a stored value set and valid for its field? */
export function isValidStartingValue(field: StartingField, value: number | null | undefined): value is number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return false;
  if (field === "cashInBank") return true;
  if (!Number.isInteger(value)) return false;
  return field !== "boostsRemaining" || value <= TRADE_RULES.boostsPerSeason;
}

/** The fields not yet set (or not valid), in order. */
export function missingStartingValues(team: Pick<MyTeam, StartingField>): StartingField[] {
  return STARTING_FIELDS.filter((field) => !isValidStartingValue(field, team[field]));
}

export interface StartingValues {
  cashInBank: number;
  tradesRemaining: number;
  boostsRemaining: number;
}

/** All three, when set and valid; otherwise null (never a default). */
export function startingValues(team: Pick<MyTeam, StartingField>): StartingValues | null {
  const { cashInBank, tradesRemaining, boostsRemaining } = team;
  return isValidStartingValue("cashInBank", cashInBank) &&
    isValidStartingValue("tradesRemaining", tradesRemaining) &&
    isValidStartingValue("boostsRemaining", boostsRemaining)
    ? { cashInBank, tradesRemaining, boostsRemaining }
    : null;
}
