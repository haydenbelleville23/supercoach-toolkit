// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// As of Round 10, so the Projector has future rounds.
vi.hoisted(() => {
  vi.stubEnv("DEBUG_AS_OF_ROUND", "10");
});

const url = vi.hoisted(() => ({ search: "" }));

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(url.search),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => "/projector",
}));

import ProjectorToolFromUrl from "@/components/projector/ProjectorTool";
import { CURRENT_COMPLETED_ROUND, SEASON_YEAR } from "@/data/season";
import { formatMoney } from "@/lib/format";
import { comparisonRows, comparisonStorageKey } from "@/lib/projector/comparison";
import { playerRepository } from "@/lib/repository/PlayerRepository";

import { setViewportWidth } from "../helpers/viewport";

const firstPlayer = playerRepository.getAll()[0];

beforeEach(() => {
  window.localStorage.clear();
  url.search = "";
  window.history.replaceState(null, "", "/projector");
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 503 })));
  setViewportWidth(1024);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** A price cell's full-style text (Comparison renders a short and a full one). */
const priceText = (cell: HTMLElement) =>
  cell.querySelector("[data-price-format=full]")?.textContent ?? cell.textContent;
const box = (n: number) => screen.getByRole("textbox", { name: `Comparison ${n}: score each round` });
const table = () => screen.getByRole("table", { name: /Comparison/ });
const bodyRows = (t: HTMLElement) => within(t).getAllByRole("row").slice(1);
/** Comparison column n (1-3), full prices, every body row. */
const column = (n: number) => bodyRows(table()).map((row) => priceText(within(row).getAllByRole("cell")[n + 2]));
/** Rounds, scores and prices of a table's future rounds (Rd, Score, Price). */
const baseline = (t: HTMLElement) =>
  bodyRows(t)
    .filter((row) => /^R\d+/.test(row.textContent ?? ""))
    .map((row) => {
      const cells = within(row).getAllByRole("cell");
      const input = cells[1].querySelector("input");
      return [cells[0].textContent!.match(/^R\d+/)![0], input ? input.value : cells[1].textContent, priceText(cells[2])];
    })
    .filter(([round]) => Number(round.slice(1)) > CURRENT_COMPLETED_ROUND);
const seasonTable = () => screen.getByRole("table", { name: "Season projection by round" });
const openSeason = () => fireEvent.click(screen.getByRole("radio", { name: "Season projection" }));
const MODES = ["Projected", "Season Avg", "3RA", "5RA"];
const pickMode = (title: string) => fireEvent.click(screen.getByRole("radio", { name: title }));
const matchup = () => screen.getByRole("switch");
const openComparison = () => fireEvent.click(screen.getByRole("radio", { name: "Comparison" }));

describe("Projector view toggle", () => {
  it("Season projection by default; both views have the prefill and Matchup controls", () => {
    render(<ProjectorToolFromUrl />);
    expect(screen.getByRole("radio", { name: "Season projection" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("radiogroup", { name: "Prefill future scores with" })).toBeInTheDocument();
    expect(screen.getByRole("switch")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "About future prices" })).toBeInTheDocument();

    openComparison();
    expect(screen.getByRole("radiogroup", { name: "Prefill future scores with" })).toBeInTheDocument();
    expect(screen.getByRole("switch")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "About the comparison" })).toBeInTheDocument();
    // The picker and the chips stay.
    expect(screen.getByRole("combobox", { name: /Search player/ })).toBeInTheDocument();
    expect(window.location.search).toBe("?view=comparison&c=70%2C80%2C90");

    fireEvent.click(screen.getByRole("radio", { name: "Season projection" }));
    expect(screen.getByRole("radiogroup", { name: "Prefill future scores with" })).toBeInTheDocument();
    expect(screen.getByRole("switch")).toBeInTheDocument();
    expect(window.location.search).toBe("");
  });

  it("opens from a shared link (?view=comparison&c=) and remembers the last scores per season", () => {
    url.search = "view=comparison&c=60,100,150";
    render(<ProjectorToolFromUrl />);
    expect([box(1), box(2), box(3)].map((b) => (b as HTMLInputElement).value)).toEqual(["60", "100", "150"]);
    fireEvent.change(box(2), { target: { value: "95" } });
    expect(window.localStorage.getItem(comparisonStorageKey(SEASON_YEAR))).toBe("60,95,150");
    expect(new URLSearchParams(window.location.search).get("c")).toBe("60,95,150");
    cleanup();

    // No scores in the link: this browser's last ones.
    url.search = "view=comparison";
    render(<ProjectorToolFromUrl />);
    expect((box(2) as HTMLInputElement).value).toBe("95");
  });

  it("defaults to 70, 80, 90", () => {
    url.search = "view=comparison";
    render(<ProjectorToolFromUrl />);
    expect([box(1), box(2), box(3)].map((b) => (b as HTMLInputElement).value)).toEqual(["70", "80", "90"]);
  });
});

