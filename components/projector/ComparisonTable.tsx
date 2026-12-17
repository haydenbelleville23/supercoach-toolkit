"use client";

import { type ReactNode, useMemo } from "react";

import SeasonProjectionTable from "@/components/projector/SeasonProjectionTable";
import type { ScaledRoundContext } from "@/lib/priceEngine/estimateScaledRoundContexts";
import { comparisonRows, parseComparisonScore } from "@/lib/projector/comparison";
import type { Player } from "@/types/player";
import type { SeasonProjectionRow } from "@/types/projection";

export { priceTone } from "@/components/projector/SeasonProjectionTable";

/**
 * Comparison: the Season projection's Rd, Score and Price for the chosen
 * mode (the baseline, edited the same way), then his price after each
 * remaining round if he scores the number at the top of a column every
 * round. Those three ignore the mode and the matchup adjustment.
 */
export default function ComparisonTable({
  player,
  contexts,
  rows,
  onScoreChange,
  lastSeasonLabel,
  texts,
  onTextChange,
  heading,
}: {
  player: Player;
  contexts?: Map<number, ScaledRoundContext>;
  /** The Season projection's rows (the baseline). */
  rows: SeasonProjectionRow[];
  onScoreChange: (round: number, score: number | null) => void;
  lastSeasonLabel?: string;
  /** What's typed in each comparison column's box. */
  texts: readonly string[];
  onTextChange: (index: number, text: string) => void;
  heading: ReactNode;
}) {
  const scoreKey = texts.map(parseComparisonScore).join(",");

  // One price path per column (round -> price); none without a valid score.
  const paths = useMemo(
    () =>
      scoreKey.split(",").map((text) => {
        const score = text === "" ? null : Number(text);
        if (score === null) return null;
        return new Map(comparisonRows(player, score, contexts).map((row) => [row.round, row.price]));
      }),
    [player, contexts, scoreKey],
  );

  return (
    <SeasonProjectionTable
      rows={rows}
      startingPrice={player.price}
      onScoreChange={onScoreChange}
      lastSeasonLabel={lastSeasonLabel}
      heading={heading}
      comparison={{
        texts,
        onTextChange,
        pricesFor: (round) => paths.map((path) => path?.get(round) ?? null),
      }}
    />
  );
}
