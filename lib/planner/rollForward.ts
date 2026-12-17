import { getRoundTradeLimit, ROOKIE_PLACEHOLDER, type RuleFixture } from "@/lib/rules/squadRules";
import type { Player } from "@/types/player";

import { isPlaceholderId } from "./placeholders";
import type { MyTeam, PlannedTrade, PlanRound, TradePlan } from "./types";

/**
 * Rolling My Team forward once a planned round has been played.
 *
 * A round N is pending when some plan has trades or a boost in N, N is at
 * or below the last completed round, and N is above team.asOfRound (the
 * round the squad and starting numbers belong to). Pending rounds are
 * handled oldest first, one at a time: apply a plan's trades, say you made
 * different ones (typed in, then applied the same way), or discard. Every
 * choice removes round N from all plans.
 *
 * Only the completed round is used: no kickoff times or clock. Nothing
 * here changes the pricing engine; trade prices come from the price data
 * (each player's price after round N - 1).
 */

/** A plan round with something in it: a picked player or a boost. */
export function hasRoundContent(planRound: PlanRound | undefined): boolean {
  return (
    !!planRound &&
    (planRound.boost || planRound.trades.some((t) => t.outId !== null || t.inId !== null))
  );
}

/** Pending rounds, oldest first. */
export function pendingRounds(team: MyTeam, completedRound: number): number[] {
  const rounds = new Set<number>();

  for (const plan of team.plans) {
    for (const [key, planRound] of Object.entries(plan.rounds)) {
      const round = Number(key);
      if (round <= completedRound && round > team.asOfRound && hasRoundContent(planRound)) {
        rounds.add(round);
      }
    }
  }

  return [...rounds].sort((a, b) => a - b);
}

/** The oldest pending round, or null. */
export function nextPendingRound(team: MyTeam, completedRound: number): number | null {
  return pendingRounds(team, completedRound)[0] ?? null;
}

/** Plans with trades or a boost in this round. */
export function plansForRound(team: MyTeam, round: number): TradePlan[] {
  return team.plans.filter((plan) => hasRoundContent(plan.rounds[round]));
}

/**
 * The real price a player was traded at in a round: his price after the
 * previous round. Null when the data has no such price.
 */
export function realPriceBefore(player: Player | undefined, round: number): number | null {
  if (!player) return null;

  const previous = player.history.find((row) => row.round === round - 1);
  if (previous && typeof previous.price === "number") return previous.price;

  // No row for the previous round: this round's price less its change.
  const row = player.history.find((r) => r.round === round);
  if (row && typeof row.price === "number") return row.price - (row.priceChange ?? 0);

  return null;
}

export type RollLineStatus =
  /** Applied. */
  | "apply"
  /** Only a player out or only a player in. */
  | "half"
  /** The player out isn't in the team (at that point in the round). */
  | "outNotInTeam"
  /** The player in is already in the team. */
  | "inAlreadyInTeam"
  /** The player in isn't in the player list (or the placeholder is gone). */
  | "notFound";

export const ROLL_LINE_REASON: Record<Exclude<RollLineStatus, "apply">, string> = {
  half: "only one player picked",
  outNotInTeam: "not in your team",
  inAlreadyInTeam: "already in your team",
  notFound: "player not found",
};

export interface RollLine {
  /** Trade row, from 0. */
  index: number;
  outId: number | null;
  inId: number | null;
  status: RollLineStatus;
  /** Real price before the round (placeholders: their bought price). */
  outReal: number | null;
  inReal: number | null;
  /** Typed prices from the plan, when they differ from the real ones. */
  outTyped: number | null;
  inTyped: number | null;
}

export interface RollPreview {
  round: number;
  planId: string;
  boost: boolean;
  lines: RollLine[];
  applied: RollLine[];
  /** Trades this round allows (bye rounds 3; a boost adds one). */
  tradeLimit: number;
  warnings: string[];
}

/** A placeholder's bought price ($99,100 unless typed when bought). */
export function placeholderPrice(team: MyTeam, id: number): number {
  return team.placeholders?.find((p) => p.id === id)?.price ?? ROOKIE_PLACEHOLDER.price;
}

/**
 * What applying a plan's round would do, row by row, against the current
 * team. Rows are checked in order, so a player traded out in row 1 can be
 * traded back in later in the same round.
 */
