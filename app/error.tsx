"use client";

import { useEffect } from "react";

import ErrorScreen from "@/components/layout/ErrorScreen";
import { logErrorInDevelopment } from "@/lib/logError";

/** Something on a page failed while it was showing. */
export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => logErrorInDevelopment(error), [error]);

  return (
    <ErrorScreen
      title="Something went wrong"
      message="This page couldn't be shown. Your saved team and plans are safe on this device. Try again, or go to another page."
      action={
        <button
          type="button"
          onClick={() => reset()}
          className="inline-flex min-h-11 items-center rounded-lg bg-brand-green px-4 text-sm font-semibold text-brand-navy transition hover:brightness-110 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-green focus-visible:ring-offset-2 focus-visible:ring-offset-slate-950"
        >
          Try again
        </button>
      }
    />
  );
}
