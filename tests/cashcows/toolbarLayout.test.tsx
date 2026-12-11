// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  vi.stubEnv("DEBUG_AS_OF_ROUND", "10");
});

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(""),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => "/cash-cows",
}));

import CashCowsPage from "@/app/cash-cows/page";

afterEach(cleanup);

describe("Cash Cows toolbar", () => {
  it("never squeezes the search: a 10rem minimum on phones, so the next group wraps instead (the 414px overlap)", () => {
    vi.stubGlobal("fetch", vi.fn());
    render(<CashCowsPage />);
    const label = screen.getByRole("searchbox").closest("label")!;
    expect(label).toHaveClass("min-w-40", "basis-40", "flex-1", "sm:min-w-0", "sm:flex-none", "sm:basis-auto");
    expect(label.parentElement).toHaveClass("flex-wrap");
    vi.unstubAllGlobals();
  });
});
