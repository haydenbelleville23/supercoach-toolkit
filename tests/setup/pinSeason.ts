/**
 * Pins the season the tests see, so changing ACTIVE_SEASON (the season
 * switch) changes no test result.
 *
 * The tests load the real 2026 data (vitest has none of next.config.ts's
 * aliases, so lib/players.ts and lib/fixtures.ts read data/2026/ directly).
 * Here the season shown is pinned to that data's season, TEST_DATA_SEASON,
 * instead of following ACTIVE_SEASON:
 *
 * - SEASON_YEAR = DEBUG_SEASON (when a test stubs it, e.g. the 2027 preseason
 *   tests) ?? TEST_DATA_SEASON. Re-read on every (re)import, so
 *   vi.stubEnv("DEBUG_SEASON", ...) with vi.resetModules works as before.
 * - ACTIVE_SEASON is the committed value, or SIMULATE_ACTIVE_SEASON when set
 *   (npm run test:season2027 sets 2027, as the switch commit will).
 *
 * A test file that mocks @/lib/season/seasonYear itself (e.g.
 * tests/newSeason/activeSeason2027.test.tsx) replaces this mock.
 */
import { vi } from "vitest";

/** The season of the data the tests load (data/2026). */
export const TEST_DATA_SEASON = 2026;

vi.mock("@/lib/season/seasonYear", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/season/seasonYear")>();
  const simulated = process.env.SIMULATE_ACTIVE_SEASON;
  const ACTIVE_SEASON = simulated ? Number(simulated) : real.ACTIVE_SEASON;
  const DEBUG_SEASON = real.parseDebugSeason(process.env.DEBUG_SEASON);
  return { ...real, ACTIVE_SEASON, DEBUG_SEASON, SEASON_YEAR: DEBUG_SEASON ?? TEST_DATA_SEASON };
});
