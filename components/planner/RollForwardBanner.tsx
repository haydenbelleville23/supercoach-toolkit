"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";

import PlayerSelect from "@/components/ui/PlayerSelect";
import { formatMoney } from "@/lib/format";
import { toMatchPlayer } from "@/lib/planner/evaluatePlan";
import { isPlaceholderId, placeholderName } from "@/lib/planner/placeholders";
import { checkSquadPositions } from "@/lib/planner/positionMatching";
import {
  applyRoll,
  clearRound,
  enteredTradeProblems,
  enteredTradesPlan,
  hasRoundContent,
  linePrices,
  nextPendingRound,
  placeholderProblems,
  plansForRound,
  previewRoll,
  realPriceBefore,
  ROLL_LINE_REASON,
  rollNumbers,
  squadAfterRoll,
  stillPending,
  type RollChoices,
  type RollLine,
} from "@/lib/planner/rollForward";
import {
  isValidStartingValue,
  parseBoosts,
  parseSignedCash,
  parseWhole,
  STARTING_VALUES_REASON,
} from "@/lib/planner/startingValues";
import type { MyTeam, PlannedTrade, TradePlan } from "@/lib/planner/types";
import { saveMyTeam } from "@/lib/planner/useMyTeam";
import { PAGE_NAME_VARIANT } from "@/lib/players/shortName";
import { getRoundTradeLimit, TRADE_RULES, type RuleFixture } from "@/lib/rules/squadRules";

import type { Player } from "@/types/player";

import { plannerFixtures, plannerPlayersById, PLANNER_COMPLETED_ROUND } from "./plannerData";
import { TradeSide } from "./RoundCard";
import StartingValueField from "./StartingValueField";

/**
 * "Round N plan: did you make these trades?" Shown on My Team and the
 * Trade Planner once the last completed round has moved past a planned
 * round (lib/planner/rollForward.ts). One round at a time, oldest first.
 *
 * The choices are equal cards: one per plan with trades in the round, and
 * "Enter Different Trades". Each opens the same "Confirm Round N Trades"
 * dialog. Discard is a smaller button beneath, with its own confirm.
 */

/** Shared by every choice card, so they're the same size and weight. */
export const CHOICE_CARD =
  "flex h-full min-w-0 flex-col gap-2 rounded-xl border border-amber-500/30 bg-slate-950/40 p-3";
export const CHOICE_BUTTON =
  "mt-auto w-full rounded-lg bg-amber-400 px-3 py-2 text-sm font-semibold text-amber-950 hover:bg-amber-300";
const SECONDARY =
  "rounded-lg border border-amber-400/50 px-3 py-1.5 text-sm font-semibold text-amber-100 hover:border-amber-300";

export interface RollForwardBannerProps {
  team: MyTeam;
  /** Where it's shown (both pages behave the same). */
  page?: "my-team" | "trade-planner";
  /** Last completed round (default: the site's). */
  completedRound?: number;
  /** Real players (default: the planner's). */
  playersById?: Map<number, Player>;
  fixtures?: RuleFixture[];
}

export default function RollForwardBanner({
  team,
  completedRound = PLANNER_COMPLETED_ROUND,
  playersById = plannerPlayersById,
  fixtures = plannerFixtures,
}: RollForwardBannerProps) {
  const round = nextPendingRound(team, completedRound);
  if (round === null) return null;

  // Keyed by round: the next pending round starts from a clean state.
  return (
    <RoundBanner
      key={round}
      team={team}
      round={round}
      completedRound={completedRound}
      playersById={playersById}
      fixtures={fixtures}
    />
  );
}

type Mode = { kind: "ask" } | { kind: "discard" } | { kind: "confirm"; planId: string | null };

