import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

describe("update:weekly fixtures step", () => {
  it("uses the validated new-season fixtures command, never the raw downloader", () => {
    const source = readFileSync("scripts/update-weekly.mjs", "utf8");
    expect(source).toMatch(/"scripts\/new-season\.ts", "fixtures", \.\.\.S/);
    expect(source).not.toMatch(/args: \["scripts\/downloadFixtures\.mjs"/);
  });

  it("lists it in the dry run (no requests are made)", () => {
    const out = execFileSync(process.execPath, ["--no-warnings", "scripts/update-weekly.mjs", "--dry-run", "--season", "2026"], { encoding: "utf8" });
    expect(out).toMatch(/Download and validate fixtures: node --no-warnings scripts\/new-season\.ts fixtures --season 2026/);
  });
});
