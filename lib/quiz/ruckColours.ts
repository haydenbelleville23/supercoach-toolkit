/**
 * Two club colours per "Which ruck are you?" outcome, for the reveal's
 * confetti (with the brand green as an accent). The confetti falls over the
 * site's near-black background, so very dark club colours (navy, black)
 * are lifted to a lighter shade of the same colour, or swapped for the
 * club's other colour, to stay visible. The Ruck Heathen has no club and
 * uses the quiz's violet.
 */
export const RUCK_COLOURS: Record<string, readonly [string, string]> = {
  gawn: ["#de0316", "#3a4bb0"], // Melbourne: red, navy (lifted)
  jackson: ["#6b3fa8", "#ffffff"], // Fremantle: purple (lifted), white
  grundy: ["#e1251b", "#ffffff"], // Sydney Swans: red, white
  english: ["#1d6fd6", "#e2001a"], // Western Bulldogs: blue (lifted), red
  xerri: ["#2f6be0", "#ffffff"], // North Melbourne: royal blue (lifted), white
  cameron: ["#ffffff", "#8a8f98"], // Collingwood: white, and grey for black
  williams: ["#1f5fd6", "#f2a900"], // West Coast Eagles: blue (lifted), gold
  pittonet: ["#3b5d93", "#ffffff"], // Carlton: navy (lifted), white
  darcy: ["#6b3fa8", "#ffffff"], // Fremantle
  meek: ["#a0612e", "#fbbf15"], // Hawthorn: brown (lifted), gold
  cox: ["#6b3fa8", "#ffffff"], // Fremantle
  heathen: ["#a78bfa", "#ffffff"], // No club: the quiz's violet, white
};

/** The brand green (--brand-green in app/globals.css). */
export const BRAND_GREEN = "#50f040";

/** Confetti colours for an outcome: its club pair plus the brand green. */
export function confettiColours(outcomeId: string): string[] {
  const pair = RUCK_COLOURS[outcomeId] ?? (["#a78bfa", "#ffffff"] as const);
  return [...pair, BRAND_GREEN];
}
