import { existsSync, readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { pageMetadata, TOOL_PAGES } from "@/lib/pageMetadata";

const LAYOUTS = {
  projector: "app/projector/layout.tsx",
  cashCows: "app/cash-cows/layout.tsx",
  live: "app/live/layout.tsx",
  myTeam: "app/my-team/layout.tsx",
  tradePlanner: "app/trade-planner/layout.tsx",
  fixtureDifficulty: "app/fixture-difficulty/layout.tsx",
} as const;

describe("page titles and descriptions", () => {
  it("each of the six tools has a layout with its own metadata", () => {
    for (const [key, file] of Object.entries(LAYOUTS)) {
      expect(readFileSync(file, "utf8")).toContain(`pageMetadata(TOOL_PAGES.${key})`);
    }
    const titles = Object.values(TOOL_PAGES).map((p) => p.title);
    const descriptions = Object.values(TOOL_PAGES).map((p) => p.description);
    expect(new Set(titles).size).toBe(titles.length);
    expect(new Set(descriptions).size).toBe(descriptions.length);
    for (const d of descriptions) expect(d).toMatch(/AFL SuperCoach/);
  });

  it("carry the canonical address and share text, keeping the share image", () => {
    const meta = pageMetadata(TOOL_PAGES.cashCows);
    expect(meta.title).toBe("Cash Cows");
    expect(meta.alternates?.canonical).toBe("/cash-cows");
    expect(meta.openGraph).toMatchObject({ title: "Cash Cows | Footynomics", description: TOOL_PAGES.cashCows.description });
    expect(meta.openGraph?.url).toMatch(/\/cash-cows$/);
    expect((meta.openGraph?.images as { url: string }[])[0].url).toMatch(/^https:\/\/.+\/share\/footynomics-1200x630\.jpg$/);
    expect(meta.twitter).toMatchObject({ card: "summary_large_image", title: "Cash Cows | Footynomics" });
  });

  // Checks the built pages themselves when a production build is present.
  const built = (route: string) => `.next/server/app/${route}.html`;
  const ROUTES = ["index", "projector", "cash-cows", "live", "my-team", "trade-planner", "fixture-difficulty", "privacy"];
  it.skipIf(!ROUTES.every((r) => existsSync(built(r))))("every built route has a unique title and description", () => {
    const heads = ROUTES.map((route) => {
      const html = readFileSync(built(route), "utf8");
      return {
        route,
        title: /<title>([^<]*)<\/title>/.exec(html)?.[1] ?? "",
        description: /<meta name="description" content="([^"]*)"/.exec(html)?.[1] ?? "",
      };
    });
    for (const head of heads) {
      expect(head.title, head.route).not.toBe("");
      expect(head.description, head.route).not.toBe("");
    }
    expect(new Set(heads.map((h) => h.title)).size).toBe(heads.length);
    expect(new Set(heads.map((h) => h.description)).size).toBe(heads.length);
  });
});
