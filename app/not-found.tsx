import type { Metadata } from "next";

import ErrorScreen from "@/components/layout/ErrorScreen";

export const metadata: Metadata = { title: "Page not found" };

/** Any address the site doesn't have (/live keeps its own not-found page). */
export default function NotFound() {
  return (
    <ErrorScreen
      title="Page not found"
      message="There's no page at this address. It may have moved, or the link may be wrong."
    />
  );
}
