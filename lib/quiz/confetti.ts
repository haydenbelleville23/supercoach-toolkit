/**
 * The reveal's confetti, as plain numbers (components/quiz/Confetti.tsx
 * draws it): a burst from just above the card's landing spot that falls
 * for about CONFETTI_MS, then stops.
 */

export const MAX_PARTICLES = 80;
export const CONFETTI_MS = 1500;
/** Canvas resolution is capped at 2x, plenty for small pieces of paper. */
export const MAX_PIXEL_RATIO = 2;

/**
 * How many pieces: 80, fewer on narrow screens (under 640 px wide: 50)
 * and on low-power devices (4 or fewer CPU cores, or 2 GB or less of
 * memory: 40). Never more than MAX_PARTICLES.
 */
export function particleCount({
  width,
  cores,
  memoryGb,
}: {
  width: number;
  cores?: number;
  memoryGb?: number;
}): number {
  const lowPower = (cores !== undefined && cores <= 4) || (memoryGb !== undefined && memoryGb <= 2);
  if (lowPower) return 40;
  if (width < 640) return 50;
  return MAX_PARTICLES;
}

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  spin: number;
  w: number;
  h: number;
  colour: string;
}

/** A seeded random number generator (mulberry32), so tests are repeatable. */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Particles bursting up and out from (originX, originY), in CSS pixels per second. */
export function burst(
  count: number,
  originX: number,
  originY: number,
  colours: readonly string[],
  random: () => number = Math.random,
): Particle[] {
  const n = Math.min(count, MAX_PARTICLES);
  return Array.from({ length: n }, (_, i) => {
    const angle = -Math.PI / 2 + (random() - 0.5) * Math.PI * 0.9;
    const speed = 380 + random() * 520;
    return {
      x: originX,
      y: originY,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      angle: random() * Math.PI,
      spin: (random() - 0.5) * 14,
      w: 6 + random() * 6,
      h: 4 + random() * 4,
      colour: colours[i % colours.length],
    };
  });
}

const GRAVITY = 1400;
const DRAG = 1.6;

/** Moves every particle on by `dt` seconds (in place). */
export function step(particles: Particle[], dt: number): void {
  const drag = Math.exp(-DRAG * dt);
  for (const p of particles) {
    p.vx *= drag;
    p.vy = p.vy * drag + GRAVITY * dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.angle += p.spin * dt;
  }
}
