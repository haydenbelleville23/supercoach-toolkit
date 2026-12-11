import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { AS_OF_DATA_SEASON, checkDebugSettings } from "@/lib/season/buildGuards";

const base = { asOfRound: null, debugSeason: null, seasonYear: 2026, vercelEnv: undefined, showInternalPages: undefined };

describe("build guards on the debug settings", () => {
  it("allow the normal settings, and DEBUG_AS_OF_ROUND while the season is 2026 (production included)", () => {
    expect(checkDebugSettings(base)).toEqual({ errors: [], warnings: [] });
    expect(checkDebugSettings({ ...base, asOfRound: 10, vercelEnv: "production" }).errors).toEqual([]);
    expect(AS_OF_DATA_SEASON).toBe(2026);
  });

  it("stop DEBUG_AS_OF_ROUND once the season shown isn't 2026", () => {
    const { errors } = checkDebugSettings({ ...base, asOfRound: 10, seasonYear: 2027 });
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatch(/DEBUG_AS_OF_ROUND=10 only works with the 2026 data, but the season shown is 2027/);
  });

  it("stop DEBUG_AS_OF_ROUND and DEBUG_SEASON together", () => {
    const { errors } = checkDebugSettings({ ...base, asOfRound: 10, debugSeason: 2027, seasonYear: 2027 });
    expect(errors).toContain("Set DEBUG_AS_OF_ROUND or DEBUG_SEASON, not both.");
  });

  it("stop DEBUG_SEASON on a Vercel production build only", () => {
    expect(checkDebugSettings({ ...base, debugSeason: 2027, seasonYear: 2027, vercelEnv: "production" }).errors[0]).toMatch(
      /DEBUG_SEASON=2027 loads invented sample data/,
    );
    expect(checkDebugSettings({ ...base, debugSeason: 2027, seasonYear: 2027, vercelEnv: "preview" }).errors).toEqual([]);
    expect(checkDebugSettings({ ...base, debugSeason: 2027, seasonYear: 2027 }).errors).toEqual([]);
  });

  it("warn (not stop) when SHOW_INTERNAL_PAGES is true on a production build", () => {
    const result = checkDebugSettings({ ...base, showInternalPages: "true", vercelEnv: "production" });
    expect(result.errors).toEqual([]);
    expect(result.warnings[0]).toMatch(/SHOW_INTERNAL_PAGES=true/);
    expect(checkDebugSettings({ ...base, showInternalPages: "true", vercelEnv: "preview" }).warnings).toEqual([]);
  });

  it("are what next.config.ts runs", () => {
    const config = readFileSync("next.config.ts", "utf8");
    expect(config).toMatch(/checkDebugSettings\(/);
    expect(config).toMatch(/throw new Error\(`Build stopped by the debug settings/);
  });
});
