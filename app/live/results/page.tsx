import type { Metadata } from "next";
import { notFound } from "next/navigation";

import Header from "@/components/layout/Header";
import PageHeader from "@/components/layout/PageHeader";
import GameCard from "@/components/live/GameCard";
import LiveViewToggle from "@/components/live/LiveViewToggle";
import RoundSelector from "@/components/live/RoundSelector";
import { pageMetadata } from "@/lib/pageMetadata";
import { byeTeams, roundLabel } from "@/lib/games/format";
import { readRoundGames, SEASON_YEAR, seasonsWithGames, visibleRoundsFor } from "@/lib/games/read";
import { resultsHref, resultsYears } from "@/lib/games/resultsParams";
import { TEAMS } from "@/lib/teams";

/** ?year= (shared links); ?season= from older links still works. */
type SearchParams = Promise<{ year?: string; season?: string; round?: string }>;

/**
 * The year and round asked for, or null when out of range. Defaults: the
 * latest year with completed games (last season's during a new
 * preseason), and its latest round. A year on the Year list without games
 * yet has no round.
 */
function resolve(params: { year?: string; season?: string; round?: string }) {
  const years = resultsYears(SEASON_YEAR, seasonsWithGames());
  const asked = params.year ?? params.season;
  const season = asked === undefined ? (seasonsWithGames()[0] ?? SEASON_YEAR) : Number(asked);
  if (!Number.isInteger(season) || !years.includes(season)) return null;

  const rounds = visibleRoundsFor(season);
  if (rounds.length === 0) return params.round === undefined ? { season, years, rounds, round: null } : null;

  const round = params.round === undefined ? rounds[rounds.length - 1] : Number(params.round);
  if (!rounds.includes(round)) return null;

  return { season, years, rounds, round };
}

export async function generateMetadata({ searchParams }: { searchParams: SearchParams }): Promise<Metadata> {
  const picked = resolve(await searchParams);
  const where = picked?.round != null ? `${roundLabel(picked.round)} ${picked.season}` : `${picked?.season ?? SEASON_YEAR}`;

  // Its own canonical address and share text (not /live's, from the Live layout).
  return pageMetadata({
    title: `${where} results`,
    description: `AFL SuperCoach results for ${where}: final scores and every player's SuperCoach score and stats.`,
    path: picked ? resultsHref(picked.season, picked.round ?? undefined) : "/live/results",
  });
}

export default async function ResultsPage({ searchParams }: { searchParams: SearchParams }) {
  const picked = resolve(await searchParams);
  if (!picked) notFound();

  const file = picked.round === null ? null : readRoundGames(picked.season, picked.round);
  if (picked.round !== null && !file) notFound();

  const byes = file ? byeTeams(file.games) : [];

  return (
    <main className="min-h-screen bg-slate-950 text-white">
      <Header />

      <section className="mx-auto max-w-7xl px-6 pt-12">
        <PageHeader
          title="Live Scores"
          description="Live SuperCoach scores with projected end-of-round prices and breakevens."
        />
        <LiveViewToggle active="results" />
      </section>

      <section className="mx-auto max-w-7xl px-6 py-6">
        <RoundSelector season={picked.season} seasons={picked.years} rounds={picked.rounds} round={picked.round} />

        {picked.round === null || !file ? (
          <p role="status" className="mt-5 text-slate-300">
            No games yet
          </p>
        ) : (
          <>
            <h2 className="mt-5 text-lg font-semibold">
              {roundLabel(picked.round)} {picked.season}
              <span className="ml-2 text-sm font-normal text-slate-400">
                {file.games.length} game{file.games.length === 1 ? "" : "s"}
              </span>
            </h2>

            {byes.length > 0 && (
              <p className="mt-1 text-sm text-slate-400">
                Bye: {byes.map((code) => TEAMS[code]?.name ?? code).join(", ")}
              </p>
            )}

            <ul className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {file.games.map((game) => (
                <li key={game.id}>
                  <GameCard game={game} />
                </li>
              ))}
            </ul>
          </>
        )}

        <p className="mt-6 text-xs text-slate-400">
          Times are Melbourne time (AEDT or AEST).
        </p>
      </section>
    </main>
  );
}