export function previewRoll({
  team,
  plan,
  round,
  playersById,
  fixtures,
}: {
  team: MyTeam;
  plan: TradePlan;
  round: number;
  /** Real players only. */
  playersById: Map<number, Player>;
  fixtures: RuleFixture[];
}): RollPreview {
  const planRound = plan.rounds[round] ?? { trades: [], boost: false };
  const squad = new Set(team.players.map((p) => p.id));
  const placeholderIds = new Set((team.placeholders ?? []).map((p) => p.id));
  const name = (id: number) =>
    playersById.get(id)?.name ??
    (isPlaceholderId(id) ? "A Rookie (TBC) placeholder" : `Player ${id}`);

  const exists = (id: number) =>
    isPlaceholderId(id) ? placeholderIds.has(id) : playersById.has(id);

  const realOf = (id: number | null): number | null => {
    if (id === null) return null;
    if (isPlaceholderId(id)) return placeholderIds.has(id) ? placeholderPrice(team, id) : null;
    return realPriceBefore(playersById.get(id), round);
  };

  const warnings: string[] = [];

  const lines: RollLine[] = planRound.trades
    .map((t, index) => ({ t, index }))
    .filter(({ t }) => t.outId !== null || t.inId !== null)
    .map(({ t, index }) => {
      const outReal = realOf(t.outId);
      // A placeholder brought in has no real price: $99,100 until you say who he is.
      const inReal =
        t.inId !== null && isPlaceholderId(t.inId) ? ROOKIE_PLACEHOLDER.price : realOf(t.inId);
      const typed = (value: number | undefined, real: number | null) =>
        value !== undefined && value !== real ? value : null;

      let status: RollLineStatus = "apply";
      if (t.outId === null || t.inId === null) status = "half";
      else if (!squad.has(t.outId)) status = "outNotInTeam";
      else if (squad.has(t.inId)) status = "inAlreadyInTeam";
      else if (!exists(t.inId)) status = "notFound";

      if (status === "apply") {
        squad.delete(t.outId as number);
        squad.add(t.inId as number);
        if (outReal === null && t.outPriceOverride === undefined) {
          warnings.push(`No price found for ${name(t.outId as number)}: check the cash below.`);
        }
        if (inReal === null && t.inPriceOverride === undefined) {
          warnings.push(`No price found for ${name(t.inId as number)}: check the cash below.`);
        }
      }

      return {
        index,
        outId: t.outId,
        inId: t.inId,
        status,
        outReal,
        inReal,
        outTyped: typed(t.outPriceOverride, outReal),
        inTyped: typed(t.inPriceOverride, inReal),
      };
    });

  const applied = lines.filter((l) => l.status === "apply");
  const tradeLimit = getRoundTradeLimit(round, planRound.boost, fixtures);

  if (applied.length > tradeLimit) {
    warnings.push(`${applied.length} trades; Round ${round} allows ${tradeLimit}.`);
  }
  if (team.tradesRemaining !== null && applied.length > team.tradesRemaining) {
    warnings.push(
      `${applied.length} trades, but only ${team.tradesRemaining} left in the season.`,
    );
  }
  if (planRound.boost && team.boostsRemaining !== null && team.boostsRemaining <= 0) {
    warnings.push("A boost is used but none are left.");
  }

  return { round, planId: plan.id, boost: planRound.boost, lines, applied, tradeLimit, warnings };
}

/** Choices made in the confirm step. */
export interface RollChoices {
  /** Use the plan's typed price instead of the real one, by trade row. */
  useTyped?: Record<number, { out?: boolean; in?: boolean }>;
  /** Placeholder brought in -> the real player he turned out to be. */
  replacements?: Record<number, number>;
}

/** The price used for each side of an applied trade. */
export function linePrices(
  line: RollLine,
  choices: RollChoices,
  playersById: Map<number, Player>,
  round: number,
): { out: number | null; in: number | null } {
  const typed = choices.useTyped?.[line.index] ?? {};
  const replacement = line.inId === null ? undefined : choices.replacements?.[line.inId];

  return {
    out: typed.out && line.outTyped !== null ? line.outTyped : line.outReal,
    in:
      replacement !== undefined
        ? realPriceBefore(playersById.get(replacement), round)
        : typed.in && line.inTyped !== null
          ? line.inTyped
          : line.inReal,
  };
}

export interface RollNumbers {
  cashInBank: number | null;
  tradesRemaining: number | null;
  boostsRemaining: number | null;
}

/**
 * The new cash, trades and boosts: cash plus outs less ins; one trade per
 * applied row (the boost's extra trade included); one boost if boosted.
 * A starting number that isn't set stays unset (the confirm step asks).
 */
export function rollNumbers(
  team: MyTeam,
  preview: RollPreview,
  choices: RollChoices,
  playersById: Map<number, Player>,
): RollNumbers {
  const change = preview.applied.reduce((sum, line) => {
    const prices = linePrices(line, choices, playersById, preview.round);
    return sum + (prices.out ?? 0) - (prices.in ?? 0);
  }, 0);

  return {
    cashInBank: team.cashInBank === null ? null : team.cashInBank + change,
    tradesRemaining:
      team.tradesRemaining === null ? null : team.tradesRemaining - preview.applied.length,
    boostsRemaining:
      team.boostsRemaining === null ? null : team.boostsRemaining - (preview.boost ? 1 : 0),
  };
}

