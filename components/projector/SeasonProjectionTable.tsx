"use client";

import { type ReactNode, useState } from "react";
import InfoPopover from "@/components/ui/InfoPopover";
import { LAST_SEASON_LABEL } from "@/lib/planner/projectScore";
import { formatSigned } from "@/lib/fixtureDifficulty/colour";

import DataTable, { type DataTableColumn } from "@/components/ui/DataTable";
import { CURRENT_COMPLETED_ROUND } from "@/data/season";
import { formatChange, formatMoney, formatMoneyCompact, formatMoneyShort } from "@/lib/format";
import { MAX_COMPARISON_SCORE, parseComparisonScore } from "@/lib/projector/comparison";
import { blurOnEnter } from "@/lib/ui/blurOnEnter";
import type { SeasonProjectionRow } from "@/types/projection";

const QUICK_SCORES = [50, 80, 100, 120];

export const FUTURE_PRICES_INFO =
  "Future prices are estimates from the scores above until confirmed by actual weekly price movements.";

type SeasonProjectionTableProps = {
  rows: SeasonProjectionRow[];
  startingPrice: number;
  onScoreChange: (round: number, score: number | null) => void;
  /** The tag for scores based on a past season (priorSeasonLabel); default "based on last season". */
  lastSeasonLabel?: string;
  /** Replaces the "Season projection" heading (the Projector's view toggle). */
  heading?: ReactNode;
  /**
   * The Comparison view: the same Rd, Score and Price columns (the
   * baseline), then one price column per flat score instead of BE and the
   * changes, under a "Now" row. Future rounds only.
   */
  comparison?: ComparisonColumns;
};

export type ComparisonColumns = {
  /** What's typed in each column's header box. */
  texts: readonly string[];
  onTextChange: (index: number, text: string) => void;
  /** Each column's price after the round, or null (no valid score, or no price). */
  pricesFor: (round: number) => (number | null)[];
};

type TableRow = SeasonProjectionRow & { now?: true };

/**
 * The one green and red for prices going up and down: the Δ Rd and
 * Δ Season columns and all four Comparison price columns use these.
 */
export const UP_TONE = "text-emerald-400";
export const DOWN_TONE = "text-red-400";
/** A Comparison price that didn't move (and the Now row). */
export const NEUTRAL_PRICE_TONE = "text-slate-200";

/**
 * Comparison's price colour (the baseline Price and the three flat
 * columns): the change from the row above in the same column. Green if
 * it rose, red if it fell, neutral if the price shown (to the nearest
 * $100) is the same, or there's nothing to compare.
 */
export function priceTone(price: number | null, previous: number | null): string {
  if (price === null || previous === null) return NEUTRAL_PRICE_TONE;
  const shown = Math.round(price / 100);
  const before = Math.round(previous / 100);
  if (shown === before) return NEUTRAL_PRICE_TONE;
  return shown > before ? UP_TONE : DOWN_TONE;
}

/**
 * Comparison prices: the short style ("$119.9k") below 420px wide, the
 * full one ("$119,900") from there. Both are rendered; CSS shows one.
 */
export function ComparisonPrice({ price }: { price: number }) {
  return (
    <>
      <span data-price-format="short" className="min-[420px]:hidden">{formatMoneyShort(price)}</span>
      <span data-price-format="full" className="hidden min-[420px]:inline">{formatMoneyCompact(price)}</span>
    </>
  );
}

function changeColour(value: number | null): string {
  return value === null || value === 0
    ? "text-slate-400"
    : value > 0
      ? UP_TONE
      : DOWN_TONE;
}

