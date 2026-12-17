"use client";

import Link from "next/link";
import { useEffect, useId, useMemo, useRef, useState } from "react";

import PlayerSelect from "@/components/ui/PlayerSelect";
import { formatMoney } from "@/lib/format";
import { isPlaceholderId, placeholderName } from "@/lib/planner/placeholders";
import {
  applyRoll,
  clearRound,
  hasRoundContent,
  linePrices,
  markRoundDone,
  nextPendingRound,
  plansForRound,
  previewRoll,
  realPriceBefore,
  ROLL_LINE_REASON,
  rollNumbers,
  stillPending,
  type RollChoices,
  type RollLine,
} from "@/lib/planner/rollForward";
import {
  isValidStartingValue,
  parseBoosts,
  parseSignedCash,
  parseWhole,
  startingValues,
  STARTING_VALUES_REASON,
} from "@/lib/planner/startingValues";
import type { MyTeam, TradePlan } from "@/lib/planner/types";
import { saveMyTeam } from "@/lib/planner/useMyTeam";
import { PAGE_NAME_VARIANT } from "@/lib/players/shortName";
import type { RuleFixture } from "@/lib/rules/squadRules";

import type { Player } from "@/types/player";

import { plannerFixtures, plannerPlayersById, PLANNER_COMPLETED_ROUND } from "./plannerData";
import StartingValueField from "./StartingValueField";

/**
 * "Round N plan: did you make these trades?" Shown on My Team and the
 * Trade Planner once the last completed round has moved past a planned
 * round (lib/planner/rollForward.ts). One round at a time, oldest first.
 */

/**
 * "I made different trades" on the Trade Planner opens My Team in its
 * editing step for that round (kept across the in-app navigation only).
 */
let editRequest: number | null = null;

const PRIMARY =
  "rounded-lg bg-amber-400 px-3 py-1.5 text-sm font-semibold text-amber-950 hover:bg-amber-300 disabled:opacity-50";
const SECONDARY =
  "rounded-lg border border-amber-400/50 px-3 py-1.5 text-sm font-semibold text-amber-100 hover:border-amber-300";

export interface RollForwardBannerProps {
  team: MyTeam;
  page: "my-team" | "trade-planner";
  /** Last completed round (default: the site's). */
  completedRound?: number;
  /** Real players (default: the planner's). */
  playersById?: Map<number, Player>;
  fixtures?: RuleFixture[];
}

export default function RollForwardBanner({
  team,
  page,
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
      page={page}
      round={round}
      completedRound={completedRound}
      playersById={playersById}
      fixtures={fixtures}
    />
  );
}

type Mode = { kind: "ask" } | { kind: "discard" } | { kind: "edit" } | { kind: "apply"; planId: string };

