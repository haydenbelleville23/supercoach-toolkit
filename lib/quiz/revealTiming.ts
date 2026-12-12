/**
 * Timing of the "Which ruck are you?" reveal, between the last answer and
 * the result. Times are in milliseconds of time the page is visible (the
 * clock stops while the tab is hidden).
 *
 * Full motion: "Reading your answers…" (READING_MS), then a reel of ruck
 * silhouettes that slows down and lands on the result (REEL_MS), then the
 * card flips over (FLIP_MS) and the result shows. Reduced motion: the
 * reading line, then the result fades in (REDUCED_MS).
 *
 * MAX_MS caps it in wall-clock visible time, so a slow device never makes
 * anyone wait longer.
 */
export const READING_MS = 800;
export const REEL_MS = 1350;
export const FLIP_MS = 400;
export const FULL_MS = READING_MS + REEL_MS + FLIP_MS;
export const REDUCED_MS = 300;
export const MAX_MS = 4000;

/** How many silhouettes go past before the reel lands. */
export const REEL_STEPS = 23;

export type RevealPhase = "reading" | "reel" | "flip" | "done";

export function revealDuration(reducedMotion: boolean): number {
  return reducedMotion ? REDUCED_MS : FULL_MS;
}

export function phaseAt(elapsed: number, reducedMotion: boolean): RevealPhase {
  if (elapsed >= revealDuration(reducedMotion)) return "done";
  if (reducedMotion || elapsed < READING_MS) return "reading";
  if (elapsed < READING_MS + REEL_MS) return "reel";
  return "flip";
}

/** Decelerating: fast at first, slowing into the landing. */
const easeOutCubic = (t: number) => 1 - (1 - t) ** 3;

/**
 * Which outcome the reel shows `t` ms into the reel: it runs through
 * REEL_STEPS outcomes, slowing down, and ends on `winnerIndex`.
 */
export function reelIndexAt(t: number, winnerIndex: number, count: number): number {
  const progress = Math.min(1, Math.max(0, t / REEL_MS));
  const step = Math.min(REEL_STEPS, Math.floor(easeOutCubic(progress) * REEL_STEPS + 1e-9));
  return (((winnerIndex - REEL_STEPS + step) % count) + count) % count;
}
