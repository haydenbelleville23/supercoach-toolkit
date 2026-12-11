// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Mid-season (as of Round 10), so Cash Cows has a table.
vi.hoisted(() => {
  vi.stubEnv("DEBUG_AS_OF_ROUND", "10");
});

const state = vi.hoisted(() => ({ noPlayers: false }));

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(""),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => "/cash-cows",
}));

// "Players not loaded": the projection gives no rows at all.
vi.mock("@/lib/cashcows", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/cashcows")>();
  return {
    ...original,
    calculateCashCowRows: (...args: Parameters<typeof original.calculateCashCowRows>) =>
      state.noPlayers ? [] : original.calculateCashCowRows(...args),
  };
});

import CashCowsPage from "@/app/cash-cows/page";

beforeEach(() => {
  window.localStorage.clear();
  state.noPlayers = false;
  vi.stubGlobal("fetch", vi.fn());
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Cash Cows empty states", () => {
  it("no matches: the filter hint and a Clear filters button that clears them", () => {
    render(<CashCowsPage />);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "zzzz no such player" } });

    expect(screen.getByText("No players match these filters.")).toBeInTheDocument();
    expect(screen.getByText(/aren't listed unless you search for them by name/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(screen.queryByText("No players match these filters.")).toBeNull();
  });

  it("no players loaded: says so, with no filter hint", () => {
    state.noPlayers = true;
    render(<CashCowsPage />);
    expect(screen.getByText("2026 players aren't loaded yet.")).toBeInTheDocument();
    expect(screen.queryByText("No players match these filters.")).toBeNull();
    expect(screen.queryByRole("button", { name: "Clear filters" })).toBeNull();
  });
});
