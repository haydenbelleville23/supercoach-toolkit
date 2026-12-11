import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const file = path.join(dir, name);
    return statSync(file).isDirectory() ? sourceFiles(file) : /\.tsx?$/.test(name) ? [file] : [];
  });
}

describe("shipped code", () => {
  it("has no console.log (the new-season command's own output excepted)", () => {
    const offenders = ["app", "components", "lib"]
      .flatMap(sourceFiles)
      .map((f) => f.split(path.sep).join("/"))
      .filter((f) => f !== "lib/newSeason/cli.ts" && /console\.log\(/.test(readFileSync(f, "utf8")));
    expect(offenders).toEqual([]);
  });
});
