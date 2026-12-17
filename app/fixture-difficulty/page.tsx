import FixtureDifficultyTool from "@/components/fixtureDifficulty/FixtureDifficultyTool";
import Header from "@/components/layout/Header";
import PageHeader from "@/components/layout/PageHeader";
import { getFixtureDifficultyData } from "@/lib/fixtureDifficulty/pageData";


export default function FixtureDifficultyPage() {
  const data = getFixtureDifficultyData();

  return (
    <main className="min-h-screen bg-slate-950 text-white">
      <Header />

      <section className="mx-auto max-w-7xl px-4 pb-12 pt-6 sm:px-6">
        <PageHeader
          title="Fixture Difficulty"
          description="Which opponents are easier or harder for each position, and who each team plays next."
        />
        {data.caption && <p className="mt-1 text-xs text-slate-400">{data.caption}</p>}

        <div className="mt-6">
          <FixtureDifficultyTool data={data} />
        </div>
      </section>
    </main>
  );
}
