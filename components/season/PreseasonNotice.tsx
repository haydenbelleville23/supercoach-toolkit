import { CalendarRange, Trophy } from "lucide-react";
import Link from "next/link";

import Header from "@/components/layout/Header";
import PageHeader from "@/components/layout/PageHeader";
import { SEASON_YEAR } from "@/data/season";

/**
 * Shown in place of a tool that needs this season's players and prices
 * (Projector, Cash Cows, Trade Planner, My Team, Live Scores) while the
 * season is in preseason, instead of last season's prices or an error.
 */
export function PreseasonNotice({ tool, season = SEASON_YEAR }: { tool: string; season?: number }) {
  return (
    <section
      role="status"
      aria-label={`${tool} opens when AFL SuperCoach launches`}
      className="mt-6 max-w-2xl rounded-2xl border border-sky-500/40 bg-sky-500/10 p-5 sm:p-6"
    >
      <h2 className="text-lg font-semibold text-white">{tool} opens when AFL SuperCoach launches</h2>
      <p className="mt-2 text-sm leading-6 text-slate-200">
        {season} players and prices aren&apos;t out yet, so there&apos;s nothing to show here until AFL SuperCoach
        launches. The {season} fixtures are in: see which opponents are easier for each position.
      </p>
      <Link
        href="/fixture-difficulty"
        className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-lg bg-brand-green px-4 text-sm font-semibold text-brand-navy transition hover:brightness-110 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-green focus-visible:ring-offset-2 focus-visible:ring-offset-slate-950"
      >
        <CalendarRange aria-hidden="true" className="h-4 w-4" />
        See Fixture Difficulty
      </Link>
    </section>
  );
}

/**
 * The season-complete variant: every round is played, so a tool that looks
 * ahead (Cash Cows, the Trade Planner, the Projector's future rounds, Live
 * Scores) has nothing left to show. Links to the results archive and
 * Fixture Difficulty.
 */
export function SeasonCompleteNotice({
  tool,
  season = SEASON_YEAR,
  className = "mt-6",
}: {
  tool: string;
  season?: number;
  className?: string;
}) {
  const link =
    "inline-flex min-h-11 items-center gap-2 rounded-lg px-4 text-sm font-semibold transition focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-green focus-visible:ring-offset-2 focus-visible:ring-offset-slate-950";
  return (
    <section
      role="status"
      aria-label={`${tool}: the ${season} season is complete`}
      className={`max-w-2xl rounded-2xl border border-slate-700 bg-slate-900 p-5 sm:p-6 ${className}`}
    >
      <h2 className="text-lg font-semibold text-white">The {season} season is complete</h2>
      <p className="mt-2 text-sm leading-6 text-slate-200">
        Every round has been played, so there&apos;s nothing left to project here until next season&apos;s
        players and prices are out. See how {season} finished, or check next season&apos;s fixtures.
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        <Link href="/live/results" className={`${link} bg-brand-green text-brand-navy hover:brightness-110`}>
          <Trophy aria-hidden="true" className="h-4 w-4" />
          See the results
        </Link>
        <Link href="/fixture-difficulty" className={`${link} border border-slate-600 text-white hover:border-slate-400`}>
          <CalendarRange aria-hidden="true" className="h-4 w-4" />
          See Fixture Difficulty
        </Link>
      </div>
    </section>
  );
}

/** A whole tool page once the season is complete: the site header, the page title and the notice. */
export function SeasonCompletePage({ title, description }: { title: string; description: string }) {
  return (
    <main className="min-h-screen bg-slate-950 text-white">
      <Header />
      <section className="mx-auto max-w-7xl px-4 py-12 sm:px-6">
        <PageHeader title={title} description={description} />
        <SeasonCompleteNotice tool={title} />
      </section>
    </main>
  );
}

/** A whole tool page in preseason: the site header, the page title and the notice. */
export default function PreseasonPage({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  /** Shown above the notice (e.g. last season's team on My Team). */
  children?: React.ReactNode;
}) {
  return (
    <main className="min-h-screen bg-slate-950 text-white">
      <Header />
      <section className="mx-auto max-w-7xl px-4 py-12 sm:px-6">
        <PageHeader title={title} description={description} showFreshness={false} />
        {children}
        <PreseasonNotice tool={title} />
      </section>
    </main>
  );
}
