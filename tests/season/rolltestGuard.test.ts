import { describe, expect, it } from "vitest";

import { checkDebugSettings } from "@/lib/season/buildGuards";

/**
 * The roll-forward test servers (npm run dev:rolltest-*) combine the round
 * lock with DEBUG_SEASON=2026. Only `next dev` may do that; any build with
 * the pair still stops.
 */
const both = {
  asOfRound: 10,
  debugSeason: 2026,
  seasonYear: 2026,
  vercelEnv: undefined,
  showInternalPages: undefined,
};
const NOT_BOTH = "Set DEBUG_AS_OF_ROUND or DEBUG_SEASON, not both.";

describe("round lock with DEBUG_SEASON=2026", () => {
  it("is allowed on the dev server", () => {
    expect(checkDebugSettings({ ...both, devServer: true }).errors).toEqual([]);
  });

  it("stops every build (local, preview, production)", () => {
    expect(checkDebugSettings(both).errors).toContain(NOT_BOTH);
    expect(checkDebugSettings({ ...both, devServer: false }).errors).toContain(NOT_BOTH);
    expect(checkDebugSettings({ ...both, vercelEnv: "preview" }).errors).toContain(NOT_BOTH);
    expect(checkDebugSettings({ ...both, vercelEnv: "production" }).errors).toContain(NOT_BOTH);
  });

  it("only with 2026: another season with the lock still stops, even on the dev server", () => {
    const errors = checkDebugSettings({ ...both, debugSeason: 2027, seasonYear: 2027, devServer: true }).errors;
    expect(errors).toContain(NOT_BOTH);
  });

  it("the round lock alone under the 2027 season still stops", () => {
    expect(checkDebugSettings({ ...both, debugSeason: null, seasonYear: 2027, devServer: true }).errors[0]).toMatch(
      /only works with the 2026 data/,
    );
  });
});