export default function SeasonProjectionTable({
  rows,
  startingPrice,
  onScoreChange,
  lastSeasonLabel = LAST_SEASON_LABEL,
  heading,
  comparison,
}: SeasonProjectionTableProps) {
  const [showEarlierRounds, setShowEarlierRounds] = useState(false);

  // Round whose quick score buttons are showing (its score box is focused).
  const [quickScoreRound, setQuickScoreRound] =
    useState<number | null>(null);

  function closeQuickScoresUnlessMovingTo(
    nextFocus: EventTarget | null,
    round: number,
  ) {
    const next =
      nextFocus instanceof HTMLElement ? nextFocus : null;

    const stayingInRound =
      next?.id === `round-${round}-score` ||
      next?.closest(`[data-quick-scores="${round}"]`) !== null;

    if (!next || !stayingInRound) {
      setQuickScoreRound((current) =>
        current === round ? null : current,
      );
    }
  }

  const firstVisibleRound = CURRENT_COMPLETED_ROUND;

  const nowRow: TableRow = {
    now: true, round: CURRENT_COMPLETED_ROUND, played: false, isActual: true, score: null, magicNumber: 0,
    breakEven: null, price: startingPrice, priceChange: null, threeRoundAverage: null, opponent: null, homeAway: null,
  };

  const visibleRows: TableRow[] = comparison
    ? [nowRow, ...rows.filter((row) => row.round > CURRENT_COMPLETED_ROUND)]
    : showEarlierRounds
      ? rows
      : rows.filter((row) => row.round >= firstVisibleRound);

  const openingPrice =
    rows.find((row) => row.round === 0)?.price ??
    startingPrice;

  const futureRows = rows.filter(
    (row) => row.round > CURRENT_COMPLETED_ROUND,
  );

  // Edge states explained under the table.
  const hasPriceLockedRounds = futureRows.some(
    (row) =>
      row.score !== null && row.breakEven === null,
  );

  const hasBlankRounds = futureRows.some(
    (row) => row.played && row.score === null,
  );

  const isFuture = (row: TableRow) =>
    !row.now && row.round > CURRENT_COMPLETED_ROUND;

  const seasonChange = (row: SeasonProjectionRow) =>
    row.price === null ? null : row.price - openingPrice;

  // Phone widths fit a 375px screen with no sideways scroll; the sm widths
  // are the planned ones.
  // Comparison: six columns fit a 360px screen (324px of 326px).
  const columns: DataTableColumn<TableRow>[] = [
    {
      id: "round",
      header: "Rd",
      width: comparison ? { base: 40, sm: 64 } : { base: 50, sm: 64 },
      align: "center",
      cell: (row) => row.now ? (
        <span className="font-semibold text-slate-300">Now</span>
      ) : (
        <>
          <div
            className={
              isFuture(row)
                ? "font-semibold text-emerald-400"
                : "font-semibold"
            }
          >
            R{row.round}
          </div>

          {row.opponent && row.homeAway ? (
            // Comparison: no room for the opponent below 380px wide, and it
            // wraps ("WCE" over "(H)") where the column is still tight.
            <div className={`mt-0.5 text-[11px] text-slate-400 sm:text-xs ${comparison ? "hidden whitespace-normal min-[380px]:block" : ""}`}>
              <span className="hidden sm:inline">vs </span>
              {row.opponent} ({row.homeAway})
              {/* The column is narrow, so the matchup adjustment sits on its own line. */}
              {row.matchupAdjustment != null && isFuture(row) && (
                <span
                  className="block text-xs tabular-nums text-slate-300"
                  title={`Matchup adjustment against ${row.opponent}`}
                >
                  {formatSigned(row.matchupAdjustment)}
                </span>
              )}
            </div>
          ) : row.noFixtures ? null : (
            // A bye: his club has no game in a round others play.
            <div className="mt-0.5 text-[11px] font-medium text-slate-400 sm:text-xs">
              BYE
            </div>
          )}
        </>
      ),
    },
    {
      id: "score",
      header: "Score",
      info: "Your score for the round, or the projection. Before Round 1 this uses last season's average.",
      width: { base: 52, sm: 64 },
      align: "right",
      cell: (row) => {
        if (!isFuture(row)) {
          return row.score ?? "-";
        }

        if (!row.played) {
          return <span className="text-slate-400">-</span>;
        }

        const showQuickScores = quickScoreRound === row.round;

        return (
          <>
          <input
            type="text"
            inputMode="numeric"
            aria-label={`Round ${row.round} score${
              row.edited ? " (edited)" : row.lastSeason ? ` (${lastSeasonLabel})` : ""
            }`}
            value={row.score ?? ""}
            placeholder="-"
            id={`round-${row.round}-score`}
            aria-describedby={
              showQuickScores
                ? `round-${row.round}-quick-scores`
                : undefined
            }
            onFocus={(event) => {
              event.currentTarget.select();
              setQuickScoreRound(row.round);
            }}
            onBlur={(event) =>
              closeQuickScoresUnlessMovingTo(
                event.relatedTarget,
                row.round,
              )
            }
            onChange={(event) => {
              const cleanedValue =
                event.target.value.replace(/[^0-9]/g, "");

              onScoreChange(
                row.round,
                cleanedValue === "" ? null : Number(cleanedValue),
              );
            }}
            title={row.edited ? "Edited: your score. Pick a projection to refill every round." : undefined}
            // Edited rounds look like Cash Cows' edited scores.
            className={`w-11 rounded-md border px-1 py-1 text-right font-semibold tabular-nums outline-none transition focus:border-violet-500 focus:ring-1 focus:ring-violet-500 sm:w-12 sm:px-1.5 ${
              row.edited
                ? "border-emerald-500 bg-emerald-500/10 text-emerald-300"
                : "border-slate-700 bg-slate-950 text-white"
            }`}
          />
          </>
        );
      },
    },
    {
      id: "price",
      header: "Price",
      width: { base: 72, sm: 88 },
      align: "right",
      cell: (row) => (row.price === null ? "-" : formatMoney(row.price)),
      cellClassName: () => "font-semibold",
    },
  ];
  const changeColumns: DataTableColumn<TableRow>[] = [
    {
      id: "breakeven",
      header: "BE",
      width: { base: 38, sm: 52 },
      align: "right",
      cell: (row) =>
        row.breakEven === null ? "-" : Math.ceil(row.breakEven),
      cellClassName: () => "text-slate-400",
    },
    {
      id: "roundChange",
      header: "Δ Rd",
      width: { base: 60, sm: 76 },
      align: "right",
      cell: (row) => formatChange(row.priceChange),
      cellClassName: (row) => changeColour(row.priceChange),
    },
    {
      id: "seasonChange",
      header: "Δ Season",
      width: { base: 64, sm: 84 },
      align: "right",
      cell: (row) => formatChange(seasonChange(row)),
      cellClassName: (row) => changeColour(seasonChange(row)),
    },
  ];

  // Comparison colours each price by the row above (R1: the Now row).
  const rowAbove = (row: TableRow): TableRow | null => visibleRows[visibleRows.indexOf(row) - 1] ?? null;

  if (comparison) {
    // No room for the Score header's "i" on a phone; "About the comparison"
    // covers it.
    columns[1].info = undefined;
    // Narrower baseline price, in the short style on phones.
    const price = columns[2];
    price.width = { base: 58, sm: 96 };
    price.cell = (row) => (row.price === null ? "-" : <ComparisonPrice price={row.price} />);
    // Coloured like the three flat columns (Season projection's isn't).
    price.cellClassName = (row) =>
      `font-semibold ${row.now ? NEUTRAL_PRICE_TONE : priceTone(row.price, rowAbove(row)?.price ?? null)}`;
  }

  const comparisonColumns: DataTableColumn<TableRow>[] = (comparison?.texts ?? []).map((text, index) => {
    const invalid = parseComparisonScore(text) === null;
    const label = `Comparison ${index + 1}: score each round`;
    const priceOf = (row: TableRow) => (row.now ? startingPrice : comparison!.pricesFor(row.round)[index]);
    return {
      id: `c${index}`,
      label,
      header: (
        <input
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          enterKeyHint="done"
          maxLength={3}
          aria-label={label}
          aria-invalid={invalid}
          title={invalid ? `A whole number from 0 to ${MAX_COMPARISON_SCORE}` : undefined}
          value={text}
          placeholder="-"
          onFocus={(event) => event.currentTarget.select()}
          onChange={(event) => comparison!.onTextChange(index, event.target.value)}
          onKeyDown={blurOnEnter}
          className={`h-8 w-full rounded-md border bg-slate-950 px-1 text-right text-sm font-semibold tabular-nums text-white outline-none focus:ring-1 sm:h-9 sm:px-1.5 ${
            invalid
              ? "border-red-500 focus:border-red-500 focus:ring-red-500"
              : "border-slate-700 focus:border-violet-500 focus:ring-violet-500"
          }`}
        />
      ),
      width: { base: 58, sm: 112 },
      align: "right" as const,
      cell: (row: TableRow) => {
        if (invalid) return <span className="text-slate-400">-</span>;
        const value = priceOf(row);
        return value === null ? "-" : <ComparisonPrice price={value} />;
      },
      cellClassName: (row: TableRow) =>
        `font-semibold ${row.now || invalid ? NEUTRAL_PRICE_TONE : priceTone(priceOf(row), priceOf(rowAbove(row)!))}`,
    };
  });

  return (
    <section>
      <div className="mb-2 flex items-center justify-between gap-3">
        {heading ?? (
          <h2 className="flex items-center gap-1 text-sm font-semibold text-slate-200">
            Season projection
            <InfoPopover label="About future prices" widthRem={16}>
              {FUTURE_PRICES_INFO}
            </InfoPopover>
          </h2>
        )}

        {!comparison && firstVisibleRound > 0 && (
          <button
            type="button"
            aria-pressed={showEarlierRounds}
            onClick={() =>
              setShowEarlierRounds((current) => !current)
            }
            className="rounded-md px-1.5 py-1 text-xs font-semibold text-violet-400 transition hover:text-violet-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
          >
            {showEarlierRounds
              ? "Hide earlier rounds"
              : `Show R0–R${firstVisibleRound - 1}`}
          </button>
        )}
      </div>

      <DataTable
        caption={comparison ? "Comparison: your projection, then the same score every round" : "Season projection by round"}
        rows={visibleRows}
        columns={comparison ? [...columns, ...comparisonColumns] : [...columns, ...changeColumns]}
        rowKey={(row) => (row.now ? "now" : row.round)}
        compact
        mutedRow={(row) => !isFuture(row) && !row.now}
        renderExpanded={(row) =>
          isFuture(row) && quickScoreRound === row.round ? (
            <div
              id={`round-${row.round}-quick-scores`}
              role="group"
              aria-label={`Quick scores for round ${row.round}`}
              data-quick-scores={row.round}
              onBlur={(event) =>
                closeQuickScoresUnlessMovingTo(
                  event.relatedTarget,
                  row.round,
                )
              }
              className="flex w-max items-center gap-2"
            >
              <span className="text-xs text-slate-400">
                Quick:
              </span>

              {QUICK_SCORES.map((score) => (
                <button
                  key={score}
                  type="button"
                  aria-label={`Set round ${row.round} score to ${score}`}
                  aria-pressed={row.score === score}
                  // Keep focus in the score box when tapped.
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => onScoreChange(row.round, score)}
                  className={`min-w-11 rounded-md border px-2.5 py-1.5 text-xs font-semibold tabular-nums transition focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 ${
                    row.score === score
                      ? "border-violet-500 bg-violet-500/20 text-violet-200"
                      : "border-slate-700 bg-slate-950 text-slate-200 hover:border-slate-500"
                  }`}
                >
                  {score}
                </button>
              ))}
            </div>
          ) : null
        }
      />

      {(hasPriceLockedRounds || hasBlankRounds) && (
        <ul className="mt-3 space-y-1 text-xs leading-5 text-slate-400">
          {hasPriceLockedRounds && (
            <li>
              Prices only start changing after a
              player&apos;s third game
              {comparison ? "." : <>, so BE shows &ldquo;-&rdquo; until then.</>}
            </li>
          )}

          {hasBlankRounds && (
            <li>
              Rounds left blank count as missed
              games: the price stays the same.
            </li>
          )}
        </ul>
      )}
    </section>
  );
}
