import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

describe("CI workflow", () => {
  // Line endings normalised: a Windows checkout may have CRLF.
  const ci = readFileSync(".github/workflows/ci.yml", "utf8").replace(/\r\n/g, "\n");

  it("runs on pull requests and pushes to main, with Node from .nvmrc", () => {
    expect(ci).toMatch(/on:\n  pull_request:\n  push:\n    branches: \[main\]/);
    expect(ci).toMatch(/node-version-file: \.nvmrc/);
    expect(ci).toMatch(/NODE_OPTIONS: --max-old-space-size=8192/);
  });

  it("never downloads Git LFS objects", () => {
    expect(ci).toMatch(/lfs: false/);
    expect(ci).not.toMatch(/lfs: true|git lfs pull/);
  });

  it("type-checks, lints, builds, then tests (so build-output tests run), within 10 minutes", () => {
    const steps = ["npm ci", "npx tsc --noEmit -p .", "npx eslint", "npx next build", "npx vitest run"];
    const positions = steps.map((step) => ci.indexOf(`run: ${step}`));
    for (const position of positions) expect(position).toBeGreaterThan(-1);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
    expect(ci).toMatch(/timeout-minutes: 10/);
  });
});
