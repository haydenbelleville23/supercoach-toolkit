import { Suspense } from "react";

import Header from "@/components/layout/Header";
import PageHeader from "@/components/layout/PageHeader";
import ProjectorToolFromUrl from "@/components/projector/ProjectorTool";
import BeforeRound1Note from "@/components/season/BeforeRound1Note";
import PreseasonPage, { SeasonCompleteNotice } from "@/components/season/PreseasonNotice";
import { IS_SEASON_COMPLETE, PLAYERS_STATE } from "@/data/season";


function ProjectorToolFallback() {
  return (
    <section
      aria-busy="true"
      className="mt-3 h-72 animate-pulse rounded-2xl border border-slate-800 bg-slate-900"
    >
      <span className="sr-only">Loading player</span>
    </section>
  );
}

export default function ProjectorPage() {
  // No players for this season yet (before AFL SuperCoach launches).
  if (PLAYERS_STATE === "none") {
    return (
      <PreseasonPage
        title="Price Projector"
        description="See what any player's price does for any score, round by round."
      />
    );
  }

  return (
    <main className="min-h-screen bg-slate-950 text-white">
      <Header />

      <section className="mx-auto max-w-7xl px-4 pb-12 pt-4 sm:px-6">
        <PageHeader
          compact
          title="Price Projector"
          description="Enter projected scores for the remaining rounds or select from one of the projection options."
        />

        <BeforeRound1Note className="mb-3" />
        {/* The season so far stays viewable; there are just no rounds left to project. */}
        {IS_SEASON_COMPLETE && <SeasonCompleteNotice tool="Price Projector" className="mb-4" />}

        {/* Reads ?player=ID, so it renders on the client below this boundary. */}
        <Suspense fallback={<ProjectorToolFallback />}>
          <ProjectorToolFromUrl />
        </Suspense>

        <p className="mt-5 text-xs leading-5 text-slate-400">
          Future prices are estimates based on the
          scores entered above, until confirmed by
          actual weekly price movements.
        </p>
      </section>
    </main>
  );
}
