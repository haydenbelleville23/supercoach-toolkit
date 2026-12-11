/**
 * Which file the app's availability data comes from. next.config.ts points
 * the AVAILABILITY_SPECIFIER import at it, so a normal build never
 * bundles or reads the invented sample.
 *
 * - DEBUG_AS_OF_ROUND set: the invented sample (availability is a live
 *   snapshot and can't be time-travelled), or no data if it's missing.
 * - Otherwise: data/{season}/availability.json for the season shown, or no
 *   data if there's no file yet. A missing file means no data, never
 *   "everyone available".
 */
import { SEASON_YEAR } from "../season/seasonYear";

/** The season whose availability list the site reads: the season shown. */
export const AVAILABILITY_SEASON = SEASON_YEAR;
export const AVAILABILITY_SPECIFIER = "availability-snapshot";

export const availabilityFile = (season: number) => `data/${season}/availability.json`;
export const AVAILABILITY_FILE = availabilityFile(AVAILABILITY_SEASON);
/** The invented sample for the DEBUG_AS_OF_ROUND lock, which only works on 2026 data. */
export const AVAILABILITY_FIXTURE_FILE = "data/2026/availability.fixture.json";
export const NO_AVAILABILITY_FILE = "lib/availability/no-data.json";

export function availabilitySource({
  asOfRound,
  fileExists,
  fixtureExists,
}: {
  asOfRound: number | null;
  fileExists: boolean;
  fixtureExists: boolean;
}): string {
  if (asOfRound !== null) {
    return fixtureExists ? AVAILABILITY_FIXTURE_FILE : NO_AVAILABILITY_FILE;
  }
  return fileExists ? AVAILABILITY_FILE : NO_AVAILABILITY_FILE;
}
