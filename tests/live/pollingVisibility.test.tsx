// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";

import { act, cleanup, render, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(""),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => "/live",
}));

// A live round, so the Live page polls (as in liveStatusPage.test.tsx).
vi.mock("@/data/season", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/data/season")>()),
  CURRENT_COMPLETED_ROUND: 23,
}));

// useLiveRoundContext: always inside a game window.
vi.mock("@/lib/liveMatch/gameWindows", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/liveMatch/gameWindows")>()),
  getGameWindows: () => [],
  getLivePollingPlan: () => ({ inRound: true, inWindow: true, nextCheckAt: Date.now() + 30_000 }),
}));

import LivePage from "@/app/live/page";
import { useLiveRoundContext } from "@/lib/liveMatch/useLiveRoundContext";
import { isPageHidden } from "@/lib/liveMatch/pageVisibility";

const DORMANT = { updatedAt: null, status: "DORMANT", fixtures: [], players: [] };
let fetchMock: ReturnType<typeof vi.fn>;

function setVisibility(state: "visible" | "hidden") {
  Object.defineProperty(document, "visibilityState", { value: state, configurable: true });
  document.dispatchEvent(new Event("visibilitychange"));
}

const flush = () => act(async () => {
  await vi.advanceTimersByTimeAsync(0);
});

beforeEach(() => {
  vi.useFakeTimers();
  setVisibility("visible");
  fetchMock = vi.fn(async () => ({ ok: true, json: async () => DORMANT }));
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("live polling pauses in a background tab", () => {
  it("knows when the page is hidden", () => {
    setVisibility("hidden");
    expect(isPageHidden()).toBe(true);
    setVisibility("visible");
    expect(isPageHidden()).toBe(false);
  });

  it("Live page: no requests while hidden, one at once when visible again, then every 30 seconds", async () => {
    render(<LivePage />);
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await act(async () => setVisibility("hidden"));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(90_000);
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await act(async () => setVisibility("visible"));
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(2);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("Projector and Cash Cows (useLiveRoundContext): skips window polls while hidden, refreshes when visible", async () => {
    renderHook(() => useLiveRoundContext());
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await act(async () => setVisibility("hidden"));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(90_000);
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await act(async () => setVisibility("visible"));
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(2);

    // The window schedule carries on.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});
