/**
 * Site identity in one place. The public URL comes from ONE setting,
 * NEXT_PUBLIC_SITE_URL, so metadataBase and every absolute link (Open
 * Graph, Twitter, share links) agree.
 */

export const SITE_NAME = "Footynomics";

export const SITE_DESCRIPTION =
  "Price projections, cash cows and trade planning for AFL SuperCoach.";

const DEFAULT_SITE_URL = "https://supercoach-toolkit.vercel.app";

function readSiteUrl(): URL {
  const value = process.env.NEXT_PUBLIC_SITE_URL?.trim();

  try {
    return new URL(value || DEFAULT_SITE_URL);
  } catch {
    return new URL(DEFAULT_SITE_URL);
  }
}

export const SITE_URL: URL = readSiteUrl();

/** An absolute URL on this site, e.g. absoluteUrl("/which-ruck"). */
export function absoluteUrl(path: string): string {
  return new URL(path, SITE_URL).toString();
}

/** Brand images in public/brand/. */
export const BRAND = {
  logoWideDark: "/brand/footynomics-logo-wide-dark.png",
  logoWideDarkSize: { width: 1600, height: 528 },
  iconSquare512: "/brand/footynomics-icon-square-512x512.png",
  iconSquare1024: "/brand/footynomics-icon-square-1024x1024.png",
  /** Home screen icons (scripts/generate-icons.ts): the art as supplied ("any"), and padded for Android's shapes ("maskable"). */
  iconAny192: "/brand/icon-any-192.png",
  iconAny512: "/brand/icon-any-512.png",
  iconMaskable192: "/brand/icon-maskable-192.png",
  iconMaskable512: "/brand/icon-maskable-512.png",
  appleTouchIcon: "/brand/apple-touch-icon.png",
  /** The site header's background (--brand-navy in app/globals.css): the manifest's theme and splash colour. */
  navy: "#1c242f",
  socialShare: "/brand/footynomics-social-share-1200x630.png",
  socialShareSize: { width: 1200, height: 630 },
  /** The link-preview copy of socialShare (JPEG, under 300 KB; scripts/generate-share-images.mjs). */
  shareImage: "/share/footynomics-1200x630.jpg",
} as const;
