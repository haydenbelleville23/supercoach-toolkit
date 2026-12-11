"use client";

import { Download } from "lucide-react";
import { useEffect, useState } from "react";

import { SEASON_YEAR } from "@/data/season";
import { exportMyTeam, readTeamForSeason } from "@/lib/planner/useMyTeam";
import type { MyTeam } from "@/lib/planner/types";

/**
 * After the season switch, last season's team is still saved in this
 * browser (2026 under footynomics.my-team.v1, later seasons under
 * footynomics.my-team.v1.{season}) but My Team shows the new season. This
 * card offers it as a download (the usual export file, with that season's
 * watchlist). Nothing when there is no team for last season.
 */
export default function PreviousSeasonTeamCard({ season = SEASON_YEAR }: { season?: number }) {
  const previous = season - 1;
  // Read after mounting: storage isn't available while the page is rendered on the server.
  const [team, setTeam] = useState<MyTeam | null>(null);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one read of browser storage after mounting
    setTeam(readTeamForSeason(previous));
  }, [previous]);

  if (!team) return null;

  return (
    <section
      aria-label={`Your ${previous} team`}
      className="mb-6 flex flex-col gap-3 rounded-2xl border border-slate-700 bg-slate-900 p-4 sm:flex-row sm:items-center sm:justify-between"
    >
      <div>
        <h2 className="font-semibold text-white">Your {previous} team is saved on this device</h2>
        <p className="mt-1 text-sm text-slate-300">
          My Team now shows {season}. Download your {previous} team ({team.players.length} players and{" "}
          {team.plans.length === 1 ? "1 plan" : `${team.plans.length} plans`}) to keep a copy.
        </p>
      </div>
      <button
        type="button"
        onClick={() => exportMyTeam(team)}
        className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-lg border border-slate-600 px-4 text-sm font-semibold text-white transition hover:border-slate-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
      >
        <Download aria-hidden="true" className="h-4 w-4" />
        Download {previous} team
      </button>
    </section>
  );
}