/** Removes one round from a plan: its trades, scores and view state. */
function withoutRound(plan: TradePlan, round: number): TradePlan {
  const rounds = { ...plan.rounds };
  delete rounds[round];

  const scoreOverrides = Object.fromEntries(
    Object.entries(plan.scoreOverrides)
      .map(([id, byRound]) => {
        const rest = { ...byRound };
        delete rest[round];
        return [id, rest] as const;
      })
      .filter(([, byRound]) => Object.keys(byRound).length > 0),
  );

  const next: TradePlan = { ...plan, rounds, scoreOverrides };
  if (plan.collapsedRounds) next.collapsedRounds = plan.collapsedRounds.filter((r) => r !== round);
  if (plan.openFields) next.openFields = plan.openFields.filter((r) => r !== round);
  return next;
}

/** Discard: drops round N from every plan. Nothing else changes. */
export function clearRound(team: MyTeam, round: number): MyTeam {
  return { ...team, plans: team.plans.map((plan) => withoutRound(plan, round)) };
}

/** Puts the real player in place of a placeholder in a plan's later rounds. */
function replaceInPlan(plan: TradePlan, from: number, to: number): TradePlan {
  const rounds = Object.fromEntries(
    Object.entries(plan.rounds).map(([key, planRound]) => [
      key,
      {
        ...planRound,
        trades: planRound.trades.map((t) => {
          const next = { ...t };
          // A typed price belonged to the placeholder: dropped, as when a player changes.
          if (t.outId === from) {
            next.outId = to;
            delete next.outPriceOverride;
          }
          if (t.inId === from) {
            next.inId = to;
            delete next.inPriceOverride;
          }
          return next;
        }),
      },
    ]),
  );

  const scoreOverrides = { ...plan.scoreOverrides };
  if (scoreOverrides[from]) {
    scoreOverrides[to] = { ...(scoreOverrides[to] ?? {}), ...scoreOverrides[from] };
    delete scoreOverrides[from];
  }

  return { ...plan, rounds, scoreOverrides };
}

const referencedIn = (plans: TradePlan[], id: number) =>
  plans.some((plan) =>
    Object.values(plan.rounds).some((r) => r.trades.some((t) => t.outId === id || t.inId === id)),
  );

/**
 * Apply: the squad swaps each player out for the player in (in his place;
 * unchanged players keep their pins), every placeholder brought in becomes
 * the real player you named (required: a played round can't bring in a
 * placeholder; later rounds and score overrides follow), the
 * numbers are the confirmed ones, round N leaves every plan, and the team
 * now belongs to round N.
 */
export function applyRoll(
  team: MyTeam,
  preview: RollPreview,
  choices: RollChoices,
  numbers: RollNumbers,
  playersById: Map<number, Player>,
): MyTeam {
  const replacements = choices.replacements ?? {};
  // A played round can't bring in a placeholder: every one needs its real player.
  const unnamed = preview.applied.filter((l) => l.inId !== null && isPlaceholderId(l.inId) && replacements[l.inId] === undefined);
  if (unnamed.length > 0) {
    throw new Error(`Round ${preview.round} is complete: pick the real player for every Rookie (TBC).`);
  }
  if (Object.values(replacements).some((id) => !playersById.has(id))) {
    throw new Error("A Rookie (TBC) can only become a real player from the data.");
  }
  const players = [...team.players];
  let placeholders = [...(team.placeholders ?? [])];
  const tradedOutPlaceholders: number[] = [];

  for (const line of preview.applied) {
    const outId = line.outId as number;
    const inId = line.inId as number;
    const finalIn = replacements[inId] ?? inId;
    const at = players.findIndex((p) => p.id === outId);
    if (at >= 0) players[at] = { id: finalIn, pin: null };
    if (isPlaceholderId(outId)) tradedOutPlaceholders.push(outId);
  }

  let plans = clearRound(team, preview.round).plans;
  for (const [from, to] of Object.entries(replacements)) {
    plans = plans.map((plan) => replaceInPlan(plan, Number(from), to));
    placeholders = placeholders.filter((p) => p.id !== Number(from));
  }

  // A placeholder traded out and not used again in any plan is gone.
  placeholders = placeholders.filter(
    (p) => !tradedOutPlaceholders.includes(p.id) || referencedIn(plans, p.id),
  );

  return {
    ...team,
    players,
    placeholders,
    plans,
    cashInBank: numbers.cashInBank,
    tradesRemaining: numbers.tradesRemaining,
    boostsRemaining: numbers.boostsRemaining,
    asOfRound: preview.round,
  };
}