describe("Comparison table", () => {
  it("columns: Rd, Score, Price and three prices; a Now row with his current price", () => {
    url.search = "view=comparison";
    render(<ProjectorToolFromUrl />);
    const headers = within(table()).getAllByRole("columnheader");
    expect(headers).toHaveLength(6);
    expect(headers[0]).toHaveTextContent("Rd");
    expect(headers[1]).toHaveTextContent("Score");
    expect(headers[2]).toHaveTextContent("Price");
    const now = within(table()).getAllByRole("row")[1];
    expect(now).toHaveTextContent(/^Now/);
    const nowCells = within(now).getAllByRole("cell");
    expect(nowCells.slice(2).map(priceText)).toEqual(Array(4).fill(formatMoney(firstPlayer.price)));
    // Each round: the price from the comparison path for that score.
    const expected = comparisonRows(firstPlayer, 80).map((r) => formatMoney(r.price!));
    expect(column(2).slice(1)).toEqual(expected);
  });

  it("typing changes that column only; clearing or an invalid value blanks it only, with a red outline", () => {
    url.search = "view=comparison";
    render(<ProjectorToolFromUrl />);
    const [first, third] = [column(1), column(3)];

    fireEvent.change(box(2), { target: { value: "120" } });
    expect(column(2).slice(1)).toEqual(comparisonRows(firstPlayer, 120).map((r) => formatMoney(r.price!)));
    expect(column(1)).toEqual(first);
    expect(column(3)).toEqual(third);

    for (const bad of ["", "-1", "201", "abc", "80.5"]) {
      fireEvent.change(box(2), { target: { value: bad } });
      expect(column(2).every((t) => t === "-"), bad).toBe(true);
      expect(box(2)).toHaveAttribute("aria-invalid", "true");
      expect(box(2).className).toContain("border-red-500");
      expect(column(1)).toEqual(first);
      expect(column(3)).toEqual(third);
    }
    fireEvent.change(box(2), { target: { value: "80" } });
    expect(box(2)).toHaveAttribute("aria-invalid", "false");
  });

  it("price text: each price against the row above in its column (R1 against Now)", () => {
    url.search = "view=comparison&c=0,80,200";
    render(<ProjectorToolFromUrl />);
    const rows = bodyRows(table());
    const price = (tr: HTMLElement, i: number) => Number(priceText(within(tr).getAllByRole("cell")[i])!.replace(/[$,]/g, ""));
    for (let r = 1; r < rows.length; r++) {
      for (const i of [2, 3, 4, 5]) {
        const [now, before] = [price(rows[r], i), price(rows[r - 1], i)];
        const tone = now > before ? "text-emerald-400" : now < before ? "text-red-400" : "text-slate-200";
        expect(within(rows[r]).getAllByRole("cell")[i].className.split(" "), `row ${r}, column ${i}`).toContain(tone);
      }
    }
    // Scoring 0 every round his price falls; 200, it rises.
    const classes = (i: number) => rows.map((tr) => within(tr).getAllByRole("cell")[i].className).join(" ");
    expect(classes(3)).toContain("text-red-400");
    expect(classes(3)).not.toContain("text-emerald-400");
    expect(classes(5)).toContain("text-emerald-400");
    expect(classes(5)).not.toContain("text-red-400");
  });

  it("Enter closes the keyboard (blurs the box)", async () => {
    url.search = "view=comparison";
    render(<ProjectorToolFromUrl />);
    box(1).focus();
    fireEvent.keyDown(box(1), { key: "Enter" });
    await new Promise((r) => setTimeout(r, 5));
    expect(document.activeElement).not.toBe(box(1));
  });

  it("the comparison scores don't change the Season projection, and save nothing but themselves", () => {
    render(<ProjectorToolFromUrl />);
    const before = seasonTable().textContent;
    openComparison();
    fireEvent.change(box(1), { target: { value: "150" } });
    fireEvent.change(box(3), { target: { value: "5" } });
    openSeason();
    expect(seasonTable().textContent).toBe(before);
    expect(Object.keys(window.localStorage)).toEqual([comparisonStorageKey(SEASON_YEAR)]);
  });
});

