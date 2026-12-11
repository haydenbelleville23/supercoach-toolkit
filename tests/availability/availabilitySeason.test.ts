import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

async function loadAlias(debugSeason: string | undefined) {
  vi.resetModules();
  vi.stubEnv("DEBUG_SEASON", debugSeason);
  return import("@/lib/availability/alias");
}

describe("availability follows the season shown", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("reads data/{season}/availability.json for the season shown", async () => {
    expect((await loadAlias(undefined)).AVAILABILITY_FILE).toBe("data/2026/availability.json");
    const alias2027 = await loadAlias("2027");
    expect(alias2027.AVAILABILITY_SEASON).toBe(2027);
    expect(alias2027.AVAILABILITY_FILE).toBe("data/2027/availability.json");
    expect(alias2027.availabilityFile(2031)).toBe("data/2031/availability.json");
  });

  it("keeps the debug sample on 2026 (the only season the DEBUG_AS_OF_ROUND lock supports)", async () => {
    const alias = await loadAlias("2027");
    expect(alias.AVAILABILITY_FIXTURE_FILE).toBe("data/2026/availability.fixture.json");
    expect(alias.availabilitySource({ asOfRound: null, fileExists: true, fixtureExists: true })).toBe("data/2027/availability.json");
    expect(alias.availabilitySource({ asOfRound: null, fileExists: false, fixtureExists: true })).toBe("lib/availability/no-data.json");
  });
});

describe("npm run import:availability -- --season", () => {
  it("reads that season's data (and refuses a malformed season)", () => {
    const root = mkdtempSync(path.join(os.tmpdir(), "availability-"));
    const list = path.join(root, "list.csv");
    writeFileSync(list, "player,team,injury,estimated return\n");
    const script = path.resolve("scripts/import-availability.ts");

    // Run from the project root, as npm does (--dry-run: nothing is written).
    const run = (...args: string[]) =>
      spawnSync(process.execPath, ["--no-warnings", script, "--file", list, "--dry-run", ...args], { encoding: "utf8" });

    // There's no data/2031: it stops reading that season's players file.
    const result = run("--season", "2031");
    expect(result.status).not.toBe(0);
    expect(result.stderr).toMatch(/data[\\/]2031[\\/]players-normalised\.json/);

    expect(run("--season", "nope").stderr).toMatch(/--season must be a season year/);
  });
});
