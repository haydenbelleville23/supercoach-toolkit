import { readdirSync, readFileSync, existsSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import {
  BASE_MAGIC_NUMBER_2026,
  BASE_MAGIC_NUMBERS,
  getBaseMagicNumber,
  getBaseMagicNumberOrLatest,
  parseBaseMnFile,
} from "@/lib/priceEngine/baseMagicNumber";

describe("per-season baseMN from data/{season}/base-mn.json", () => {
  it("keeps 2026 at 5412.15, from its file", () => {
    const file = JSON.parse(readFileSync("data/2026/base-mn.json", "utf8"));
    expect(file.baseMagicNumber).toBe(5412.15);
    expect(getBaseMagicNumber(2026)).toBe(BASE_MAGIC_NUMBER_2026);
    expect(BASE_MAGIC_NUMBER_2026).toBe(5412.15);
  });

  it("gives 2027 its file's value (none until it has one, falling back to 2026)", () => {
    const value = JSON.parse(readFileSync("data/2027/base-mn.json", "utf8")).baseMagicNumber ?? null;
    expect(getBaseMagicNumber(2027)).toBe(value);
    expect(getBaseMagicNumberOrLatest(2027)).toEqual(
      value === null ? { season: 2026, baseMagicNumber: 5412.15 } : { season: 2027, baseMagicNumber: value },
    );
    expect(getBaseMagicNumberOrLatest(2025)).toBeNull();
  });

  it("reads each season's own value, side by side", () => {
    expect(parseBaseMnFile({ season: 2027, baseMagicNumber: 5450.5 }, 2027)).toBe(5450.5);
    expect(parseBaseMnFile({ season: 2026, baseMagicNumber: 5450.5 }, 2027)).toBeNull();
    expect(parseBaseMnFile({ season: 2027, baseMagicNumber: null }, 2027)).toBeNull();
    expect(parseBaseMnFile({ season: 2027, baseMagicNumber: Number.NaN }, 2027)).toBeNull();
    expect(parseBaseMnFile({ season: 2027, baseMagicNumber: 12 }, 2027)).toBeNull();
    expect(parseBaseMnFile("nope", 2027)).toBeNull();
  });

  it("imports every season folder that has a base-mn.json (a new season needs one import line)", () => {
    const source = readFileSync("lib/priceEngine/baseMagicNumber.ts", "utf8");
    const seasons = readdirSync("data").filter((d) => /^\d{4}$/.test(d) && existsSync(path.join("data", d, "base-mn.json")));
    expect(seasons).toEqual(expect.arrayContaining(["2026", "2027"]));
    for (const season of seasons) {
      expect(source).toContain(`@/data/${season}/base-mn.json`);
    }
    // A season is listed once its file has a value.
    const valued = seasons.filter((s) => JSON.parse(readFileSync(path.join("data", s, "base-mn.json"), "utf8")).baseMagicNumber != null);
    expect(Object.keys(BASE_MAGIC_NUMBERS)).toEqual(valued);
  });
});
