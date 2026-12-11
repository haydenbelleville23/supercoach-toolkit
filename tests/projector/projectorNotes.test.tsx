// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";

import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  vi.stubEnv("DEBUG_AS_OF_ROUND", "10");
});

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams("player=210"),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => "/projector",
}));

import ProjectorPage from "@/app/projector/page";
import LastSeasonTag from "@/components/ui/LastSeasonTag";

const NOTE = "Future prices are estimates";

beforeEach(() => {
  window.localStorage.clear();
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 503 })));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Projector notes", () => {
  it("has no visible footnote about estimates: it's in the table title's info tooltip", async () => {
    render(<ProjectorPage />);
    await screen.findByRole("table");
    expect(screen.queryByText(new RegExp(NOTE))).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "About future prices" }));
    expect(screen.getByRole("tooltip")).toHaveTextContent(/Future prices are estimates from the scores above/);
  });

  it("explains last season's average in the Score column's tooltip", async () => {
    render(<ProjectorPage />);
    await screen.findByRole("table");
    fireEvent.click(screen.getByRole("button", { name: "About Score" }));
    expect(screen.getByRole("tooltip")).toHaveTextContent("Before Round 1 this uses last season's average.");
  });

  it("no other page repeats the note", () => {
    const files = (dir: string): string[] =>
      readdirSync(dir).flatMap((name) => {
        const full = path.join(dir, name);
        return statSync(full).isDirectory() ? files(full) : /\.tsx?$/.test(name) ? [full] : [];
      });
    const mentions = [...files("app"), ...files("components")].filter((file) =>
      readFileSync(file, "utf8").includes(NOTE),
    );
    expect(mentions.map((file) => file.replace(/\\/g, "/"))).toEqual(["components/projector/SeasonProjectionTable.tsx"]);
  });
});

describe('"based on last season"', () => {
  it("is screen-reader text only, never a visible label", () => {
    const { container } = render(<LastSeasonTag />);
    const tag = container.firstElementChild!;
    expect(tag).toHaveTextContent("based on last season");
    expect(tag.className.split(" ")).toContain("sr-only");
  });
});