describe("the baseline Score and Price", () => {
  it("equal the Season projection's in every mode, with and without the matchup adjustment", () => {
    render(<ProjectorToolFromUrl />);
    for (const on of [true, false]) {
      if ((matchup().getAttribute("aria-checked") === "true") !== on) fireEvent.click(matchup());
      for (const mode of MODES) {
        openSeason();
        pickMode(mode);
        const season = baseline(seasonTable());
        expect(season.length, mode).toBeGreaterThan(5);
        openComparison();
        expect(baseline(table()), `${mode}, matchup ${on}`).toEqual(season);
      }
    }
  });

  it("switching the mode in Comparison changes the baseline only, never the three columns", () => {
    url.search = "view=comparison";
    render(<ProjectorToolFromUrl />);
    const columns = () => [column(1), column(2), column(3)];
    const before = columns();
    const seen = new Set<string>();
    for (const mode of MODES) {
      pickMode(mode);
      seen.add(JSON.stringify(baseline(table())));
      expect(columns(), mode).toEqual(before);
    }
    expect(seen.size).toBeGreaterThan(1);
    fireEvent.click(matchup());
    expect(columns()).toEqual(before);
  });

  it("editing a score changes the baseline price path, not the three columns, and shows in Season projection", () => {
    url.search = "view=comparison";
    render(<ProjectorToolFromUrl />);
    const columns = [column(1), column(2), column(3)];
    const before = baseline(table());
    const [round] = before[0];
    const input = screen.getByRole("textbox", { name: new RegExp(`^Round ${round.slice(1)} score`) });
    fireEvent.change(input, { target: { value: "200" } });
    expect(input).toHaveAccessibleName(`Round ${round.slice(1)} score (edited)`);
    const after = baseline(table());
    expect(after[0][1]).toBe("200");
    expect(after[0][2]).not.toBe(before[0][2]);
    expect(after.at(-1)![2]).not.toBe(before.at(-1)![2]);
    expect([column(1), column(2), column(3)]).toEqual(columns);
    openSeason();
    expect(baseline(seasonTable())).toEqual(after);
  });

  it("the mode and Matchup settings carry between the two views", () => {
    render(<ProjectorToolFromUrl />);
    expect(matchup()).toHaveAttribute("aria-checked", "true");
    openComparison();
    pickMode("3RA");
    fireEvent.click(matchup());
    openSeason();
    expect(screen.getByRole("radio", { name: "3RA" })).toHaveAttribute("aria-checked", "true");
    expect(matchup()).toHaveAttribute("aria-checked", "false");
    pickMode("5RA");
    fireEvent.click(matchup());
    openComparison();
    expect(screen.getByRole("radio", { name: "5RA" })).toHaveAttribute("aria-checked", "true");
    expect(matchup()).toHaveAttribute("aria-checked", "true");
  });
});

describe("Comparison on a phone", () => {
  it("prices: the short style below 420px, the full one from 420px", () => {
    url.search = "view=comparison";
    render(<ProjectorToolFromUrl />);
    const row = bodyRows(table())[1];
    for (const cell of within(row).getAllByRole("cell").slice(2)) {
      const short = cell.querySelector("[data-price-format=short]")!;
      const full = cell.querySelector("[data-price-format=full]")!;
      expect(short.className.split(" ")).toEqual(["min-[420px]:hidden"]);
      expect(full.className.split(" ")).toEqual(["hidden", "min-[420px]:inline"]);
      expect(short.textContent).toMatch(/^\$\d+(\.\d)?k$/);
      expect(full.textContent).toMatch(/^\$\d{2,3},\d{3}$/);
    }
    // Season projection keeps its full prices.
    openSeason();
    expect(seasonTable().querySelector("[data-price-format]")).toBeNull();
  });

  it("six columns fit a 360px screen: their phone widths add up to no more than the table's room", () => {
    url.search = "view=comparison";
    render(<ProjectorToolFromUrl />);
    const cols = [...table().querySelectorAll("col")];
    expect(cols).toHaveLength(6);
    const total = cols.reduce((sum, col) => sum + parseFloat(col.style.getPropertyValue("--dt-col")), 0);
    // 360px less the page's 16px padding each side and the box's 1px borders.
    expect(total).toBeLessThanOrEqual(360 - 32 - 2);
    expect(table().style.getPropertyValue("--dt-w")).toBe(`${total}px`);
  });

  it("below 380px the Rd cell drops the opponent (a bye still shows)", () => {
    url.search = "view=comparison";
    render(<ProjectorToolFromUrl />);
    const opponent = [...table().querySelectorAll("td div")].find((d) => /\((H|A)\)/.test(d.textContent ?? ""))!;
    expect(opponent.className).toContain("hidden whitespace-normal min-[380px]:block");
  });
});
