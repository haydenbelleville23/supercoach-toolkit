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
import { SEASON_YEAR } from "@/data/season";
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

const box = (n: number) => screen.getByRole("textbox", { name: `Comparison ${n}: score each round` });
const table = () => screen.getByRole("table", { name: /Comparison/ });
/** Cell text of column n (1-3) for every body row. */
const column = (n: number) =>
  within(table())
    .getAllByRole("row")
    .slice(1)
    .map((row) => within(row).getAllByRole("cell")[n].textContent);
const openComparison = () => fireEvent.click(screen.getByRole("radio", { name: "Comparison" }));

describe("Projector view toggle", () => {
  it("Season projection by default; Comparison hides the prefill and Matchup controls, and they come back", () => {
    render(<ProjectorToolFromUrl />);
    expect(screen.getByRole("radio", { name: "Season projection" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("radiogroup", { name: "Prefill future scores with" })).toBeInTheDocument();
    expect(screen.getByRole("switch")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "About future prices" })).toBeInTheDocument();

    openComparison();
    expect(screen.queryByRole("radiogroup", { name: "Prefill future scores with" })).toBeNull();
    expect(screen.queryByRole("switch")).toBeNull();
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
  it("columns: Rd and three prices; a Now row with his current price in each", () => {
    url.search = "view=comparison";
    render(<ProjectorToolFromUrl />);
    const headers = within(table()).getAllByRole("columnheader");
    expect(headers).toHaveLength(4);
    expect(headers[0]).toHaveTextContent("Score each round");
    const now = within(table()).getAllByRole("row")[1];
    expect(now).toHaveTextContent("Now");
    expect(within(now).getAllByText(formatMoney(firstPlayer.price))).toHaveLength(3);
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

  it("price text: green above his current price, red below", () => {
    url.search = "view=comparison&c=0,80,200";
    render(<ProjectorToolFromUrl />);
    const lastRow = within(table()).getAllByRole("row").at(-1)!;
    const cells = within(lastRow).getAllByRole("cell");
    expect(cells[1].className).toContain("text-red-400");
    expect(cells[3].className).toContain("text-emerald-400");
  });

  it("Enter closes the keyboard (blurs the box)", async () => {
    url.search = "view=comparison";
    render(<ProjectorToolFromUrl />);
    box(1).focus();
    fireEvent.keyDown(box(1), { key: "Enter" });
    await new Promise((r) => setTimeout(r, 5));
    expect(document.activeElement).not.toBe(box(1));
  });

  it("doesn't change the Season projection, and saves nothing but the comparison scores", () => {
    render(<ProjectorToolFromUrl />);
    const seasonTable = () => screen.getByRole("table", { name: "Season projection by round" }).textContent;
    const before = seasonTable();
    openComparison();
    fireEvent.change(box(1), { target: { value: "150" } });
    fireEvent.change(box(3), { target: { value: "5" } });
    fireEvent.click(screen.getByRole("radio", { name: "Season projection" }));
    expect(seasonTable()).toBe(before);
    expect(Object.keys(window.localStorage)).toEqual([comparisonStorageKey(SEASON_YEAR)]);
  });
});
