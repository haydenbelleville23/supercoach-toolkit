import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

type Rect = { left: number; top: number; right: number; bottom: number };
type Item = { label: string; rect: Rect; nested?: (other: Item) => boolean };
type Check = {
  findOverlaps: (items: Item[], minArea?: number) => { a: string; b: string; area: number }[];
  overlapArea: (a: Rect, b: Rect) => number;
};

type TableCheck = {
  scrollbarInViewport: (box: { top: number; bottom: number; viewportHeight: number }) => boolean;
};

// Load the browser script into a sandbox object, as the console would.
const sandbox: { footynomicsLayoutCheck?: Check; footynomicsTableCheck?: TableCheck } = {};
new Function("window", readFileSync("scripts/check-layout.browser.js", "utf8"))(sandbox);
const check = sandbox.footynomicsLayoutCheck!;

const rect = (left: number, top: number, w: number, h: number): Rect => ({ left, top, right: left + w, bottom: top + h });

describe("layout check (scripts/check-layout.browser.js)", () => {
  it("measures overlap areas, and side-by-side or stacked controls don't overlap", () => {
    expect(check.overlapArea(rect(0, 0, 100, 44), rect(50, 0, 100, 44))).toBe(50 * 44);
    expect(check.overlapArea(rect(0, 0, 100, 44), rect(100, 0, 100, 44))).toBe(0);
    expect(check.overlapArea(rect(0, 0, 100, 44), rect(0, 52, 100, 44))).toBe(0);
  });

  it("reports the Projector bug's shape (a select over a squeezed search) and ignores nested controls", () => {
    const search = { label: "search", rect: rect(16, 140, 120, 44) };
    const select = { label: "select", rect: rect(60, 140, 120, 44) };
    const switchControl = { label: "switch", rect: rect(190, 140, 170, 44) };
    expect(check.findOverlaps([search, select, switchControl])).toEqual([{ a: "search", b: "select", area: 76 * 44 }]);

    const link: Item = { label: "link", rect: rect(0, 0, 200, 40) };
    const inner: Item = { label: "inner", rect: rect(10, 5, 50, 30) };
    link.nested = (other) => other === inner;
    expect(check.findOverlaps([link, inner])).toEqual([]);
  });

  it("ignores touching edges (under the minimum area)", () => {
    expect(check.findOverlaps([{ label: "a", rect: rect(0, 0, 100, 44) }, { label: "b", rect: rect(99, 0, 100, 44) }])).toEqual([
      { a: "a", b: "b", area: 44 },
    ]);
    expect(check.findOverlaps([{ label: "a", rect: rect(0, 0, 100, 44) }, { label: "b", rect: rect(99.95, 0, 100, 44) }])).toEqual([]);
  });
});

describe("table scrollbar check (scripts/check-layout.browser.js)", () => {
  const { scrollbarInViewport } = sandbox.footynomicsTableCheck!;

  it("passes a box that ends inside the viewport (its scrollbar on screen)", () => {
    // Cash Cows at 1280x800 after the fix: 288 to 788.
    expect(scrollbarInViewport({ top: 288, bottom: 788, viewportHeight: 800 })).toBe(true);
  });

  it("fails a box whose bottom edge is below the fold, or whose top is scrolled away", () => {
    // Cash Cows at 1280x800 before the fix: 324 to 1048.
    expect(scrollbarInViewport({ top: 324, bottom: 1048, viewportHeight: 800 })).toBe(false);
    expect(scrollbarInViewport({ top: -10, bottom: 700, viewportHeight: 800 })).toBe(false);
  });
});
