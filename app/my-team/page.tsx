import Header from "@/components/layout/Header";
import PageHeader from "@/components/layout/PageHeader";
import MyTeamTabs from "@/components/planner/MyTeamTabs";
import BeforeRound1Note from "@/components/season/BeforeRound1Note";
import PreviousSeasonTeamCard from "@/components/planner/PreviousSeasonTeamCard";
import PreseasonPage from "@/components/season/PreseasonNotice";
import { PLAYERS_STATE } from "@/data/season";


export const metadata = { title: "My Team" };

export default function MyTeamPage() {
  // No players for this season yet (before AFL SuperCoach launches).
  if (PLAYERS_STATE === "none") {
    return (
      <PreseasonPage
        title="My Team"
        description="Build your 31-player squad, set your cash, trades and boosts, and keep a watchlist."
      >
        <PreviousSeasonTeamCard />
      </PreseasonPage>
    );
  }

  return (
    <main className="min-h-screen bg-slate-950 text-white">
      <Header />

      <section className="mx-auto max-w-4xl px-6 py-12">
        <PageHeader
          title="My Team"
          description="Build your 31-player squad, set your cash, trades and boosts, and keep a watchlist. Saved in this browser only; export it to keep a copy."
        />

        <BeforeRound1Note className="mb-4" />
        <PreviousSeasonTeamCard />

        <MyTeamTabs />
      </section>
    </main>
  );
}
