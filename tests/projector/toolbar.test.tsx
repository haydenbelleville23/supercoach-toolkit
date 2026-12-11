// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// As of Round 10, so the Projector has future rounds.
vi.hoisted(() => {
  vi.stubEnv("DEBUG_AS_OF_ROUND", "10");
});

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(""),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => "/projector",
}));

import ProjectorToolFromUrl from "@/components/projector/ProjectorTool";

import { setViewportWidth } from "../helpers/viewport";

beforeEach(() => {
  window.localStorage.clear();
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 503 })));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("the Projector toolbar renders each control once", () => {
  it.each([320, 375, 639])("at %ipx: one search input, one mode select, one Matchup switch", (width) => {
    setViewportWidth(width);
    render(<ProjectorToolFromUrl />);

    expect(screen.getAllByRole("switch")).toHaveLength(1);
    expect(screen.getAllByRole("combobox", { name: /Search player/ })).toHaveLength(1);
    // Phones: the native select, no segmented control.
    expect(screen.getAllByRole("combobox", { name: "Prefill future scores with" })).toHaveLength(1);
    expect(screen.queryByRole("radiogroup", { name: "Prefill future scores with" })).toBeNull();
  });

  it.each([640, 1024, 1280])("at %ipx: one search input, one segmented control, one Matchup switch", (width) => {
    setViewportWidth(width);
    render(<ProjectorToolFromUrl />);

    expect(screen.getAllByRole("switch")).toHaveLength(1);
    expect(screen.getAllByRole("combobox", { name: /Search player/ })).toHaveLength(1);
    expect(screen.getAllByRole("radiogroup", { name: "Prefill future scores with" })).toHaveLength(1);
    expect(screen.queryByRole("combobox", { name: "Prefill future scores with" })).toBeNull();
  });

  it("puts the search on its own full-width row on phones, then the mode and the switch", () => {
    setViewportWidth(375);
    render(<ProjectorToolFromUrl />);
    const search = screen.getByRole("combobox", { name: /Search player/ });
    const toolbar = search.closest("div.flex-wrap")!;
    const searchCell = toolbar.firstElementChild!;

    expect(searchCell).toContainElement(search);
    expect(searchCell).toHaveClass("w-full", "sm:w-auto", "sm:flex-1");
    expect(toolbar).toContainElement(screen.getByRole("switch"));
    // No control is hidden with a CSS class.
    for (const control of [screen.getByRole("switch"), searchCell]) {
      expect(control.className).not.toMatch(/(^|\s)(hidden|sm:hidden)(\s|$)/);
    }
  });
});
