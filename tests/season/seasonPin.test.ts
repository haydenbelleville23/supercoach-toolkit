import { afterEach, describe, expect, it, vi } from "vitest";

import { ACTIVE_SEASON, SEASON_YEAR } from "@/lib/season/seasonYear";

import { TEST_DATA_SEASON } from "../setup/pinSeason";

type SeasonModule = typeof import("@/lib/season/seasonYear");

/** The real module, not the setup file's pin. */
async function realSeasonYear(debugSeason: string | undefined): Promise<SeasonModule> {
  vi.resetModules();
  vi.stubEnv("DEBUG_SEASON", debugSeason);
  return vi.importActual<SeasonModule>("@/lib/season/seasonYear");
}

describe("the season pin for tests", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("shows the tests' data season, whatever ACTIVE_SEASON is", () => {
    expect(TEST_DATA_SEASON).toBe(2026);
    expect(SEASON_YEAR).toBe(TEST_DATA_SEASON);
    // npm run test:season2027 simulates the switch.
    if (process.env.SIMULATE_ACTIVE_SEASON) expect(ACTIVE_SEASON).toBe(Number(process.env.SIMULATE_ACTIVE_SEASON));
  });

  it("follows a DEBUG_SEASON stubbed later in the file (modules re-imported with vi.resetModules)", async () => {
    vi.resetModules();
    vi.stubEnv("DEBUG_SEASON", "2027");
    const pinned = await import("@/lib/season/seasonYear");
    expect(pinned.SEASON_YEAR).toBe(2027);
    expect(pinned.DEBUG_SEASON).toBe(2027);
  });

  it("leaves the real rule in the app: SEASON_YEAR = DEBUG_SEASON ?? ACTIVE_SEASON", async () => {
    const plain = await realSeasonYear(undefined);
    expect(plain.SEASON_YEAR).toBe(plain.ACTIVE_SEASON);
    expect(plain.DEBUG_SEASON).toBeNull();

    const debug = await realSeasonYear("2031");
    expect(debug.SEASON_YEAR).toBe(2031);
  });
});