function RoundBanner({
  team,
  page,
  round,
  completedRound,
  playersById,
  fixtures,
}: Required<RollForwardBannerProps> & { round: number }) {
  const [mode, setMode] = useState<Mode>(() =>
    page === "my-team" && editRequest === round ? { kind: "edit" } : { kind: "ask" },
  );
  const [gone, setGone] = useState(false);
  const headingId = useId();

  const plans = plansForRound(team, round);
  const name = nameOf(team, playersById);

  const finish = (next: MyTeam) => {
    editRequest = null;
    saveMyTeam(next);
  };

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

      {plans.map((plan) => (
        <PlanSummary
          key={plan.id}
          plan={plan}
          round={round}
          name={name}
          showName={plans.length > 1}
          action={
            mode.kind === "ask" && plans.length > 1 ? (
              <button type="button" className={PRIMARY} onClick={() => setMode({ kind: "apply", planId: plan.id })}>
                Apply {plan.name}
              </button>
            ) : null
          }
        />
      ))}

      {mode.kind === "ask" && (
        <div className="flex flex-wrap gap-2">
          {plans.length === 1 && (
            <button type="button" className={PRIMARY} onClick={() => setMode({ kind: "apply", planId: plans[0].id })}>
              Apply them
            </button>
          )}
          {page === "my-team" ? (
            <button type="button" className={SECONDARY} onClick={() => setMode({ kind: "edit" })}>
              I made different trades
            </button>
          ) : (
            <Link href="/my-team" className={SECONDARY} onClick={() => (editRequest = round)}>
              I made different trades (edit My Team)
            </Link>
          )}
          <button type="button" className={SECONDARY} onClick={() => setMode({ kind: "discard" })}>
            Discard
          </button>
        </div>
      )}

      {mode.kind === "discard" && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold">Remove Round {round} from all plans?</span>
          <button
            type="button"
            className={PRIMARY}
            onClick={() => {
              if (!stillPending(team, round, completedRound, null, null)) return setGone(true);
              finish(clearRound(team, round));
            }}
          >
            Remove
          </button>
          <button type="button" className={SECONDARY} onClick={() => setMode({ kind: "ask" })}>
            Cancel
          </button>
        </div>
      )}

      {mode.kind === "edit" && (
        <EditStep
          team={team}
          round={round}
          onBack={() => {
            editRequest = null;
            setMode({ kind: "ask" });
          }}
          onConfirm={() => {
            if (!stillPending(team, round, completedRound, null, null)) return setGone(true);
            finish(markRoundDone(team, round));
          }}
        />
      )}

      {mode.kind === "apply" && (
        <ApplyDialog
          team={team}
          plan={plans.find((p) => p.id === mode.planId) ?? plans[0]}
          round={round}
          completedRound={completedRound}
          playersById={playersById}
          fixtures={fixtures}
          name={name}
          onCancel={() => setMode({ kind: "ask" })}
          onGone={() => setGone(true)}
          onSave={finish}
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

function PlanSummary({
  plan,
  round,
  name,
  showName,
  action,
}: {
  plan: TradePlan;
  round: number;
  name: (id: number | null) => string;
  showName: boolean;
  action: React.ReactNode;
}) {
  const planRound = plan.rounds[round];
  const trades = (planRound?.trades ?? []).filter((t) => t.outId !== null || t.inId !== null);
  if (!hasRoundContent(planRound)) return null;

  return (
    <div className="rounded-xl border border-amber-500/30 bg-slate-950/40 p-3">
      {showName && <p className="mb-1 font-semibold text-amber-50">{plan.name}</p>}
      {trades.length === 0 ? (
        <p>This plan only uses a boost in Round {round}, with no trades.</p>
      ) : (
        <ul className="space-y-0.5">
          {trades.map((t, i) => (
            <li key={i}>
              {t.outId === null || t.inId === null
                ? `${t.outId === null ? "No player" : name(t.outId)} out, ${t.inId === null ? "no player" : name(t.inId)} in`
                : `${name(t.outId)} out, ${name(t.inId)} in`}
            </li>
          ))}
        </ul>
      )}
      {planRound?.boost && trades.length > 0 && <p className="mt-1 text-amber-200">Boost used this round.</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

/** "I made different trades": edit My Team below, then confirm the round. */
function EditStep({ team, round, onBack, onConfirm }: { team: MyTeam; round: number; onBack: () => void; onConfirm: () => void }) {
  const ready = startingValues(team) !== null;
  const reasonId = useId();

  return (
    <div className="space-y-2">
      <p>
        Change your squad, cash, trades and boosts below to match what you did in Round {round}, then confirm.
        Round {round} will be removed from all plans.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          className={PRIMARY}
          disabled={!ready}
          aria-describedby={ready ? undefined : reasonId}
          onClick={onConfirm}
        >
          Confirm my Round {round} team
        </button>
        <button type="button" className={SECONDARY} onClick={onBack}>
          Back
        </button>
        {!ready && (
          <span id={reasonId} className="text-xs font-semibold text-red-300">
            {STARTING_VALUES_REASON}
          </span>
        )}
      </div>
    </div>
  );
}

/** Apply: check each trade's price, name any placeholders, confirm the numbers. */
function ApplyDialog({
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
  plan: TradePlan;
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
  // The plan round as it was when this opened (checked again on confirm).
  const [snapshot] = useState(() => JSON.stringify(plan.rounds[round] ?? null));
  const [choices, setChoices] = useState<RollChoices>({});
  // Typed numbers; until a box is changed it follows the computed value.
  const [typed, setTyped] = useState<Partial<Record<"cashInBank" | "tradesRemaining" | "boostsRemaining", number | null>>>({});

  const preview = useMemo(
    () => previewRoll({ team, plan, round, playersById, fixtures }),
    [team, plan, round, playersById, fixtures],
  );
  const computed = rollNumbers(team, preview, choices, playersById);
  const value = <K extends keyof typeof computed>(key: K) => (key in typed ? (typed[key] ?? null) : computed[key]);
  const cash = value("cashInBank");
  const trades = value("tradesRemaining");
  const boosts = value("boostsRemaining");
  const valid =
    cash !== null &&
    Number.isFinite(cash) &&
    isValidStartingValue("tradesRemaining", trades) &&
    isValidStartingValue("boostsRemaining", boosts);

  useEffect(() => {
    panelRef.current?.focus();
  }, []);

  const skipped = preview.lines.filter((l) => l.status !== "apply");
  // Players already in the squad after these trades can't be the real rookie.
  const squadAfter = new Set(
    team.players
      .map((p) => p.id)
      .filter((id) => !preview.applied.some((l) => l.outId === id))
      .concat(Object.values(choices.replacements ?? {})),
  );

  const setTypedPrice = (index: number, side: "out" | "in", useTyped: boolean) =>
    setChoices((c) => ({
      ...c,
      useTyped: { ...c.useTyped, [index]: { ...c.useTyped?.[index], [side]: useTyped } },
    }));

  const setReplacement = (placeholderId: number, playerId: number | null) =>
    setChoices((c) => {
      const replacements = { ...c.replacements };
      if (playerId === null) delete replacements[placeholderId];
      else replacements[placeholderId] = playerId;
      return { ...c, replacements };
    });

  const confirm = () => {
    if (!stillPending(team, round, completedRound, plan.id, snapshot)) return onGone();
    onSave(
      applyRoll(team, preview, choices, { cashInBank: cash, tradesRemaining: trades, boostsRemaining: boosts }, playersById),
    );
  };

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-black/70 p-4" onKeyDown={(e) => e.key === "Escape" && onCancel()}>
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="mx-auto max-w-lg space-y-4 rounded-2xl border border-slate-700 bg-slate-900 p-5 text-sm text-slate-200 outline-none"
      >
        <h2 id={titleId} className="text-lg font-semibold text-white">
          Apply {plan.name}: Round {round}
        </h2>

        {preview.applied.length === 0 && !preview.boost && <p>No complete trades to apply.</p>}
        {preview.applied.length === 0 && preview.boost && <p>No trades: this only uses a boost.</p>}

        {preview.applied.length > 0 && (
          <ul className="space-y-3">
            {preview.applied.map((line) => (
              <TradeLine
                key={line.index}
                line={line}
                round={round}
                name={name}
                choices={choices}
                playersById={playersById}
                squadAfter={squadAfter}
                placeholderPosition={
                  team.placeholders?.find((p) => p.id === line.inId)?.position
                }
                onTypedPrice={setTypedPrice}
                onReplacement={setReplacement}
              />
            ))}
          </ul>
        )}

        {skipped.length > 0 && (
          <div>
            <p className="font-semibold text-white">Not applied</p>
            <ul className="mt-1 list-disc space-y-0.5 pl-5">
              {skipped.map((line) => (
                <li key={line.index}>
                  {name(line.outId)} out, {name(line.inId)} in: {ROLL_LINE_REASON[line.status as Exclude<RollLine["status"], "apply">]}
                </li>
              ))}
            </ul>
          </div>
        )}

        {preview.warnings.length > 0 && (
          <ul className="space-y-1 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-amber-100">
            {preview.warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        )}

        <section aria-label={`Your numbers after Round ${round}`} className="grid gap-3 sm:grid-cols-3">
          <div>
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
          <StartingValueField
            label="Trades remaining"
            placeholder="e.g. 30"
            parse={(text) => parseWhole(text)}
            value={trades}
            onChange={(v) => setTyped((t) => ({ ...t, tradesRemaining: v }))}
          />
          <StartingValueField
            label="Boosts remaining"
            placeholder="0 to 5"
            parse={parseBoosts}
            value={boosts}
            onChange={(v) => setTyped((t) => ({ ...t, boostsRemaining: v }))}
          />
        </section>
        <p className="text-xs text-slate-400">
          Worked out from your numbers before Round {round}
          {preview.boost ? ", one boost" : ""} and {preview.applied.length} trade
          {preview.applied.length === 1 ? "" : "s"}, at real prices before Round {round}. Check them against
          AFL SuperCoach before saving.
        </p>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className="rounded-lg bg-violet-500 px-4 py-2 text-sm font-semibold text-white hover:bg-violet-400 disabled:opacity-50"
            disabled={!valid}
            aria-describedby={valid ? undefined : reasonId}
            onClick={confirm}
          >
            Confirm and save
          </button>
          <button
            type="button"
            className="rounded-lg border border-slate-700 px-4 py-2 text-sm font-semibold text-slate-200 hover:border-slate-500"
            onClick={onCancel}
          >
            Cancel
          </button>
          {!valid && (
            <span id={reasonId} className="text-xs font-semibold text-red-400">
              {STARTING_VALUES_REASON}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

function TradeLine({
  line,
  round,
  name,
  choices,
  playersById,
  squadAfter,
  placeholderPosition,
  onTypedPrice,
  onReplacement,
}: {
  line: RollLine;
  round: number;
  name: (id: number | null) => string;
  choices: RollChoices;
  playersById: Map<number, Player>;
  squadAfter: Set<number>;
  /** The placeholder's position, when the player in is a placeholder. */
  placeholderPosition: string | undefined;
  onTypedPrice: (index: number, side: "out" | "in", useTyped: boolean) => void;
  onReplacement: (placeholderId: number, playerId: number | null) => void;
}) {
  const prices = linePrices(line, choices, playersById, round);
  const inId = line.inId as number;
  const placeholderIn = isPlaceholderId(inId);
  const replacementId = choices.replacements?.[inId];
  const replacement = replacementId === undefined ? null : (playersById.get(replacementId) ?? null);

  // "Who did you bring in?": real players in the placeholder's position.
  const candidates = useMemo(
    () =>
      placeholderIn
        ? [...playersById.values()].filter((p) => placeholderPosition === undefined || p.positions.includes(placeholderPosition))
        : [],
    [placeholderIn, playersById, placeholderPosition],
  );
  const exclude = useMemo(
    () => new Set([...squadAfter].filter((id) => id !== replacementId)),
    [squadAfter, replacementId],
  );

  return (
    <li className="rounded-xl border border-slate-800 bg-slate-950/50 p-3">
      <PriceRow
        label="Out"
        who={name(line.outId)}
        real={line.outReal}
        typedPrice={line.outTyped}
        useTyped={!!choices.useTyped?.[line.index]?.out}
        onChoose={(useTyped) => onTypedPrice(line.index, "out", useTyped)}
        groupName={`round-${round}-trade-${line.index}-out`}
      />
      {placeholderIn ? (
        <div className="mt-2 space-y-2">
          <p>
            In: <span className="font-semibold text-white">{name(inId)}</span>
          </p>
          <PlayerSelect
            players={candidates}
            value={replacement}
            onSelect={(player) => onReplacement(inId, player.id)}
            onClear={() => onReplacement(inId, null)}
            excludeIds={exclude}
            priceFor={(player) => realPriceBefore(player, round)}
            label={`Who did you bring in for ${name(inId)}?`}
            placeholder="Who did you bring in?"
            idPrefix={`roll-${round}-${line.index}`}
            nameVariant={PAGE_NAME_VARIANT.myTeam}
          />
          {replacement ? (
            <p>
              {replacement.name} at {prices.in === null ? "no price found" : formatMoney(prices.in)} (his price before
              Round {round}).{" "}
              <button type="button" className="font-semibold underline" onClick={() => onReplacement(inId, null)}>
                Keep the placeholder
              </button>
            </p>
          ) : (
            <PriceRow
              label="Keeping the placeholder at"
              who=""
              real={line.inReal}
              typedPrice={line.inTyped}
              realLabel="$99,100 placeholder price"
              useTyped={!!choices.useTyped?.[line.index]?.in}
              onChoose={(useTyped) => onTypedPrice(line.index, "in", useTyped)}
              groupName={`round-${round}-trade-${line.index}-in`}
            />
          )}
        </div>
      ) : (
        <PriceRow
          label="In"
          who={name(inId)}
          real={line.inReal}
          typedPrice={line.inTyped}
          useTyped={!!choices.useTyped?.[line.index]?.in}
          onChoose={(useTyped) => onTypedPrice(line.index, "in", useTyped)}
          groupName={`round-${round}-trade-${line.index}-in`}
        />
      )}
    </li>
  );
}

/** One side of a trade and its price; with a typed price, a choice of the two. */
function PriceRow({
  label,
  who,
  real,
  typedPrice,
  realLabel,
  useTyped,
  onChoose,
  groupName,
}: {
  label: string;
  who: string;
  real: number | null;
  typedPrice: number | null;
  realLabel?: string;
  useTyped: boolean;
  onChoose: (useTyped: boolean) => void;
  groupName: string;
}) {
  const realText = real === null ? "no price found" : formatMoney(real);

  if (typedPrice === null) {
    return (
      <p>
        {label}
        {who && (
          <>
            : <span className="font-semibold text-white">{who}</span>
          </>
        )}{" "}
        {who ? "at " : ""}
        {realText}
      </p>
    );
  }

  return (
    <fieldset>
      <legend>
        {label}
        {who && (
          <>
            : <span className="font-semibold text-white">{who}</span>
          </>
        )}
      </legend>
      <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
        <label className="flex items-center gap-1.5">
          <input type="radio" name={groupName} checked={!useTyped} onChange={() => onChoose(false)} />
          {realLabel ?? `Real price ${realText}`}
        </label>
        <label className="flex items-center gap-1.5">
          <input type="radio" name={groupName} checked={useTyped} onChange={() => onChoose(true)} />
          Your price {formatMoney(typedPrice)}
        </label>
      </div>
    </fieldset>
  );
}

