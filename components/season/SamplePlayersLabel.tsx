import { PLAYERS_ARE_SAMPLE, SEASON_YEAR } from "@/data/season";

export const SAMPLE_PLAYERS_TEXT = `Sample ${SEASON_YEAR} data (invented, for testing)`;

/**
 * The amber "sample data" label, like the other sample labels, shown on
 * the tools only while debug loads the invented sample players. Nothing
 * otherwise.
 */
export default function SamplePlayersLabel({ className = "" }: { className?: string }) {
  if (!PLAYERS_ARE_SAMPLE) return null;

  return (
    <p
      role="note"
      className={`inline-flex items-center rounded-md border border-dashed border-amber-400/60 bg-amber-500/10 px-2 py-0.5 text-[11px] font-semibold text-amber-200 ${className}`}
    >
      {SAMPLE_PLAYERS_TEXT}
    </p>
  );
}
