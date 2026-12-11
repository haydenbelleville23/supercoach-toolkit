import { byeWindowLabel } from "@/lib/cashcows/columnLabels";
import type { CashCowRise } from "@/lib/cashcows";
import { formatChange } from "@/lib/format";

/**
 * A +1R / +3R / +5R value. When a bye shortens the window, a small dot
 * sits beside it, and the tooltip and accessible label say how many of
 * the window's rounds the move covers.
 */
export default function RiseValue({ rise }: { rise: CashCowRise | null }) {
  if (!rise || rise.value === null) {
    return <>-</>;
  }

  if (rise.games >= rise.rounds) {
    return <>{formatChange(rise.value)}</>;
  }

  const label = byeWindowLabel(rise.games, rise.rounds);

  return (
    <span title={label} data-bye-window={`${rise.games}/${rise.rounds}`} className="inline-flex items-center gap-1">
      <span
        aria-hidden="true"
        className="inline-block h-1.5 w-1.5 shrink-0 rounded-full bg-sky-300"
      />
      {formatChange(rise.value)}
      <span className="sr-only">. {label}</span>
    </span>
  );
}
