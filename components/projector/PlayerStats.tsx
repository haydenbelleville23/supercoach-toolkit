import { formatMoney } from "@/lib/format";
import { seasonStatLabels } from "@/lib/projector/seasonStatLabels";
import type { Player } from "@/types/player";

type PlayerStatsProps = {
  player: Pick<
    Player,
    "price" | "breakeven" | "games" | "average" | "average3" | "average5" | "previousGames" | "previousAverage" | "ownership"
  >;
};

/**
 * The engine page's stat cards. No games this season: last season's
 * average ("2026 avg") and dashes, never 0.0; no breakeven yet: a dash.
 */
export default function PlayerStats({ player }: PlayerStatsProps) {
  const stats = seasonStatLabels(player);
  const averageLabel = player.games > 0 ? "Average" : stats.average.label;

  return (
    <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
      <Stat label="Price" value={formatMoney(player.price)} />
      <Stat label="Breakeven" value={player.breakeven === null ? "-" : player.breakeven.toString()} />
      <Stat label={averageLabel} value={stats.average.value} />
      <Stat label="Games" value={player.games.toString()} />
      <Stat label="3 Round Avg" value={stats.average3} />
      <Stat label="5 Round Avg" value={stats.average5} />
      {player.ownership !== null && (
        <Stat label="Ownership" value={`${player.ownership.toFixed(1)}%`} />
      )}
    </div>
  );
}

function Stat({
  label,
  value,
}: {
  label: string;
  value: string;
}) {
  return (
    <div className="rounded-xl border border-slate-800 bg-slate-950/60 px-4 py-3">
      <p className="text-xs font-medium uppercase tracking-wide text-slate-400">
        {label}
      </p>

      <p className="mt-1 text-lg font-bold tabular-nums text-white">
        {value}
      </p>
    </div>
  );
}
