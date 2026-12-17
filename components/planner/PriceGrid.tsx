"use client";

import DataTable, { type DataTableColumn } from "@/components/ui/DataTable";
import MatchupSwitch from "@/components/ui/MatchupSwitch";
import PlayerCell from "@/components/ui/PlayerCell";
import { formatSigned } from "@/lib/fixtureDifficulty/colour";
import { currentMatchup } from "@/lib/fixtureDifficulty/current";
import { formatMoney } from "@/lib/format";
import { isPreDebutRookie, priorSeasonLabel, projectionBasis, usesLastSeason } from "@/lib/planner/projectScore";
import { PAGE_NAME_VARIANT } from "@/lib/players/shortName";
import type { PriceProjector } from "@/lib/planner/pricePaths";

import type { Player } from "@/types/player";

/**
 * Price before each round (the price a trade that round uses) and the
 * projected score for every player in the plan. Scores can be overridden;
 * overridden values are highlighted and feed the price engine.
 */
export default function PriceGrid({
  players,
  projector,
  firstRound: firstShown,
  lastRound,
  overrides,
  onOverride,
  onReset,
  matchupOn,
  onMatchupChange,
  includeLastSeason = true,
}: {
  players: Player[];
  projector: PriceProjector;
  /** First round shown in the plan (default the engine's first; skips an empty Round 0). */
  firstRound?: number;
  /** Last round shown in the plan. */
  lastRound: number;
  overrides: Record<number, Record<number, number>>;
  onOverride: (playerId: number, round: number, score: number | null) => void;
  onReset: () => void;
  /** "Matchup adjustment" switch (shown in this view). */
  matchupOn: boolean;
  onMatchupChange: (on: boolean) => void;
  /** Fixture Difficulty's "Include last season" setting (useIncludeLastSeason). */
  includeLastSeason?: boolean;
}) {
  const completedRound = projector.firstRound - 1;
  const startRound = Math.max(projector.firstRound, firstShown ?? projector.firstRound);
  const rounds = Array.from(
    { length: lastRound - startRound + 1 },
    (_, i) => startRound + i,
  );

  const overrideCount = Object.values(overrides).reduce(
    (total, byRound) => total + Object.keys(byRound).length,
    0,
  );

  const columns: DataTableColumn<Player>[] = [
    {
      id: "player",
      header: "Player",
      width: { base: 150, sm: 176 },
      cell: (player) => (
        <PlayerCell name={player.name} team={player.team} positions={player.positions} nameVariant={PAGE_NAME_VARIANT.tradePlanner} />
      ),
    },
    ...rounds.map(
      (round): DataTableColumn<Player> => ({
        id: `round-${round}`,
        header: `R${round}`,
        width: 76,
        align: "right",
        cell: (player) => {
          const cell = projector.getPath(player.id).find((item) => item.round === round);

          if (!cell) {
            return <span className="text-slate-400">-</span>;
          }

          const overridden = overrides[player.id]?.[round] !== undefined;

          return (
            <>
              <div className="text-xs font-semibold text-white">
                {formatMoney(cell.priceBefore)}
              </div>

              {cell.onBye ? (
                <div className="mt-0.5 text-xs text-slate-400">BYE</div>
              ) : (
                <input
                  type="text"
                  inputMode="numeric"
                  aria-label={`${player.name} round ${round} score${
                    !overridden && usesLastSeason(projectionBasis(player, completedRound)) ? ` (${priorSeasonLabel(player)})` : ""
                  }`}
                  value={
                    overridden
                      ? String(overrides[player.id][round])
                      : cell.score === null
                        ? ""
                        : String(Math.round(cell.score))
                  }
                  placeholder="-"
                  onChange={(e) => {
                    const clean = e.target.value.replace(/[^0-9]/g, "");
                    onOverride(player.id, round, clean === "" ? null : Number(clean));
                  }}
                  className={`mt-0.5 w-12 rounded border px-1.5 py-0.5 text-right text-xs tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-violet-500 ${
                    overridden
                      ? "border-violet-500 bg-violet-500/15 text-violet-200"
                      : "border-slate-700 bg-slate-950 text-slate-300"
                  }`}
                />
              )}

              {/* The opponent and the adjustment in this score (not for overrides or debutants). */}
              {!cell.onBye && matchupOn && !overridden && !isPreDebutRookie(player, completedRound) && (() => {
                const matchup = currentMatchup(player, round, includeLastSeason);
                return matchup ? (
                  <div className="mt-0.5 text-xs tabular-nums text-slate-400" title={`Matchup adjustment against ${matchup.opponent}`}>
                    {matchup.homeAway === "A" ? "@" : ""}
                    {matchup.opponent} {formatSigned(matchup.value)}
                  </div>
                ) : null;
              })()}
            </>
          );
        },
      }),
    ),
  ];

  return (
    <section className="rounded-2xl border border-slate-800 bg-slate-900">
      <div className="px-4 py-3 sm:px-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">Projected scores</h2>
          <MatchupSwitch on={matchupOn} onChange={onMatchupChange} className="ml-auto" />
          <button
            type="button"
            disabled={overrideCount === 0}
            onClick={() => {
              if (window.confirm("Clear every score override in this plan?")) {
                onReset();
              }
            }}
            className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-200 disabled:opacity-40"
          >
            Reset overrides{overrideCount > 0 ? ` (${overrideCount})` : ""}
          </button>
        </div>
        <p className="mt-1 text-xs text-slate-400">
          Players in the squad or in trades. Scores default to the season average
          {matchupOn ? ", adjusted for the opponent (the number under each score)" : ""}; type a
          score to override it (highlighted). Before Round 1, projections use last season&apos;s
          average. Overrides feed the price engine, so later prices update. Price shown is before the round&apos;s games. Rookie placeholders have no
          scores and are not listed.
        </p>
      </div>

      <div className="px-2 pb-2 sm:px-3 sm:pb-3">
        <DataTable
          caption="Projected price and score by round for players in the plan"
          rows={players}
          columns={columns}
          rowKey={(player) => player.id}
          empty="No players in this plan yet."
        />
      </div>
    </section>
  );
}
