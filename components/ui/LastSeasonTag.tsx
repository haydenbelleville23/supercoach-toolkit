import { LAST_SEASON_LABEL } from "@/lib/planner/projectScore";

/**
 * Marks a projected score that comes (wholly or partly) from last season's
 * average. Screen readers only: the cell's accessible text says "based on
 * last season", and the column's info tooltip explains it for everyone
 * else. Overridden or edited scores never carry it.
 */
export default function LastSeasonTag({ className = "" }: { className?: string }) {
  return <span className={`sr-only ${className}`}> ({LAST_SEASON_LABEL})</span>;
}
