"use client";

import { type ReactNode, useMemo } from "react";

import DataTable, { type DataTableColumn } from "@/components/ui/DataTable";
import { formatMoney } from "@/lib/format";
import type { ScaledRoundContext } from "@/lib/priceEngine/estimateScaledRoundContexts";
import { buildPlayerRows } from "@/lib/projector/buildPlayerRows";
import {
  comparisonRows,
  isComparisonRound,
  MAX_COMPARISON_SCORE,
  parseComparisonScore,
} from "@/lib/projector/comparison";
import { blurOnEnter } from "@/lib/ui/blurOnEnter";
import type { Player } from "@/types/player";
import type { SeasonProjectionRow } from "@/types/projection";

type Row =
  | { kind: "now" }
  | { kind: "round"; round: SeasonProjectionRow; prices: (number | null)[] };

/** Green above his current price, red below, neutral when equal. */
export function priceTone(price: number | null, current: number): string {
  if (price === null || price === current) return "text-slate-200";
  return price > current ? "text-emerald-400" : "text-red-400";
}

/**
 * Comparison: his price after each remaining round if he scores the
 * number at the top of a column every round. A "Now" row shows his current
 * price across all three columns to measure the movement against.
 */
export default function ComparisonTable({
  player,
  contexts,
  texts,
  onTextChange,
  heading,
}: {
  player: Player;
  contexts?: Map<number, ScaledRoundContext>;
  /** What's typed in each column's box. */
  texts: readonly string[];
  onTextChange: (index: number, text: string) => void;
  heading: ReactNode;
}) {
  const scores = texts.map(parseComparisonScore);
  const scoreKey = scores.join(",");

  // One price path per column; a column without a valid score has none.
  const paths = useMemo(
    () => scores.map((score) => (score === null ? null : comparisonRows(player, score, contexts))),
    // scoreKey stands in for scores (a new array every render).
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [player, contexts, scoreKey],
  );

  // The rounds shown, whatever is typed: the remaining rounds with fixtures.
  const rounds = useMemo(
    () => buildPlayerRows(player, "projected", {}, { matchup: false }).filter((row) => isComparisonRound(row.round)),
    [player],
  );

  const rows: Row[] = [
    { kind: "now" },
    ...rounds.map((round) => ({
      kind: "round" as const,
      round,
      prices: paths.map((path) => path?.find((r) => r.round === round.round)?.price ?? null),
    })),
  ];

  const current = player.price;

  const roundColumn: DataTableColumn<Row> = {
    id: "round",
    label: "Round",
    header: (
      <span className="block leading-tight">
        Rd
        <span className="mt-0.5 block text-[11px] font-normal normal-case leading-tight text-slate-400">
          Score each round
        </span>
      </span>
    ),
    width: { base: 62, sm: 88 },
    align: "center",
    cell: (row) => {
      if (row.kind === "now") return <span className="font-semibold text-slate-300">Now</span>;
      const r = row.round;
      return (
        <>
          <div className="font-semibold text-emerald-400">R{r.round}</div>
          {r.opponent && r.homeAway ? (
            <div className="mt-0.5 text-[11px] text-slate-400 sm:text-xs">
              <span className="hidden sm:inline">vs </span>
              {r.opponent} ({r.homeAway})
            </div>
          ) : r.noFixtures ? null : (
            <div className="mt-0.5 text-[11px] font-medium text-slate-400 sm:text-xs">BYE</div>
          )}
        </>
      );
    },
  };

  const priceColumns: DataTableColumn<Row>[] = texts.map((text, index) => {
    const invalid = scores[index] === null;
    const label = `Comparison ${index + 1}: score each round`;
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
          onChange={(event) => onTextChange(index, event.target.value)}
          onKeyDown={blurOnEnter}
          className={`h-9 w-full rounded-md border bg-slate-950 px-1.5 text-right text-sm font-semibold tabular-nums text-white outline-none focus:ring-1 ${
            invalid
              ? "border-red-500 focus:border-red-500 focus:ring-red-500"
              : "border-slate-700 focus:border-violet-500 focus:ring-violet-500"
          }`}
        />
      ),
      width: { base: 88, sm: 120 },
      align: "right",
      cell: (row) => {
        if (invalid) return <span className="text-slate-400">-</span>;
        const price = row.kind === "now" ? current : row.prices[index];
        return price === null ? "-" : formatMoney(price);
      },
      cellClassName: (row) =>
        `font-semibold ${row.kind === "now" ? "text-slate-300" : priceTone(row.prices[index], current)}`,
    };
  });

  return (
    <section>
      <div className="mb-2 flex items-center justify-between gap-3">{heading}</div>
      <DataTable
        caption="Comparison: price after each round for the same score every round"
        rows={rows}
        columns={[roundColumn, ...priceColumns]}
        rowKey={(row) => (row.kind === "now" ? "now" : row.round.round)}
        compact
        singleLineHeaders={false}
      />
    </section>
  );
}
