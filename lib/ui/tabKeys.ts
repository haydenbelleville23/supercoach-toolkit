import type { KeyboardEvent } from "react";

/**
 * Keyboard support for a tab list (the WAI-ARIA tabs pattern): Left and
 * Right move to the previous and next tab (wrapping), Home and End to the
 * first and last. The new tab is selected and focused. Only the selected
 * tab is in the Tab order (tabIndex 0; the rest -1).
 */
export function nextTabIndex(key: string, current: number, count: number): number | null {
  if (count === 0) return null;
  if (key === "ArrowRight") return (current + 1) % count;
  if (key === "ArrowLeft") return (current - 1 + count) % count;
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  return null;
}

export function handleTabListKeyDown<T>(
  event: KeyboardEvent<HTMLElement>,
  values: readonly T[],
  current: T,
  select: (value: T) => void,
): void {
  const next = nextTabIndex(event.key, values.indexOf(current), values.length);
  if (next === null) return;
  event.preventDefault();
  select(values[next]);
  const tabs = event.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]');
  tabs[next]?.focus();
}
