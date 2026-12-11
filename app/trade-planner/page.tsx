import Header from "@/components/layout/Header";
import PageHeader from "@/components/layout/PageHeader";
import TradePlannerTool from "@/components/planner/TradePlannerTool";
import InfoPopover from "@/components/ui/InfoPopover";
import BeforeRound1Note from "@/components/season/BeforeRound1Note";
import PreseasonPage from "@/components/season/PreseasonNotice";
import { PLAYERS_STATE } from "@/data/season";


export const metadata = { title: "Trade Planner" };

export default function TradePlannerPage() {
  // No players for this season yet (before AFL SuperCoach launches).
  if (PLAYERS_STATE === "none") {
    return (
      <PreseasonPage
        title="Trade Planner"
        description="Plan trades round by round. Cash and trades carry forward, and prices are projected for each round."
      />
    );
  }

  return (
    <main className="min-h-screen bg-slate-950 text-white">
      <Header />

      <section className="mx-auto max-w-5xl px-4 py-12 sm:px-6">
        <PageHeader
          title="Trade Planner"
          description="Plan trades round by round. Cash and trades carry forward, and prices are projected for each round."
          titleAside={
            <InfoPopover label="How the Trade Planner works" touchTarget>
              Each round starts from the squad, cash and trades left after the round before. Prices
              are projected from each player&apos;s scores and the league&apos;s price total, and
              trades use the price going into the round. You can type your own trade prices and
              scores. Problems are flagged on each round without blocking you.
            </InfoPopover>
          }
        />

        <BeforeRound1Note className="mb-4" />

        <TradePlannerTool />
      </section>
    </main>
  );
}
