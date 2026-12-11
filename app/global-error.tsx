"use client";

import { useEffect } from "react";

import ErrorScreen from "@/components/layout/ErrorScreen";
import { logErrorInDevelopment } from "@/lib/logError";

import "./globals.css";

/**
 * The root layout itself failed, so this replaces the whole document
 * (html and body included). Same screen as app/error.tsx.
 */
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => logErrorInDevelopment(error), [error]);

  return (
    <html lang="en">
      <body className="flex min-h-full flex-col bg-slate-950">
        <ErrorScreen
          title="Something went wrong"
          message="The site couldn't be shown. Your saved team and plans are safe on this device. Try again, or go to another page."
          action={
            <button
              type="button"
              onClick={() => reset()}
              className="inline-flex min-h-11 items-center rounded-lg bg-brand-green px-4 text-sm font-semibold text-brand-navy transition hover:brightness-110 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-green"
            >
              Try again
            </button>
          }
        />
      </body>
    </html>
  );
}
