import { existsSync, readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import robots from "@/app/robots";
import sitemap, { SITEMAP_PATHS } from "@/app/sitemap";
import { INTERNAL_PAGE_PATHS } from "@/lib/internalPages";
import { SITE_URL } from "@/lib/site";

describe("robots.txt and sitemap.xml", () => {
  it("robots: everything public is crawlable; internal pages and the API aren't; points at the sitemap", () => {
    const result = robots();
    const rule = Array.isArray(result.rules) ? result.rules[0] : result.rules;
    expect(rule).toMatchObject({ userAgent: "*", allow: "/" });
    expect(rule.disallow).toEqual(expect.arrayContaining(["/magic-number", "/engine", "/debug", "/api/"]));
    expect(result.sitemap).toBe(new URL("/sitemap.xml", SITE_URL).toString());
  });

  it("sitemap: the public pages only, as absolute URLs on the site", () => {
    const urls = sitemap().map((entry) => entry.url);
    expect(urls).toHaveLength(SITEMAP_PATHS.length);
    expect(new Set(urls).size).toBe(urls.length);
    for (const url of urls) expect(url.startsWith(SITE_URL.origin)).toBe(true);
    for (const internal of INTERNAL_PAGE_PATHS) expect(urls.some((u) => new URL(u).pathname === internal)).toBe(false);
    for (const path of SITEMAP_PATHS) expect(existsSync(`app${path === "/" ? "" : path}/page.tsx`), path).toBe(true);
  });
});

describe("Node version", () => {
  it("is pinned to 24 in package.json engines, the lockfile and .nvmrc", () => {
    expect(JSON.parse(readFileSync("package.json", "utf8")).engines).toEqual({ node: "24.x" });
    expect(JSON.parse(readFileSync("package-lock.json", "utf8")).packages[""].engines).toEqual({ node: "24.x" });
    expect(readFileSync(".nvmrc", "utf8").trim()).toBe("24");
  });
});
