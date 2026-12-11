import { Info } from "lucide-react";

import { PLAYERS_ARE_SAMPLE, PLAYERS_STATE, SEASON_YEAR } from "@/data/season";
import { anchorSource } from "@/lib/projector/getScaledRoundContexts";

export const BEFORE_ROUND_1_TEXT = "Before Round 1: projections use last season's averages.";
export const NO_SNAPSHOT_TEXT =
  "No launch snapshot for this season, so projected price changes are anchored on the total of the loaded prices.";
export const SAMPLE_PLAYERS_TEXT = `Sample ${SEASON_YEAR} data (invented, for testing)`;

/**
 * A small note on the tools once this season's prices are in but Round 1
 * isn't completed: projections lean on last season. It also says when the
 * anchor total isn't from a snapshot, and when the players are the sample.
 */
export default function BeforeRound1Note({ className = "" }: { className?: string }) {
  if (PLAYERS_STATE !== "beforeRound1") return null;

  return (
    <p
      role="note"
      className={`flex items-start gap-2 rounded-xl border border-sky-500/30 bg-sky-500/10 px-3 py-2 text-xs leading-5 text-sky-100 sm:text-sm ${className}`}
    >
      <Info aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-sky-300" />
      <span>
        {BEFORE_ROUND_1_TEXT}
        {anchorSource().source === "players" && <> {NO_SNAPSHOT_TEXT}</>}
        {PLAYERS_ARE_SAMPLE && <strong className="ml-1 font-semibold text-amber-200">{SAMPLE_PLAYERS_TEXT}.</strong>}
      </span>
    </p>
  );
}
