import type { MetadataRoute } from "next";

import { INTERNAL_PAGE_PATHS } from "@/lib/internalPages";
import { absoluteUrl } from "@/lib/site";

/** Crawl everything public; not the internal research pages or the API. */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: "*", allow: "/", disallow: [...INTERNAL_PAGE_PATHS, "/api/"] }],
    sitemap: absoluteUrl("/sitemap.xml"),
  };
}
