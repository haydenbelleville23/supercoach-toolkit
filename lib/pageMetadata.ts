import type { Metadata } from "next";

import { absoluteUrl, BRAND, SITE_NAME } from "@/lib/site";

/**
 * A page's title and description, with the canonical address and the Open
 * Graph and Twitter text to match. The share image is repeated because a
 * page's openGraph replaces the root layout's entirely.
 */
export function pageMetadata({
  title,
  description,
  path,
}: {
  title: string;
  description: string;
  path: string;
}): Metadata {
  const fullTitle = `${title} | ${SITE_NAME}`;
  const image = absoluteUrl(BRAND.socialShare);
  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: {
      type: "website",
      siteName: SITE_NAME,
      title: fullTitle,
      description,
      url: absoluteUrl(path),
      images: [{ url: image, ...BRAND.socialShareSize, alt: fullTitle }],
    },
    twitter: { card: "summary_large_image", title: fullTitle, description, images: [image] },
  };
}

/** The six main tools' titles and descriptions (one place, for their layouts and the tests). */
export const TOOL_PAGES = {
  projector: {
    path: "/projector",
    title: "Price Projector",
    description:
      "See what any AFL SuperCoach player's price does for any score, round by round, with projected scores and breakevens.",
  },
  cashCows: {
    path: "/cash-cows",
    title: "Cash Cows",
    description:
      "Compare projected cash generation, breakevens and price rises across every AFL SuperCoach player to find the best cash cows.",
  },
  live: {
    path: "/live",
    title: "Live Scores",
    description:
      "Live AFL SuperCoach scores during each game, with every player's score, time on ground and projected price change.",
  },
  myTeam: {
    path: "/my-team",
    title: "My Team",
    description:
      "Build your 31-player AFL SuperCoach squad, set your cash, trades and boosts, and keep a watchlist, saved on your device.",
  },
  tradePlanner: {
    path: "/trade-planner",
    title: "Trade Planner",
    description:
      "Plan AFL SuperCoach trades round by round: cash and trades carry forward, and prices are projected for each round.",
  },
  fixtureDifficulty: {
    path: "/fixture-difficulty",
    title: "Fixture Difficulty",
    description:
      "AFL SuperCoach fixture difficulty: how each team's opponents score by position, round by round, and points for and against.",
  },
} as const;
