// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";

import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The results archive with ACTIVE_SEASON = 2027 before 2027 Round 1:
 * 2026's games still load, the Year list offers 2027 and 2026, and 2027
 * has no games yet.
 */
vi.mock("@/lib/season/seasonYear", () => ({
  ACTIVE_SEASON: 2027,
  DEBUG_SEASON: null,
  SEASON_YEAR: 2027,
  parseDebugSeason: () => null,
}));

vi.mock("@/data/2026/fixtures-raw.json", () => ({
  default: JSON.parse(readFileSync("lib/season/no-fixtures.json", "utf8")),
}));

const push = vi.fn();
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  useSearchParams: () => new URLSearchParams(""),
  useRouter: () => ({ replace: vi.fn(), push, prefetch: vi.fn() }),
  usePathname: () => "/live/results",
}));

import ResultsPage, { generateMetadata } from "@/app/live/results/page";
import GamePage from "@/app/live/games/[gameId]/page";
import { readRoundGames } from "@/lib/games/read";
import { resultsHref, resultsYears } from "@/lib/games/resultsParams";

const page = async (params: Record<string, string>) => render(await ResultsPage({ searchParams: Promise.resolve(params) }));

beforeEach(() => {
  push.mockReset();
  vi.stubGlobal("fetch", vi.fn());
});

afterEach(cleanup);

describe("results: Year selection", () => {
  it("defaults to the latest year with games (2026 until 2027 Round 1 is played)", async () => {
    await page({});
    expect(screen.getByRole("combobox", { name: "Year" })).toHaveValue("2026");
    expect([...screen.getByRole("combobox", { name: "Year" }).querySelectorAll("option")].map((o) => o.textContent)).toEqual(["2027", "2026"]);
    expect(screen.getByRole("heading", { level: 2, name: /Round 24 2026/ })).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Round" })).toHaveValue("24");
  });

  it("switches year through the address (?year=), and the round list follows it", async () => {
    await page({ year: "2026", round: "3" });
    expect(screen.getByRole("heading", { level: 2, name: /Round 3 2026/ })).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Round" }).querySelectorAll("option")).toHaveLength(25);
    expect(screen.getByRole("link", { name: "Next: Round 4" })).toHaveAttribute("href", "/live/results?year=2026&round=4");

    fireEvent.change(screen.getByRole("combobox", { name: "Year" }), { target: { value: "2027" } });
    expect(push).toHaveBeenCalledWith("/live/results?year=2027");
  });

  it("shows a plain 'No games yet' line for a year with no games, with no box and no round list", async () => {
    const { container } = await page({ year: "2027" });
    const line = screen.getByRole("status");
    expect(line).toHaveTextContent(/^No games yet$/);
    expect(line.className).not.toMatch(/border|bg-/);
    expect(container.innerHTML).not.toContain("sky-500");
    expect(screen.queryByRole("combobox", { name: "Round" })).toBeNull();
    expect(screen.getByRole("combobox", { name: "Year" })).toHaveValue("2027");
  });

  it("keeps older ?season= links and 404s for years not on the list", async () => {
    await page({ season: "2026", round: "10" });
    expect(screen.getByRole("heading", { level: 2, name: /Round 10 2026/ })).toBeInTheDocument();
    await expect(ResultsPage({ searchParams: Promise.resolve({ year: "2031" }) })).rejects.toMatchObject({ digest: expect.stringContaining("404") });
    await expect(ResultsPage({ searchParams: Promise.resolve({ year: "2027", round: "1" }) })).rejects.toMatchObject({ digest: expect.stringContaining("404") });
  });

  it("shares the year in its canonical address, and game pages link back with it", async () => {
    const meta = await generateMetadata({ searchParams: Promise.resolve({ year: "2026", round: "24" }) });
    expect(JSON.stringify(meta)).toContain("/live/results?year=2026&round=24");

    const game = readRoundGames(2026, 24)!.games[0];
    render(await GamePage({ params: Promise.resolve({ gameId: game.id }) }));
    expect(screen.getAllByRole("link").some((a) => a.getAttribute("href") === "/live/results?year=2026&round=24")).toBe(true);
  });

  it("builds addresses and the year list", () => {
    expect(resultsHref(2026)).toBe("/live/results?year=2026");
    expect(resultsHref(2026, 0)).toBe("/live/results?year=2026&round=0");
    expect(resultsYears(2027, [2026])).toEqual([2027, 2026]);
    expect(resultsYears(2026, [2026])).toEqual([2026]);
  });

  it("leaves data/2026 untouched", () => {
    expect(execSync("git status --porcelain -- data/2026", { encoding: "utf8" }).trim()).toBe("");
  });
});
