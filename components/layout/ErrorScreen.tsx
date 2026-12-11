import Link from "next/link";

import Header from "@/components/layout/Header";

/** Where to go from an error or a missing page. */
export const RECOVERY_LINKS = [
  { href: "/", label: "Home" },
  { href: "/projector", label: "Price Projector" },
  { href: "/cash-cows", label: "Cash Cows" },
  { href: "/my-team", label: "My Team" },
  { href: "/trade-planner", label: "Trade Planner" },
  { href: "/fixture-difficulty", label: "Fixture Difficulty" },
] as const;

/**
 * The site's error and not-found screen: the header, a plain message, an
 * optional action (Try again) and links to Home and the main tools. Never
 * shows technical details.
 */
export default function ErrorScreen({
  title,
  message,
  action,
}: {
  title: string;
  message: string;
  action?: React.ReactNode;
}) {
  return (
    <main className="min-h-screen bg-slate-950 text-white">
      <Header />
      <section className="mx-auto max-w-2xl px-6 py-16">
        <h1 className="text-3xl font-bold tracking-tight">{title}</h1>
        <p className="mt-3 leading-7 text-slate-300">{message}</p>
        {action && <div className="mt-6">{action}</div>}
        <nav aria-label="Go to" className="mt-8">
          <ul className="flex flex-wrap gap-2">
            {RECOVERY_LINKS.map((link) => (
              <li key={link.href}>
                <Link
                  href={link.href}
                  className="inline-flex min-h-11 items-center rounded-lg border border-slate-700 px-4 text-sm font-semibold text-slate-100 transition hover:border-slate-500 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
                >
                  {link.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </section>
    </main>
  );
}
