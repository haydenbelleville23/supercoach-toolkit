import type { MetadataRoute } from "next";

import { absoluteUrl } from "@/lib/site";

/** The public pages (absolute URLs from NEXT_PUBLIC_SITE_URL); internal pages are left out. */
export const SITEMAP_PATHS = [
  "/",
  "/projector",
  "/cash-cows",
  "/my-team",
  "/trade-planner",
  "/fixture-difficulty",
  "/live",
  "/live/results",
  "/which-ruck",
  "/privacy",
] as const;

export default function sitemap(): MetadataRoute.Sitemap {
  return SITEMAP_PATHS.map((path) => ({
    url: absoluteUrl(path),
    changeFrequency: path === "/live" ? "daily" : "weekly",
    priority: path === "/" ? 1 : 0.7,
  }));
}
