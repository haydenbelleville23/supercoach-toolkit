import { LAST_SEASON_LABEL } from "@/lib/planner/projectScore";

/**
 * The small label on a projected score that comes (wholly or partly) from
 * last season's average, as the matchup adjustment is labelled. Overridden
 * or edited scores never carry it.
 */
export default function LastSeasonTag({ className = "" }: { className?: string }) {
  return (
    <span
      className={`block text-[10px] font-normal leading-tight text-sky-300 sm:text-[11px] ${className}`}
      title="Projected from last season's average (shrunk toward the league average) until he has 3 games this season"
    >
      {LAST_SEASON_LABEL}
    </span>
  );
}
