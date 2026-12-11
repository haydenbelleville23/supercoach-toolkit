/**
 * Build-time checks on the debug settings (next.config.ts runs them).
 * Errors stop the build on purpose; warnings are printed.
 *
 * - DEBUG_AS_OF_ROUND trims the 2026 data (.debug-data is built from
 *   data/2026), so it only makes sense while the season shown is 2026.
 * - DEBUG_AS_OF_ROUND and DEBUG_SEASON can't be combined.
 * - DEBUG_SEASON loads invented sample data, so never on a Vercel
 *   production build.
 * - SHOW_INTERNAL_PAGES=true on a production build makes the research
 *   pages public: allowed, but warned about.
 */

/** The only season the DEBUG_AS_OF_ROUND data build supports. */
export const AS_OF_DATA_SEASON = 2026;

export function checkDebugSettings({
  asOfRound,
  debugSeason,
  seasonYear,
  vercelEnv,
  showInternalPages,
}: {
  asOfRound: number | null;
  debugSeason: number | null;
  seasonYear: number;
  vercelEnv: string | undefined;
  showInternalPages: string | undefined;
}): { errors: string[]; warnings: string[] } {
  const errors: string[] = [];
  const warnings: string[] = [];
  const production = vercelEnv === "production";

  if (asOfRound !== null && debugSeason !== null) {
    errors.push("Set DEBUG_AS_OF_ROUND or DEBUG_SEASON, not both.");
  }
  if (asOfRound !== null && seasonYear !== AS_OF_DATA_SEASON) {
    errors.push(
      `DEBUG_AS_OF_ROUND=${asOfRound} only works with the ${AS_OF_DATA_SEASON} data, but the season shown is ${seasonYear}. ` +
        "Remove DEBUG_AS_OF_ROUND (in Vercel: Settings > Environment Variables) and redeploy.",
    );
  }
  if (debugSeason !== null && production) {
    errors.push(
      `DEBUG_SEASON=${debugSeason} loads invented sample data and must never be set on a production build. ` +
        "Remove it from the Vercel Production environment.",
    );
  }
  if (showInternalPages === "true" && production) {
    warnings.push("SHOW_INTERNAL_PAGES=true: /magic-number, /engine and /debug are public on this production build.");
  }

  return { errors, warnings };
}
