// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";

import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

// As of Round 10, so the planner has rounds to plan.
vi.hoisted(() => {
  vi.stubEnv("DEBUG_AS_OF_ROUND", "10");
});

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(""),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => "/",
}));

import FixtureDifficultyTool from "@/components/fixtureDifficulty/FixtureDifficultyTool";
import TradePlannerTool from "@/components/planner/TradePlannerTool";
import { getFixtureDifficultyData } from "@/lib/fixtureDifficulty/pageData";
import { createEmptyTeam, createPlan } from "@/lib/planner/teamFile";
import { saveMyTeam } from "@/lib/planner/useMyTeam";
import { getPlayers } from "@/lib/players";
import { nextTabIndex } from "@/lib/ui/tabKeys";

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const file = path.join(dir, name);
    return statSync(file).isDirectory() ? sourceFiles(file) : /\.tsx$/.test(name) ? [file] : [];
  });
}

describe("tab keyboard support", () => {
  it("moves with Left/Right (wrapping), Home and End", () => {
    expect(nextTabIndex("ArrowRight", 0, 3)).toBe(1);
    expect(nextTabIndex("ArrowRight", 2, 3)).toBe(0);
    expect(nextTabIndex("ArrowLeft", 0, 3)).toBe(2);
    expect(nextTabIndex("Home", 2, 3)).toBe(0);
    expect(nextTabIndex("End", 0, 3)).toBe(2);
    expect(nextTabIndex("Enter", 0, 3)).toBeNull();
  });

  it("Fixture Difficulty: arrow keys select and focus the next tab; only the selected tab is tabbable", () => {
    render(<FixtureDifficultyTool data={getFixtureDifficultyData()} />);
    const [first, second] = screen.getAllByRole("tab");
    expect(first).toHaveAttribute("aria-selected", "true");
    expect(first).toHaveAttribute("tabindex", "0");
    expect(second).toHaveAttribute("tabindex", "-1");

    first.focus();
    fireEvent.keyDown(first, { key: "ArrowRight" });
    const nowSelected = screen.getAllByRole("tab").find((tab) => tab.getAttribute("aria-selected") === "true")!;
    expect(nowSelected).toHaveTextContent(second.textContent!);
    expect(nowSelected).toHaveFocus();
  });

  it("Trade Planner: Plan / Scores switch with the arrow keys", () => {
    const team = { ...createEmptyTeam(2026, 10), cashInBank: 0, tradesRemaining: 0, boostsRemaining: 5 };
    const plan = createPlan("Plan 1");
    saveMyTeam({ ...team, players: getPlayers().slice(0, 30).map((p) => ({ id: p.id, pin: null })), plans: [plan], activePlanId: plan.id });

    render(<TradePlannerTool />);
    const plan_ = screen.getByRole("tab", { name: "Plan" });
    expect(plan_).toHaveAttribute("aria-selected", "true");
    plan_.focus();
    fireEvent.keyDown(plan_, { key: "ArrowRight" });
    expect(screen.getByRole("tab", { name: "Scores" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tab", { name: "Scores" })).toHaveFocus();
    fireEvent.keyDown(screen.getByRole("tab", { name: "Scores" }), { key: "Home" });
    expect(screen.getByRole("tab", { name: "Plan" })).toHaveAttribute("aria-selected", "true");
  });
});

describe("contrast, text size and motion", () => {
  const files = [...sourceFiles("app"), ...sourceFiles("components")];

  it("uses no text-slate-600 (2.4-2.7:1 on the dark backgrounds)", () => {
    expect(files.filter((f) => readFileSync(f, "utf8").includes("text-slate-600"))).toEqual([]);
  });

  it("has no 10px text except the table's decorative sort arrows", () => {
    const tiny = files.flatMap((f) =>
      readFileSync(f, "utf8")
        .split("\n")
        .filter((line) => line.includes("text-[10px]"))
        .map((line) => ({ f: f.split(path.sep).join("/"), line })),
    );
    expect(tiny.every(({ f, line }) => f === "components/ui/DataTable.tsx" && line.includes('aria-hidden="true"'))).toBe(true);
  });

  it("turns transitions and animations off when the visitor prefers reduced motion", () => {
    const css = readFileSync("app/globals.css", "utf8");
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)[\s\S]*transition-duration: 0\.01ms !important/);
    expect(css).toMatch(/animation-duration: 0\.01ms !important/);
  });
});
