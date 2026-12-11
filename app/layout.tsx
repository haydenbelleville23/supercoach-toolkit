import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";

import SiteAnalytics from "@/components/analytics/SiteAnalytics";
import DebugBanner from "@/components/layout/DebugBanner";
import { shouldTrackAnalytics } from "@/lib/analytics";
import {
  absoluteUrl,
  BRAND,
  SITE_DESCRIPTION,
  SITE_NAME,
  SITE_URL,
} from "@/lib/site";

import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  metadataBase: SITE_URL,

  title: {
    default: `${SITE_NAME}: AFL SuperCoach prices, cash cows and trades`,
    template: `%s | ${SITE_NAME}`,
  },

  description: SITE_DESCRIPTION,

  applicationName: SITE_NAME,

  // The web manifest comes from app/manifest.ts (linked automatically).
  icons: {
    icon: [
      { url: "/brand/favicon.ico", sizes: "any" },
      { url: "/brand/favicon-16x16.png", sizes: "16x16", type: "image/png" },
      { url: "/brand/favicon-32x32.png", sizes: "32x32", type: "image/png" },
    ],
    // Opaque (iOS fills transparency with black); checked by
    // tests/site/manifestIcons.test.ts.
    apple: [{ url: BRAND.appleTouchIcon, sizes: "180x180", type: "image/png" }],
  },

  openGraph: {
    type: "website",
    siteName: SITE_NAME,
    title: SITE_NAME,
    description: SITE_DESCRIPTION,
    url: absoluteUrl("/"),
    images: [
      {
        url: absoluteUrl(BRAND.shareImage),
        ...BRAND.socialShareSize,
        alt: `${SITE_NAME}: project prices, plan trades`,
      },
    ],
  },

  twitter: {
    card: "summary_large_image",
    title: SITE_NAME,
    description: SITE_DESCRIPTION,
    images: [absoluteUrl(BRAND.shareImage)],
  },

  appleWebApp: {
    capable: true,
    title: SITE_NAME,
    statusBarStyle: "black-translucent",
  },
};

// The browser bar on Android, matching the site header and the manifest.
export const viewport: Viewport = {
  themeColor: BRAND.navy,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="flex min-h-full flex-col">
        <DebugBanner />
        {children}
        {/* Page views only, and only on the production deployment. */}
        {shouldTrackAnalytics({
          VERCEL_ENV: process.env.VERCEL_ENV,
          DEBUG_AS_OF_ROUND: process.env.DEBUG_AS_OF_ROUND,
        }) && <SiteAnalytics />}
      </body>
    </html>
  );
}