function RoundBanner({
  team,
  round,
  completedRound,
  playersById,
  fixtures,
}: {
  team: MyTeam;
  round: number;
  completedRound: number;
  playersById: Map<number, Player>;
  fixtures: RuleFixture[];
}) {
  const [mode, setMode] = useState<Mode>({ kind: "ask" });
  const [gone, setGone] = useState(false);
  const headingId = useId();

  const plans = plansForRound(team, round);
  const name = nameOf(team, playersById);

  // Another tab or an import already handled this round.
  if (gone) {
    return (
      <section role="status" className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 text-sm text-amber-100">
        Round {round} was already handled (in another tab or by an import). Nothing was changed.
      </section>
    );
  }

  return (
    <section
      aria-labelledby={headingId}
      className="space-y-3 rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 text-sm text-amber-100"
    >
      <h2 id={headingId} className="text-base font-semibold text-amber-50">
        Round {round} plan: did you make these trades?
      </h2>

      {/* Equal cards: a row on desktop (equal widths), stacked on phones. */}
      <div className="grid auto-rows-fr gap-3 sm:auto-cols-fr sm:grid-flow-col" data-testid="roll-forward-choices">
        {plans.map((plan) => (
          <div key={plan.id} className={CHOICE_CARD} data-testid="roll-forward-choice">
            <p className="font-semibold text-amber-50">{plan.name}</p>
            <PlanTrades plan={plan} round={round} name={name} />
            <button type="button" className={CHOICE_BUTTON} onClick={() => setMode({ kind: "confirm", planId: plan.id })}>
              Apply {plan.name}
            </button>
          </div>
        ))}
        <div className={CHOICE_CARD} data-testid="roll-forward-choice">
          <p className="font-semibold text-amber-50">Something else</p>
          <p>Type in what you actually did.</p>
          <button type="button" className={CHOICE_BUTTON} onClick={() => setMode({ kind: "confirm", planId: null })}>
            Enter Different Trades
          </button>
        </div>
      </div>

      {mode.kind === "discard" ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold">Remove Round {round} from all plans?</span>
          <button
            type="button"
            className={SECONDARY}
            onClick={() => {
              if (!stillPending(team, round, completedRound, null, null)) return setGone(true);
              saveMyTeam(clearRound(team, round));
            }}
          >
            Remove
          </button>
          <button type="button" className={SECONDARY} onClick={() => setMode({ kind: "ask" })}>
            Cancel
          </button>
        </div>
      ) : (
        <button
          type="button"
          className="text-xs font-semibold text-amber-200 underline underline-offset-2 hover:text-amber-100"
          onClick={() => setMode({ kind: "discard" })}
        >
          Discard
        </button>
      )}

      {mode.kind === "confirm" && (
        <ConfirmDialog
          team={team}
          plan={mode.planId === null ? null : (plans.find((p) => p.id === mode.planId) ?? null)}
          round={round}
          completedRound={completedRound}
          playersById={playersById}
          fixtures={fixtures}
          name={name}
          onCancel={() => setMode({ kind: "ask" })}
          onGone={() => setGone(true)}
          onSave={saveMyTeam}
        />
      )}
    </section>
  );
}

/** Names for real players and this team's placeholders. */
function nameOf(team: MyTeam, playersById: Map<number, Player>) {
  return (id: number | null): string => {
    if (id === null) return "nobody";
    if (isPlaceholderId(id)) {
      const placeholder = team.placeholders?.find((p) => p.id === id);
      return placeholder ? placeholderName(placeholder) : "Rookie (TBC)";
    }
    return playersById.get(id)?.name ?? `Player ${id}`;
  };
}

function PlanTrades({ plan, round, name }: { plan: TradePlan; round: number; name: (id: number | null) => string }) {
  const planRound = plan.rounds[round];
  const trades = (planRound?.trades ?? []).filter((t) => t.outId !== null || t.inId !== null);
  if (!hasRoundContent(planRound)) return null;

  return (
    <div>
      {trades.length === 0 ? (
        <p>This plan only uses a boost in Round {round}, with no trades.</p>
      ) : (
        <ul className="space-y-0.5">
          {trades.map((t, i) => (
            <li key={i}>
              {t.outId === null ? "No player" : name(t.outId)} out, {t.inId === null ? "no player" : name(t.inId)} in
            </li>
          ))}
        </ul>
      )}
      {planRound?.boost && trades.length > 0 && <p className="mt-1 text-amber-200">Boost used this round.</p>}
    </div>
  );
}

const EMPTY_TRADE: PlannedTrade = { outId: null, inId: null };

/**
 * "Confirm Round N Trades": a plan's trades (plan set) or trades you type
 * in (plan null). Real prices before the round, the numbers to save, and
 * nothing saved until confirmed.
 */
