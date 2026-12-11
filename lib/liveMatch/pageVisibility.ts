/**
 * Live polling pauses while the tab is hidden (a background tab costs
 * requests and shows nothing) and refreshes as soon as it's visible again.
 */

/** True while the page is in a background tab or minimised. */
export function isPageHidden(): boolean {
  return typeof document !== "undefined" && document.visibilityState === "hidden";
}

/** Calls `onVisible` each time the page becomes visible again; returns the cleanup. */
export function onPageVisible(onVisible: () => void): () => void {
  if (typeof document === "undefined") return () => {};
  const listener = () => {
    if (document.visibilityState === "visible") onVisible();
  };
  document.addEventListener("visibilitychange", listener);
  return () => document.removeEventListener("visibilitychange", listener);
}
