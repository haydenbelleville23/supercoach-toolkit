// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";

import { readFileSync } from "node:fs";

import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import DataTable, { type DataTableColumn } from "@/components/ui/DataTable";
import { fitTopOffset, MIN_TABLE_HEIGHT, TABLE_GAP } from "@/lib/ui/fitToViewport";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

type Row = { id: number; name: string };
const columns: DataTableColumn<Row>[] = [
  { id: "name", header: "Name", width: 200, cell: (r) => r.name },
  { id: "id", header: "Id", width: 900, cell: (r) => r.id },
];
const rows = (n: number): Row[] => Array.from({ length: n }, (_, i) => ({ id: i, name: `Player ${i}` }));

describe("fitTopOffset", () => {
  it("sizes the box from its own top offset when at least 320px fit above the fold", () => {
    // 1280x800, box at 288px: 800 - 288 - 12 = 500px of table.
    expect(fitTopOffset({ viewportHeight: 800, boxTop: 288 })).toBe(288);
    // Exactly the minimum.
    expect(fitTopOffset({ viewportHeight: 800, boxTop: 800 - TABLE_GAP - MIN_TABLE_HEIGHT })).toBe(468);
  });

  it("falls back to the site header (scroll the page to the table) when less would fit", () => {
    expect(fitTopOffset({ viewportHeight: 800, boxTop: 469 })).toBeNull();
    // Live and the planner's Scores view start low on the page.
    expect(fitTopOffset({ viewportHeight: 800, boxTop: 879 })).toBeNull();
  });

  it("uses dvh with a vh fallback, the gap, the top offset and a 20rem (320px) floor in CSS", () => {
    const css = readFileSync("app/globals.css", "utf8").replace(/\r\n/g, "\n");
    const rule = css.slice(css.indexOf(".dt-viewport {"), css.indexOf("}", css.indexOf(".dt-viewport {")));
    expect(rule).toContain("max(20rem, calc(100vh - var(--dt-top, var(--site-header-h)) - var(--dt-gap)))");
    expect(rule).toContain("max(20rem, calc(100dvh - var(--dt-top, var(--site-header-h)) - var(--dt-gap)))");
    expect(rule.indexOf("100vh")).toBeLessThan(rule.indexOf("100dvh"));
    expect(MIN_TABLE_HEIGHT).toBe(320);
  });
});

describe("DataTable fitToViewport", () => {
  function renderAt(boxTop: number, innerHeight = 800) {
    vi.spyOn(window, "innerHeight", "get").mockReturnValue(innerHeight);
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      const top = this.dataset.testid === "data-table-box" ? boxTop : 0;
      return { top, bottom: top, left: 0, right: 0, width: 0, height: 0, x: 0, y: top, toJSON: () => ({}) } as DOMRect;
    });
    return render(<DataTable rows={rows(60)} columns={columns} rowKey={(r) => r.id} caption="Players" />);
  }

  it("sets the box's top offset when the table fits above the fold", () => {
    renderAt(288);
    expect(screen.getByTestId("data-table-box").style.getPropertyValue("--dt-top")).toBe("288px");
  });

  it("leaves it unset (site header fallback) for a table low on the page", () => {
    renderAt(700);
    expect(screen.getByTestId("data-table-box").style.getPropertyValue("--dt-top")).toBe("");
  });

  it("measures again on window resize and orientation change", () => {
    renderAt(288);
    const box = screen.getByTestId("data-table-box");
    vi.spyOn(window, "innerHeight", "get").mockReturnValue(500);
    act(() => {
      window.dispatchEvent(new Event("resize"));
    });
    // 500 - 288 - 12 < 320: falls back.
    expect(box.style.getPropertyValue("--dt-top")).toBe("");
    vi.spyOn(window, "innerHeight", "get").mockReturnValue(900);
    act(() => {
      window.dispatchEvent(new Event("orientationchange"));
    });
    expect(box.style.getPropertyValue("--dt-top")).toBe("288px");
  });

  it("loading more rows doesn't change the box's size rule", () => {
    const { rerender } = renderAt(288);
    const box = screen.getByTestId("data-table-box");
    const before = [box.className, box.style.getPropertyValue("--dt-top")];
    rerender(<DataTable rows={rows(120)} columns={columns} rowKey={(r) => r.id} caption="Players" />);
    expect([box.className, box.style.getPropertyValue("--dt-top")]).toEqual(before);
    expect(box.querySelectorAll("tbody tr")).toHaveLength(120);
  });

  it("is a focusable, labelled region (keyboard scrolling) and the only scroller", () => {
    renderAt(288);
    const box = screen.getByRole("region", { name: "Players" });
    expect(box).toHaveAttribute("tabindex", "0");
    expect(box.className).toContain("overflow-auto");
    // Absolutely positioned content (sr-only text) stays inside it.
    expect(box.className.split(" ")).toContain("relative");
    expect(box.className).toContain("focus-visible:ring-2");
  });

  it("fades the right edge while there are more columns to the right", () => {
    const scrollWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "scrollWidth");
    const clientWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientWidth");
    Object.defineProperty(HTMLElement.prototype, "scrollWidth", { configurable: true, get: () => 1100 });
    Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get: () => 400 });
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(private callback: () => void) {}
        observe() {
          this.callback();
        }
        disconnect() {}
      },
    );
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        observe() {}
        disconnect() {}
      },
    );
    try {
      renderAt(288);
      const fade = screen.getByTestId("data-table-more-right");
      expect(fade.className).toContain("opacity-100");
      const box = screen.getByTestId("data-table-box");
      act(() => {
        box.scrollLeft = 700;
        box.dispatchEvent(new Event("scroll"));
      });
      expect(fade.className).toContain("opacity-0");
    } finally {
      if (scrollWidth) Object.defineProperty(HTMLElement.prototype, "scrollWidth", scrollWidth);
      if (clientWidth) Object.defineProperty(HTMLElement.prototype, "clientWidth", clientWidth);
      vi.unstubAllGlobals();
    }
  });
});
