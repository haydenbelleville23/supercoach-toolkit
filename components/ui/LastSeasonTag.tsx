import { LAST_SEASON_LABEL } from "@/lib/planner/projectScore";

/**
 * Marks a projected score that comes (wholly or partly) from last season's
 * average. Screen readers only: the cell's accessible text says "based on
 * last season", and the column's info tooltip explains it for everyone
 * else. Overridden or edited scores never carry it. A player who missed
 * last season gets "based on 2025" (priorSeasonLabel).
 */
export default function LastSeasonTag({
  className = "",
  label = LAST_SEASON_LABEL,
}: {
  className?: string;
  label?: string;
}) {
  return <span className={`sr-only ${className}`}> ({label})</span>;
}
