import type { MetadataRoute } from "next";

import { BRAND, SITE_DESCRIPTION, SITE_NAME } from "@/lib/site";

/**
 * The web app manifest (served at /manifest.webmanifest and linked from
 * every page). Icons are separate entries per purpose, never "any
 * maskable" together: a maskable icon has extra padding that looks wrong
 * where "any" is used, and an "any" icon gets cropped or put on a white
 * shape where "maskable" is used. tests/site/manifestIcons.test.ts checks
 * the entries and the files.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: SITE_NAME,
    short_name: SITE_NAME,
    description: SITE_DESCRIPTION,
    lang: "en",
    dir: "ltr",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: BRAND.navy,
    theme_color: BRAND.navy,
    icons: [
      { src: BRAND.iconAny192, sizes: "192x192", type: "image/png", purpose: "any" },
      { src: BRAND.iconAny512, sizes: "512x512", type: "image/png", purpose: "any" },
      { src: BRAND.iconSquare1024, sizes: "1024x1024", type: "image/png", purpose: "any" },
      { src: BRAND.iconMaskable192, sizes: "192x192", type: "image/png", purpose: "maskable" },
      { src: BRAND.iconMaskable512, sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
