import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

/**
 * Scripts run lib/ code under plain Node with a resolve hook. lib/ imports
 * with "@/..." (e.g. lib/priceEngine/baseMagicNumber.ts imports
 * @/data/{season}/base-mn.json), so every hook must map "@/" to the project
 * root, or the script fails. next.config.ts runs scripts/build-as-of-data.ts
 * whenever DEBUG_AS_OF_ROUND is set, so a broken hook there fails the build.
 */
function scriptFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const file = path.join(dir, name);
    if (statSync(file).isDirectory()) return name === "output" ? [] : scriptFiles(file);
    return /\.(ts|mjs)$/.test(name) ? [file] : [];
  });
}

describe("script module hooks", () => {
  it('every script with a resolve hook maps "@/" to the project root', () => {
    const missing = scriptFiles("scripts").filter((file) => {
      const source = readFileSync(file, "utf8");
      return source.includes("registerHooks") && !/startsWith\("@\/"\)/.test(source);
    });
    expect(missing).toEqual([]);
  });

  it("the DEBUG_AS_OF_ROUND data build loads (it imports the engine's per-season baseMN)", () => {
    // An invalid round fails after every import has loaded, writing nothing.
    const result = spawnSync(process.execPath, ["--no-warnings", "scripts/build-as-of-data.ts", "99"], { encoding: "utf8" });
    expect(result.stderr).not.toMatch(/ERR_MODULE_NOT_FOUND|Cannot find package '@\//);
  });
});
