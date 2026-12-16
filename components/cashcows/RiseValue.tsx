import { byeWindowLabel } from "@/lib/cashcows/columnLabels";
import type { CashCowRise } from "@/lib/cashcows";
import { formatChangeCompact } from "@/lib/format";

/**
 * A +1R / +3R / +5R value. When a bye shortens the window, a small dot
 * sits beside it, and the tooltip and accessible label say how many of
 * the window's rounds the move covers. No value (or no change) is a plain
 * dash, never with a dot. Seven-digit values show as "+$1.2M".
 */
export default function RiseValue({ rise }: { rise: CashCowRise | null }) {
  const text = rise ? formatChangeCompact(rise.value) : "-";

  if (!rise || text === "-" || rise.games >= rise.rounds) {
    return <>{text}</>;
  }

  const label = byeWindowLabel(rise.games, rise.rounds);

  return (
    <span title={label} data-bye-window={`${rise.games}/${rise.rounds}`} className="inline-flex items-center gap-1">
      <span
        aria-hidden="true"
        className="inline-block h-1.5 w-1.5 shrink-0 rounded-full bg-sky-300"
      />
      {text}
      <span className="sr-only">. {label}</span>
    </span>
  );
}