function ConfirmDialog({
  team,
  plan,
  round,
  completedRound,
  playersById,
  fixtures,
  name,
  onCancel,
  onGone,
  onSave,
}: {
  team: MyTeam;
  plan: TradePlan | null;
  round: number;
  completedRound: number;
  playersById: Map<number, Player>;
  fixtures: RuleFixture[];
  name: (id: number | null) => string;
  onCancel: () => void;
  onGone: () => void;
  onSave: (team: MyTeam) => void;
}) {
  const titleId = useId();
  const reasonId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const entering = plan === null;

  // The plan round as it was when this opened (checked again on confirm).
  const [snapshot] = useState(() => (plan ? JSON.stringify(plan.rounds[round] ?? null) : null));
  const [choices, setChoices] = useState<RollChoices>({});
  // Typed-in trades ("Enter Different Trades").
  const [rows, setRows] = useState<PlannedTrade[]>([]);
  const [boost, setBoost] = useState(false);
  const [noTrades, setNoTrades] = useState(false);
  // Typed numbers; until a box is changed it follows the computed value.
  const [typed, setTyped] = useState<Partial<Record<"cashInBank" | "tradesRemaining" | "boostsRemaining", number | null>>>({});

  const source = useMemo(
    () => plan ?? enteredTradesPlan(round, noTrades ? [] : rows, noTrades ? false : boost),
    [plan, round, rows, boost, noTrades],
  );
  const preview = useMemo(
    () => previewRoll({ team, plan: source, round, playersById, fixtures }),
    [team, source, round, playersById, fixtures],
  );
  // Typed-in prices are the ones you mean: used as given.
  const effective: RollChoices = entering
    ? {
        useTyped: Object.fromEntries(
          rows.map((r, i) => [i, { out: r.outPriceOverride !== undefined, in: r.inPriceOverride !== undefined }]),
        ),
      }
    : choices;

  const computed = rollNumbers(team, preview, effective, playersById);
  const value = <K extends keyof typeof computed>(key: K) => (key in typed ? (typed[key] ?? null) : computed[key]);
  const cash = value("cashInBank");
  const trades = value("tradesRemaining");
  const boosts = value("boostsRemaining");
  const numbersValid =
    cash !== null &&
    Number.isFinite(cash) &&
    isValidStartingValue("tradesRemaining", trades) &&
    isValidStartingValue("boostsRemaining", boosts);

  const nameProblems = entering ? new Map<number, string>() : placeholderProblems(team, preview, choices, playersById);
  const rowProblems = entering && !noTrades ? enteredTradeProblems(team, rows, playersById) : new Map<number, string>();
  const limit = getRoundTradeLimit(round, entering ? boost : preview.boost, fixtures);
  const overLimit = entering && !noTrades && rows.length > limit;
  const complete = rows.filter((r, i) => r.outId !== null && r.inId !== null && !rowProblems.has(i)).length;

  const blockReason = !numbersValid
    ? STARTING_VALUES_REASON
    : nameProblems.size > 0
      ? "Pick the real player for every Rookie (TBC)."
      : entering && !noTrades && rowProblems.size > 0
        ? "Fix the trades marked in red."
        : overLimit
          ? `Round ${round} allows ${limit} trades.`
          : entering && !noTrades && complete === 0
            ? "Add a trade, or tick No trades made."
            : null;

  // Squad shape after these trades: the usual warnings, never blocking.
  const squadKey = squadAfterRoll(team, preview, effective).join(",");
  const shapeWarnings = useMemo(() => {
    const pins = new Map(team.players.map((p) => [p.id, p.pin]));
    const resolved = squadKey.split(",").map((id) => playersById.get(Number(id)));
    // A Rookie (TBC) still to be named: its row already says so.
    if (resolved.some((p) => !p)) return [];
    const players = resolved as Player[];
    return checkSquadPositions(players.map((p) => toMatchPlayer(p, pins.get(p.id) ?? null))).problems;
  }, [team, playersById, squadKey]);

  useEffect(() => {
    panelRef.current?.focus();
  }, []);

  // Focus stays in the dialog; Escape closes it (not while a picker or
  // price box is handling its own Escape).
  const onKeyDown = (event: React.KeyboardEvent) => {
    const target = event.target as HTMLElement;
    if (event.key === "Escape" && !target.closest("input, [role=listbox]")) {
      onCancel();
      return;
    }
    if (event.key !== "Tab" || !panelRef.current) return;
    const focusable = [
      ...panelRef.current.querySelectorAll<HTMLElement>(
        'button:not([disabled]), input:not([disabled]), select:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
      ),
    ];
    if (focusable.length === 0) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && (document.activeElement === first || document.activeElement === panelRef.current)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  const confirm = () => {
    if (!stillPending(team, round, completedRound, plan?.id ?? null, snapshot)) return onGone();
    onSave(
      applyRoll(team, preview, effective, { cashInBank: cash, tradesRemaining: trades, boostsRemaining: boosts }, playersById),
    );
  };

  const skipped = preview.lines.filter((l) => l.status !== "apply");
  const squadAfter = squadKey.split(",").map(Number);

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-black/70 p-3 sm:p-6" onKeyDown={onKeyDown}>
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="mx-auto max-w-2xl rounded-2xl border border-slate-700 bg-slate-900 p-4 text-sm text-slate-200 outline-none sm:p-6"
      >
        <h2 id={titleId} className="text-lg font-semibold text-white">
          Confirm Round {round} Trades
        </h2>
        <p className="mt-0.5 text-xs text-slate-400">{plan ? `From ${plan.name}` : "Trades you entered"}</p>

        <div className="mt-4 space-y-3">
          {entering ? (
            <EnteredTrades
              team={team}
              round={round}
              rows={rows}
              setRows={setRows}
              boost={boost}
              setBoost={setBoost}
              noTrades={noTrades}
              setNoTrades={setNoTrades}
              limit={limit}
              problems={rowProblems}
              playersById={playersById}
            />
          ) : (
            <>
              {preview.applied.length === 0 && (
                <p>{preview.boost ? "No trades: this only uses a boost." : "No complete trades to apply."}</p>
              )}
              {preview.applied.map((line) => (
                <PlanTradeRow
                  key={line.index}
                  team={team}
                  line={line}
                  round={round}
                  name={name}
                  choices={choices}
                  setChoices={setChoices}
                  problem={nameProblems.get(line.index) ?? null}
                  playersById={playersById}
                  squadAfter={squadAfter}
                />
              ))}
              {skipped.length > 0 && (
                <div>
                  <p className="font-semibold text-white">Not applied</p>
                  <ul className="mt-1 list-disc space-y-0.5 pl-5">
                    {skipped.map((line) => (
                      <li key={line.index}>
                        {name(line.outId)} out, {name(line.inId)} in:{" "}
                        {ROLL_LINE_REASON[line.status as Exclude<RollLine["status"], "apply">]}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          )}
        </div>

        {(preview.warnings.length > 0 || shapeWarnings.length > 0) && (
          <ul className="mt-3 space-y-1 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-amber-100">
            {[...preview.warnings, ...shapeWarnings].map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        )}

        <hr className="my-4 border-slate-700" />

        <section aria-label={`Your numbers after Round ${round}`} className="grid gap-3 sm:grid-cols-3">
          <div className="min-w-0">
            <StartingValueField
              label="Cash in bank ($)"
              money
              placeholder="e.g. 450,000"
              parse={parseSignedCash}
              value={cash}
              onChange={(v) => setTyped((t) => ({ ...t, cashInBank: v }))}
            />
            {cash !== null && cash < 0 && (
              <p className="mt-1 text-xs font-semibold text-red-400">
                Below zero. You can save it; My Team will ask you to correct it before planning.
              </p>
            )}
          </div>
          <div className="min-w-0">
            <StartingValueField
              label="Trades remaining"
              placeholder="e.g. 30"
              parse={(text) => parseWhole(text)}
              value={trades}
              onChange={(v) => setTyped((t) => ({ ...t, tradesRemaining: v }))}
            />
          </div>
          <div className="min-w-0">
            <StartingValueField
              label="Boosts remaining"
              placeholder="0 to 5"
              parse={parseBoosts}
              value={boosts}
              onChange={(v) => setTyped((t) => ({ ...t, boostsRemaining: v }))}
            />
          </div>
        </section>
        <p className="mt-2 text-xs text-slate-400">
          Worked out at real prices before Round {round}. Check against AFL SuperCoach before saving.
        </p>

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button
            type="button"
            className="h-11 rounded-lg bg-violet-500 px-4 text-sm font-semibold text-white hover:bg-violet-400 disabled:opacity-50"
            disabled={blockReason !== null}
            aria-describedby={blockReason ? reasonId : undefined}
            onClick={confirm}
          >
            Confirm and save
          </button>
          <button
            type="button"
            className="h-11 rounded-lg border border-slate-700 px-4 text-sm font-semibold text-slate-200 hover:border-slate-500"
            onClick={onCancel}
          >
            Cancel
          </button>
          {blockReason && (
            <span id={reasonId} className="text-xs font-semibold text-red-400">
              {blockReason}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

/** One side of a trade: name, position and team, price on the right. */
function Side({
  label,
  player,
  fallbackName,
  children,
}: {
  label: "Out" | "In";
  player: Player | null;
  fallbackName: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="min-w-0 rounded-lg border border-slate-800 bg-slate-950/60 p-2.5">
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">{label}</p>
      <p className="font-semibold text-white">{player?.name ?? fallbackName}</p>
      {player && (
        <p className="text-xs text-slate-400">
          {player.positions.join("/")} · {player.team || "No team"}
        </p>
      )}
      {children}
    </div>
  );
}

/** A price on the right; with a typed price, a choice of the two. */
function PriceChoice({
  real,
  typedPrice,
  useTyped,
  onChoose,
  groupName,
}: {
  real: number | null;
  typedPrice: number | null;
  useTyped: boolean;
  onChoose: (useTyped: boolean) => void;
  groupName: string;
}) {
  const realText = real === null ? "no price found" : formatMoney(real);
  if (typedPrice === null) {
    return <p className="mt-1 text-right font-semibold tabular-nums text-white">{realText}</p>;
  }
  return (
    <fieldset className="mt-1 space-y-1 text-right">
      <legend className="sr-only">Price</legend>
      <label className="flex items-center justify-end gap-1.5 tabular-nums">
        Real price {realText}
        <input type="radio" name={groupName} checked={!useTyped} onChange={() => onChoose(false)} />
      </label>
      <label className="flex items-center justify-end gap-1.5 tabular-nums">
        Your price {formatMoney(typedPrice)}
        <input type="radio" name={groupName} checked={useTyped} onChange={() => onChoose(true)} />
      </label>
    </fieldset>
  );
}

const ARROW = (
  <span aria-hidden="true" className="self-center justify-self-center text-lg text-slate-400 max-sm:rotate-90">
    →
  </span>
);
const ROW = "grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]";

/** A plan's trade: out → in. A placeholder brought in needs the real player. */
function PlanTradeRow({
  team,
  line,
  round,
  name,
  choices,
  setChoices,
  problem,
  playersById,
  squadAfter,
}: {
  team: MyTeam;
  line: RollLine;
  round: number;
  name: (id: number | null) => string;
  choices: RollChoices;
  setChoices: React.Dispatch<React.SetStateAction<RollChoices>>;
  problem: string | null;
  playersById: Map<number, Player>;
  squadAfter: number[];
}) {
  const inId = line.inId as number;
  const outId = line.outId as number;
  const placeholderIn = isPlaceholderId(inId);
  const position = team.placeholders?.find((p) => p.id === inId)?.position;
  const chosenId = choices.replacements?.[inId];
  const chosen = chosenId === undefined ? null : (playersById.get(chosenId) ?? null);
  const prices = linePrices(line, choices, playersById, round);
  const problemId = useId();

  const setTyped = (side: "out" | "in", useTyped: boolean) =>
    setChoices((c) => ({ ...c, useTyped: { ...c.useTyped, [line.index]: { ...c.useTyped?.[line.index], [side]: useTyped } } }));
  const setReplacement = (playerId: number | null) =>
    setChoices((c) => {
      const replacements = { ...c.replacements };
      if (playerId === null) delete replacements[inId];
      else replacements[inId] = playerId;
      return { ...c, replacements };
    });

  // Real players of the placeholder's position (dual positions count).
  const candidates = useMemo(
    () => (placeholderIn ? [...playersById.values()].filter((p) => position === undefined || p.positions.includes(position)) : []),
    [placeholderIn, playersById, position],
  );
  const exclude = useMemo(() => new Set(squadAfter.filter((id) => id !== chosenId)), [squadAfter, chosenId]);

  return (
    <div className={`rounded-xl border p-2 ${problem ? "border-red-400/60" : "border-slate-800"}`} data-testid="confirm-trade-row">
      <div className={ROW}>
        <Side label="Out" player={playersById.get(outId) ?? null} fallbackName={name(outId)}>
          <PriceChoice
            real={line.outReal}
            typedPrice={line.outTyped}
            useTyped={!!choices.useTyped?.[line.index]?.out}
            onChoose={(t) => setTyped("out", t)}
            groupName={`round-${round}-trade-${line.index}-out`}
          />
        </Side>
        {ARROW}
        {placeholderIn ? (
          <Side label="In" player={chosen} fallbackName={name(inId)}>
            <div className="mt-2">
              <PlayerSelect
                players={candidates}
                value={chosen}
                onSelect={(player) => setReplacement(player.id)}
                onClear={() => setReplacement(null)}
                excludeIds={exclude}
                priceFor={(player) => realPriceBefore(player, round)}
                label={`Who did you bring in for ${name(inId)}?`}
                placeholder="Who did you bring in?"
                idPrefix={`roll-${round}-${line.index}`}
                ariaDescribedBy={problem ? problemId : undefined}
                nameVariant={PAGE_NAME_VARIANT.myTeam}
              />
            </div>
            {chosen && (
              <>
                <p className="mt-1 text-right font-semibold tabular-nums text-white">
                  {prices.in === null ? "no price found" : formatMoney(prices.in)}
                </p>
                <p className="mt-0.5 text-right text-xs text-slate-400">Priced at his real price before Round {round}.</p>
              </>
            )}
          </Side>
        ) : (
          <Side label="In" player={playersById.get(inId) ?? null} fallbackName={name(inId)}>
            <PriceChoice
              real={line.inReal}
              typedPrice={line.inTyped}
              useTyped={!!choices.useTyped?.[line.index]?.in}
              onChoose={(t) => setTyped("in", t)}
              groupName={`round-${round}-trade-${line.index}-in`}
            />
          </Side>
        )}
      </div>
      {problem && (
        <p id={problemId} className="mt-2 text-xs font-semibold text-red-400">
          {problem}
        </p>
      )}
    </div>
  );
}

/** "Enter Different Trades": rows you fill in, up to the round's limit. */
function EnteredTrades({
  team,
  round,
  rows,
  setRows,
  boost,
  setBoost,
  noTrades,
  setNoTrades,
  limit,
  problems,
  playersById,
}: {
  team: MyTeam;
  round: number;
  rows: PlannedTrade[];
  setRows: React.Dispatch<React.SetStateAction<PlannedTrade[]>>;
  boost: boolean;
  setBoost: (boost: boolean) => void;
  noTrades: boolean;
  setNoTrades: (noTrades: boolean) => void;
  limit: number;
  problems: Map<number, string>;
  playersById: Map<number, Player>;
}) {
  // Real players only: a played round can't bring in a Rookie (TBC).
  const realPlayers = useMemo(() => [...playersById.values()], [playersById]);
  const squad = useMemo(
    () => team.players.map((p) => playersById.get(p.id)).filter((p): p is Player => !!p),
    [team, playersById],
  );
  const squadIds = new Set(team.players.map((p) => p.id));
  const priceFor = (player: Player) => realPriceBefore(player, round);
  const boostsLeft = team.boostsRemaining;

  const update = (index: number, change: Partial<PlannedTrade>) =>
    setRows((current) =>
      current.map((row, i) => {
        if (i !== index) return row;
        const next = { ...row, ...change };
        // A typed price belongs to its player: dropped when the player changes.
        if ("outId" in change) delete next.outPriceOverride;
        if ("inId" in change) delete next.inPriceOverride;
        return next;
      }),
    );
  const setPrice = (index: number, side: "out" | "in", price: number | null) =>
    setRows((current) =>
      current.map((row, i) => {
        if (i !== index) return row;
        const next = { ...row };
        const key = side === "out" ? "outPriceOverride" : "inPriceOverride";
        if (price === null) delete next[key];
        else next[key] = price;
        return next;
      }),
    );

  return (
    <div className="space-y-3">
      <label className="flex items-center gap-2 font-semibold text-white">
        <input type="checkbox" checked={noTrades} onChange={(e) => setNoTrades(e.target.checked)} />
        No trades made
      </label>

      {!noTrades && (
        <>
          {rows.length === 0 && <p className="text-slate-300">No trades yet. Add each trade you made in Round {round}.</p>}
          {rows.map((row, index) => {
            const problem = problems.get(index);
            const otherOuts = new Set(rows.filter((_, i) => i !== index).map((r) => r.outId));
            const otherIns = rows
              .filter((_, i) => i !== index)
              .map((r) => r.inId)
              .filter((id): id is number => id !== null);
            const label = `Round ${round} trade ${index + 1}`;
            const real = (id: number | null) => (id === null ? null : realPriceBefore(playersById.get(id), round));
            const outPlayer = row.outId === null ? null : (playersById.get(row.outId) ?? null);
            const inPlayer = row.inId === null ? null : (playersById.get(row.inId) ?? null);

            return (
              <div
                key={index}
                className={`rounded-xl border p-2 ${problem ? "border-red-400/60" : "border-slate-800"}`}
                data-testid="confirm-trade-row"
              >
                <div className={ROW}>
                  <TradeSide
                    side="out"
                    label={`${label}: player out`}
                    priceLabel={`${label}: price out`}
                    placeholderText="Player out…"
                    players={squad.filter((p) => !otherOuts.has(p.id))}
                    value={outPlayer}
                    priceFor={priceFor}
                    onSelect={(player) => update(index, { outId: player.id })}
                    onClear={() => update(index, { outId: null })}
                    price={row.outId === null ? null : (row.outPriceOverride ?? real(row.outId))}
                    defaultPrice={real(row.outId)}
                    overridden={row.outPriceOverride !== undefined}
                    placeholder={row.outId !== null && isPlaceholderId(row.outId)}
                    onSetPrice={(price) => setPrice(index, "out", price)}
                  />
                  {ARROW}
                  <TradeSide
                    side="in"
                    label={`${label}: player in`}
                    priceLabel={`${label}: price in`}
                    placeholderText="Player in…"
                    players={realPlayers}
                    excludeIds={new Set([...squadIds, ...otherIns])}
                    value={inPlayer}
                    priceFor={priceFor}
                    onSelect={(player) => update(index, { inId: player.id })}
                    onClear={() => update(index, { inId: null })}
                    price={row.inId === null ? null : (row.inPriceOverride ?? real(row.inId))}
                    defaultPrice={real(row.inId)}
                    overridden={row.inPriceOverride !== undefined}
                    placeholder={false}
                    onSetPrice={(price) => setPrice(index, "in", price)}
                  />
                </div>
                <div className="mt-2 flex items-center justify-between gap-2">
                  {problem ? <p className="text-xs font-semibold text-red-400">{problem}</p> : <span />}
                  <button
                    type="button"
                    className="h-9 rounded-md border border-slate-700 px-3 text-xs font-semibold text-slate-200 hover:border-slate-500"
                    onClick={() => setRows((current) => current.filter((_, i) => i !== index))}
                    aria-label={`Remove ${label}`}
                  >
                    Remove
                  </button>
                </div>
              </div>
            );
          })}

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              className="h-10 rounded-lg border border-violet-400/60 px-3 text-sm font-semibold text-violet-200 hover:border-violet-300 disabled:opacity-50"
              disabled={rows.length >= limit}
              onClick={() => setRows((current) => [...current, EMPTY_TRADE])}
            >
              + Add trade
            </button>
            <span className="text-xs text-slate-400">
              {rows.length} of {limit} trades this round
            </span>
            {/* One toggle: a round takes at most maxBoostsPerRound (1) boost. */}
            {boostsLeft !== 0 && TRADE_RULES.maxBoostsPerRound > 0 && (
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={boost} onChange={(e) => setBoost(e.target.checked)} />
                Boost this round
              </label>
            )}
          </div>
          {rows.length > limit && (
            <p className="text-xs font-semibold text-red-400">
              Round {round} allows {limit} trades. Remove a trade{boost ? "" : " or tick Boost"}.
            </p>
          )}
        </>
      )}
    </div>
  );
}
