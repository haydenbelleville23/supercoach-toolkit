// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";

import { existsSync } from "node:fs";

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(""),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => "/",
}));

import ErrorPage from "@/app/error";
import NotFound from "@/app/not-found";
import { RECOVERY_LINKS } from "@/components/layout/ErrorScreen";
import { logErrorInDevelopment } from "@/lib/logError";

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const expectRecoveryLinks = () => {
  const nav = screen.getByRole("navigation", { name: "Go to" });
  for (const link of RECOVERY_LINKS) {
    expect(within(nav).getByRole("link", { name: link.label })).toHaveAttribute("href", link.href);
  }
  expect(RECOVERY_LINKS.map((l) => l.label)).toEqual(
    expect.arrayContaining(["Home", "Price Projector", "Cash Cows", "My Team", "Trade Planner", "Fixture Difficulty"]),
  );
};

describe("site error pages", () => {
  it("not found: the site header, a plain message and links to Home and the tools", () => {
    render(<NotFound />);
    expect(screen.getByRole("heading", { level: 1, name: "Page not found" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Footynomics home" })).toBeInTheDocument();
    expectRecoveryLinks();
  });

  it("error: Try again calls reset, and no technical details are shown", () => {
    const reset = vi.fn();
    const error = Object.assign(new Error("TypeError: secret internal detail at foo.ts:12"), { digest: "abc123" });
    render(<ErrorPage error={error} reset={reset} />);

    expect(screen.getByRole("heading", { level: 1, name: "Something went wrong" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(reset).toHaveBeenCalledTimes(1);
    expect(document.body.textContent).not.toMatch(/secret internal detail|foo\.ts|abc123|TypeError/);
    expectRecoveryLinks();
  });

  it("logs to the console only in development", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubEnv("NODE_ENV", "production");
    logErrorInDevelopment(new Error("x"));
    expect(spy).not.toHaveBeenCalled();
    vi.stubEnv("NODE_ENV", "development");
    logErrorInDevelopment(new Error("x"));
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it("covers every route: root error, global error and not-found, and keeps /live's own not-found", () => {
    for (const file of ["app/error.tsx", "app/global-error.tsx", "app/not-found.tsx", "app/live/not-found.tsx"]) {
      expect(existsSync(file)).toBe(true);
    }
  });
});
