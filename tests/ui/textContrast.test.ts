import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

/**
 * Lists every slate text colour in app/ and components/ that is below 4.5:1
 * (WCAG AA for normal text) against the site's backgrounds. Decorative
 * icons and disabled controls are exempt from that rule (WCAG 1.4.3), so
 * they're allowed only where listed below with the reason.
 *
 * Run alone: npx vitest run tests/ui/textContrast.test.ts
 */

// Tailwind's slate scale (sRGB).
const SLATE: Record<string, string> = {
  "50": "#f8fafc", "100": "#f1f5f9", "200": "#e2e8f0", "300": "#cbd5e1", "400": "#94a3b8",
  "500": "#64748b", "600": "#475569", "700": "#334155", "800": "#1e293b", "900": "#0f172a", "950": "#020617",
};

/** The backgrounds text sits on: the page, the panels and the brand navy (the lightest). */
const BACKGROUNDS = { "slate-950": "#020617", "slate-900": "#0f172a", "brand-navy": "#1c242f" };

/**
 * Bright fills that dark text (slate-900/950) sits on, as set in the same
 * class list (Tailwind's sRGB values). Dark text on a fill not listed here
 * is reported, so a new combination gets checked.
 */
const FILLS: Record<string, string> = {
  "amber-400": "#fbbf24",
  "emerald-500": "#10b981",
  "violet-400": "#a78bfa",
  "violet-500": "#8b5cf6",
  "brand-green": "#50f040",
};

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** Worst contrast of a slate shade over the site's backgrounds. */
export function worstContrast(shade: string): number {
  return Math.min(...Object.values(BACKGROUNDS).map((bg) => contrast(SLATE[shade], bg)));
}

/** Decorative or disabled uses below 4.5:1 (icons need 3:1; disabled controls are exempt). */
const ALLOWED: { file: string; match: RegExp; reason: string }[] = [
  { file: "components/layout/Footer.tsx", match: /aria-hidden="true".*text-slate-500.*·/, reason: "decorative separator dot (aria-hidden)" },
  { file: "components/ui/DataTable.tsx", match: /aria-hidden="true".*text-slate-500/, reason: "sort arrow icon (aria-hidden; the header has aria-sort)" },
  { file: "components/ui/DataTable.tsx", match: /triggerClassName=.*text-slate-500/, reason: "column info icon (icons need 3:1)" },
  { file: "components/ui/WatchlistStar.tsx", match: /text-slate-500/, reason: "star icon (icons need 3:1)" },
  { file: "components/ui/OverflowMenu.tsx", match: /cursor-not-allowed text-slate-500/, reason: "disabled menu item (exempt)" },
  { file: "components/planner/RoundCard.tsx", match: /disabled:text-slate-500/, reason: "disabled button (exempt)" },
];

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const file = path.join(dir, name);
    return statSync(file).isDirectory() ? sourceFiles(file) : /\.tsx?$/.test(name) ? [file] : [];
  });
}

/** Every text-slate-N (any variant prefix) below 4.5:1 that isn't allowed. */
export function lowContrastText(): string[] {
  const found: string[] = [];
  for (const file of [...sourceFiles("app"), ...sourceFiles("components")]) {
    const rel = file.split(path.sep).join("/");
    readFileSync(file, "utf8")
      .split(/\r?\n/)
      .forEach((line, index) => {
        for (const match of line.matchAll(/(?:^|[\s"'`{])((?:[a-z-]+:)*)text-slate-(\d{2,3})(?![\d/])/g)) {
          const shade = match[2];
          if (!SLATE[shade]) continue;
          // Dark text: measured against the bright fill(s) in the same class list.
          const fills = [...line.matchAll(/\bbg-([a-z]+-\d{3}|brand-green)\b/g)].map((m) => m[1]).filter((f) => !f.startsWith("slate-"));
          const worst =
            Number(shade) >= 700 && fills.length > 0
              ? Math.min(...fills.map((f) => (FILLS[f] ? contrast(SLATE[shade], FILLS[f]) : 0)))
              : worstContrast(shade);
          if (worst >= 4.5) continue;
          if (ALLOWED.some((a) => a.file === rel && a.match.test(line))) continue;
          found.push(`${rel}:${index + 1} ${match[1]}text-slate-${shade} (${worst.toFixed(2)}:1)`);
        }
      });
  }
  return found;
}

describe("text contrast", () => {
  it("the scale: slate-400 passes on every background; slate-500 and darker don't", () => {
    expect(worstContrast("400")).toBeGreaterThanOrEqual(4.5);
    expect(worstContrast("500")).toBeLessThan(4.5);
    expect(contrast(SLATE["500"], BACKGROUNDS["slate-950"])).toBeCloseTo(4.24, 1);
    expect(contrast(SLATE["500"], BACKGROUNDS["slate-900"])).toBeCloseTo(3.75, 1);
  });

  it("no text colour below 4.5:1, except the listed decorative and disabled uses", () => {
    const low = lowContrastText();
    expect(low, `Low-contrast text:\n${low.join("\n")}`).toEqual([]);
  });

  it("the allowed decorative icons still meet 3:1", () => {
    expect(worstContrast("500")).toBeGreaterThanOrEqual(3);
  });
});
