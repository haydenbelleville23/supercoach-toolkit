import AvailabilityBadge from "@/components/ui/AvailabilityBadge";
import AvailabilitySampleNotice from "@/components/ui/AvailabilitySampleNotice";
import { CURRENT_COMPLETED_ROUND } from "@/data/season";
import { availabilityFor } from "@/lib/availability";
import { formatMoney } from "@/lib/format";
import { seasonStatLabels } from "@/lib/projector/seasonStatLabels";
import type { Player } from "@/types/player";

function Chip({ label, value }: { label: string; value: string }) {
  return (
    <div className="shrink-0 rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1">
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">
        {label}
      </p>
      <p className="text-sm font-bold tabular-nums text-white">{value}</p>
    </div>
  );
}

/**
 * The selected player's numbers in one strip (scrolls sideways on phones
 * if needed), followed by positions, club and any injury or availability
 * note. Replaces the large player card.
 */
export default function PlayerStatChips({ player }: { player: Player }) {
  const availability = availabilityFor(player, CURRENT_COMPLETED_ROUND + 1);
  const showBadge = !!availability && availability.status !== "available";
  const stats = seasonStatLabels(player);

  return (
    <>
    <section
      aria-label={`${player.name}: ${player.positions.join("/")}, ${player.teamName}`}
      className="-mx-4 flex items-stretch gap-1.5 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0"
    >
      {/* First, so it's visible on phones without scrolling the strip. */}
      {showBadge && (
        <div className="flex shrink-0 items-center self-center">
          <AvailabilityBadge info={availability} />
        </div>
      )}

      <Chip label="Price" value={formatMoney(player.price)} />
      {/* No breakeven yet (a player built from the season's list alone): a dash. */}
      <Chip label="BE" value={player.breakeven === null ? "-" : player.breakeven.toString()} />
      {/* No games this season: last season's average ("2026 avg") and dashes, never 0.0. */}
      <Chip label={stats.average.label} value={stats.average.value} />
      <Chip label="3RA" value={stats.average3} />
      <Chip label="5RA" value={stats.average5} />
      <Chip label="Gms" value={player.games.toString()} />
      {player.ownership !== null && (
        <Chip label="Own" value={`${player.ownership.toFixed(1)}%`} />
      )}

      <div className="flex shrink-0 flex-col justify-center px-1 text-xs leading-4 text-slate-400">
        <span className="font-semibold text-slate-200">{player.positions.join(" / ")}</span>
        <span>{player.teamName}</span>
      </div>

    </section>

    <AvailabilitySampleNotice className="mt-1.5" />
    </>
  );
}
