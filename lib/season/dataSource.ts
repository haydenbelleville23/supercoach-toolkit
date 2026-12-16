/**
 * Which files the app's season data comes from. next.config.ts points the
 * two data imports (lib/fixtures.ts and lib/players.ts) at them, so a
 * normal build never bundles the invented sample.
 *
 * Fixtures for the shown season:
 * - data/{season}/fixtures-raw.json when it exists;
 * - else, only with DEBUG_SEASON set to that season, the invented sample
 *   data/{season}/fixtures.sample.json;
 * - else no fixtures (lib/season/no-fixtures.json).
 *
 * Players for the shown season:
 * - data/{season}/players-normalised.json when it exists;
 * - else, only with DEBUG_SEASON set to that season, the invented sample
 *   data/{season}/players-normalised.sample.json (npm run dev:2027);
 * - else the latest earlier season's file (a new season's preseason uses
 *   last season's final data, for Fixture Difficulty only).
 */
export const BASE_DATA_SEASON = 2026;

export const fixturesFile = (season: number) => `data/${season}/fixtures-raw.json`;
export const sampleFixturesFile = (season: number) => `data/${season}/fixtures.sample.json`;
export const playersFile = (season: number) => `data/${season}/players-normalised.json`;
export const samplePlayersFile = (season: number) => `data/${season}/players-normalised.sample.json`;
export const NO_FIXTURES_FILE = "lib/season/no-fixtures.json";

export function fixturesSource({
  season,
  debugSeason,
  exists,
}: {
  season: number;
  debugSeason: number | null;
  exists: (file: string) => boolean;
}): string {
  if (exists(fixturesFile(season))) return fixturesFile(season);
  if (debugSeason === season && exists(sampleFixturesFile(season))) return sampleFixturesFile(season);
  return NO_FIXTURES_FILE;
}

/** The season whose players file is used: this one, or the latest earlier one. */
export function playersSeason({
  season,
  exists,
}: {
  season: number;
  exists: (file: string) => boolean;
}): number | null {
  for (let year = season; year >= BASE_DATA_SEASON; year -= 1) {
    if (exists(playersFile(year))) return year;
  }
  return null;
}

/** The players file for the shown season (see above), with its season and whether it's the sample. */
export function playersSource({
  season,
  debugSeason,
  exists,
}: {
  season: number;
  debugSeason: number | null;
  exists: (file: string) => boolean;
}): { file: string; season: number; sample: boolean } | null {
  if (exists(playersFile(season))) return { file: playersFile(season), season, sample: false };
  if (debugSeason === season && exists(samplePlayersFile(season))) {
    return { file: samplePlayersFile(season), season, sample: true };
  }
  const earlier = playersSeason({ season, exists });
  return earlier === null ? null : { file: playersFile(earlier), season: earlier, sample: false };
}

/**
 * True when the app loaded the invented sample players (DEBUG_SEASON only).
 * next.config.ts inlines it.
 */
export const PLAYERS_ARE_SAMPLE: boolean = process.env.PLAYERS_ARE_SAMPLE === "true";

/**
 * The season of the players data the app loaded. next.config.ts inlines it;
 * tests and scripts read the 2026 file directly.
 */
export const PLAYERS_DATA_SEASON: number = Number(process.env.PLAYERS_DATA_SEASON) || BASE_DATA_SEASON;

export const PREVIOUS_PLAYERS_SPECIFIER = "previous-season-players";
export const NO_PREVIOUS_PLAYERS_FILE = "lib/season/no-previous-players.json";

/**
 * Last season's players file, for Fixture Difficulty's preseason values,
 * when the season shown has its own players file (so last season's isn't
 * the one loaded). Otherwise the no-data stub, so nothing extra is bundled.
 */
export function previousPlayersSource({
  season,
  playersSeason: loadedSeason,
  exists,
}: {
  season: number;
  /** The season of the players file the app loads. */
  playersSeason: number;
  exists: (file: string) => boolean;
}): string {
  return loadedSeason === season && exists(playersFile(season - 1)) ? playersFile(season - 1) : NO_PREVIOUS_PLAYERS_FILE;
}
