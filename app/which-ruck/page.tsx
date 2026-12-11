import type { Metadata } from "next";

import Footer from "@/components/layout/Footer";
import Header from "@/components/layout/Header";
import RuckQuiz from "@/components/quiz/RuckQuiz";
import { whichRuckMetadata } from "@/lib/quiz/ruckMetadata";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

type PageProps = {
  searchParams: SearchParams;
};

// ?r= only shapes the link preview (card art, title, description). Link
// previews need absolute URLs: absoluteUrl uses NEXT_PUBLIC_SITE_URL.
export async function generateMetadata({
  searchParams,
}: PageProps): Promise<Metadata> {
  return whichRuckMetadata((await searchParams).r);
}

// Every visit, shared links included, opens the quiz start. RuckQuiz tidies
// a ?r= / ?ru= address back to /which-ruck once it is in the browser.
export default function WhichRuckPage() {
  return (
    <main className="min-h-screen bg-gradient-to-b from-slate-950 via-slate-950 to-slate-900 text-white">
      <Header />

      <section className="mx-auto max-w-xl px-4 py-8 sm:px-6 sm:py-12">
        <RuckQuiz />
      </section>

      <Footer />
    </main>
  );
}