/**
 * Whether a round is still waiting with the same plan round as when the
 * confirm step opened (another tab or an import may have changed it).
 */
export function stillPending(
  team: MyTeam | null,
  round: number,
  completedRound: number,
  planId: string | null,
  snapshot: string | null,
): boolean {
  if (!team || !pendingRounds(team, completedRound).includes(round)) return false;
  if (planId === null) return true;
  const plan = team.plans.find((p) => p.id === planId);
  return !!plan && JSON.stringify(plan.rounds[round] ?? null) === snapshot;
}

/** The squad after applying (placeholders replaced by the real players named). */
export function squadAfterRoll(team: MyTeam, preview: RollPreview, choices: RollChoices): number[] {
  const replacements = choices.replacements ?? {};
  const squad = team.players.map((p) => p.id);
  for (const line of preview.applied) {
    const at = squad.indexOf(line.outId as number);
    const inId = line.inId as number;
    if (at >= 0) squad[at] = replacements[inId] ?? inId;
  }
  return squad;
}

/**
 * Problems with the real players named for placeholders, by trade row: each
 * placeholder brought in in a played round needs a real player in the data,
 * not already in the squad, not named on another row, and able to play the
 * placeholder's position (a dual-position player counts). Empty: all fine.
 */
export function placeholderProblems(
  team: MyTeam,
  preview: RollPreview,
  choices: RollChoices,
  playersById: Map<number, Player>,
): Map<number, string> {
  const problems = new Map<number, string>();
  const replacements = choices.replacements ?? {};
  const outs = new Set(preview.applied.map((l) => l.outId));
  const staying = new Set(team.players.map((p) => p.id).filter((id) => !outs.has(id)));
  const realIns = preview.applied.map((l) => l.inId).filter((id): id is number => id !== null && !isPlaceholderId(id));

  for (const line of preview.applied) {
    const inId = line.inId as number;
    if (!isPlaceholderId(inId)) continue;

    const position = team.placeholders?.find((p) => p.id === inId)?.position;
    const chosen = replacements[inId];
    const player = chosen === undefined ? undefined : playersById.get(chosen);
    const elsewhere = Object.entries(replacements).some(([from, id]) => Number(from) !== inId && id === chosen);

    if (chosen === undefined) {
      problems.set(line.index, `Round ${preview.round} is complete. Pick the real player.`);
    } else if (!player) {
      problems.set(line.index, "Not a player in the data. Pick another.");
    } else if (staying.has(chosen)) {
      problems.set(line.index, `${player.name} is already in your team.`);
    } else if (elsewhere || realIns.includes(chosen)) {
      problems.set(line.index, `${player.name} is picked on another row.`);
    } else if (position !== undefined && !player.positions.includes(position)) {
      problems.set(line.index, `${player.name} isn't a ${position}. Pick a ${position}.`);
    }
  }

  return problems;
}

/** Trades typed in with "Enter Different Trades", as a one-round plan. */
export function enteredTradesPlan(round: number, trades: PlannedTrade[], boost: boolean): TradePlan {
  return { id: "entered-trades", name: "Trades you entered", rounds: { [round]: { trades, boost } }, scoreOverrides: {} };
}

/**
 * Problems with typed-in trades, by row: a row needs an out and an in; the
 * out must be in the squad and the in must not; nobody twice; real players
 * only (a played round can't bring in a placeholder).
 */
export function enteredTradeProblems(
  team: MyTeam,
  trades: PlannedTrade[],
  playersById: Map<number, Player>,
): Map<number, string> {
  const problems = new Map<number, string>();
  const squad = new Set(team.players.map((p) => p.id));
  const name = (id: number) => playersById.get(id)?.name ?? `Player ${id}`;

  trades.forEach((t, index) => {
    const earlier = trades.slice(0, index);
    if (t.outId === null || t.inId === null) {
      problems.set(index, "Needs an out and an in.");
    } else if (!squad.has(t.outId)) {
      problems.set(index, `${name(t.outId)} isn't in your team.`);
    } else if (earlier.some((e) => e.outId === t.outId)) {
      problems.set(index, `${name(t.outId)} is traded out on another row.`);
    } else if (isPlaceholderId(t.inId) || !playersById.has(t.inId)) {
      problems.set(index, "Pick a real player in.");
    } else if (squad.has(t.inId)) {
      problems.set(index, `${name(t.inId)} is already in your team.`);
    } else if (earlier.some((e) => e.inId === t.inId)) {
      problems.set(index, `${name(t.inId)} is picked on another row.`);
    }
  });

  return problems;
}
