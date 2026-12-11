// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import PreviousSeasonTeamCard from "@/components/planner/PreviousSeasonTeamCard";
import { myTeamKey, readTeamForSeason } from "@/lib/planner/useMyTeam";

function team(season: number, players = 3) {
  return {
    version: 1,
    season,
    asOfRound: 24,
    players: Array.from({ length: players }, (_, i) => ({ id: i + 1, pin: null })),
    cashInBank: 0,
    tradesRemaining: 0,
    boostsRemaining: 0,
    plans: [],
    activePlanId: null,
    updatedAt: "2026-09-01T00:00:00Z",
  };
}

beforeEach(() => window.localStorage.clear());
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("last season's team on My Team", () => {
  it("reads the 2026 team from its old key, and later seasons from suffixed keys", () => {
    window.localStorage.setItem("footynomics.my-team.v1", JSON.stringify(team(2026)));
    window.localStorage.setItem("footynomics.my-team.v1.2027", JSON.stringify(team(2027)));
    expect(myTeamKey(2026)).toBe("footynomics.my-team.v1");
    expect(readTeamForSeason(2026)?.season).toBe(2026);
    expect(readTeamForSeason(2027)?.season).toBe(2027);
    expect(readTeamForSeason(2025)).toBeNull();
    window.localStorage.setItem("footynomics.my-team.v1.2028", "not json");
    expect(readTeamForSeason(2028)).toBeNull();
  });

  it("shows the 2026 team in the 2027 season, with a download that reuses the export", async () => {
    window.localStorage.setItem("footynomics.my-team.v1", JSON.stringify(team(2026, 31)));
    const createObjectURL = vi.fn((blob: Blob) => (blob ? "blob:team" : ""));
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() }));
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    render(<PreviousSeasonTeamCard season={2027} />);

    expect(await screen.findByRole("heading", { name: "Your 2026 team is saved on this device" })).toBeInTheDocument();
    expect(screen.getByText(/31 players and 0 plans/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Download 2026 team" }));
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(click).toHaveBeenCalledTimes(1);
    const blob = createObjectURL.mock.calls[0][0];
    expect(JSON.parse(await blob.text())).toMatchObject({ season: 2026, version: 1, watchlist: [] });
  });

  it("reads footynomics.my-team.v1.2027 in 2028", async () => {
    window.localStorage.setItem("footynomics.my-team.v1.2027", JSON.stringify(team(2027)));
    render(<PreviousSeasonTeamCard season={2028} />);
    expect(await screen.findByRole("button", { name: "Download 2027 team" })).toBeInTheDocument();
  });

  it("is hidden when there's no team for last season, or the season hasn't changed", async () => {
    // 2026 shown: last season is 2025, and nothing is saved for it.
    window.localStorage.setItem("footynomics.my-team.v1", JSON.stringify(team(2026)));
    const { container } = render(<PreviousSeasonTeamCard season={2026} />);
    await waitFor(() => expect(container).toBeEmptyDOMElement());

    cleanup();
    window.localStorage.clear();
    const empty = render(<PreviousSeasonTeamCard season={2027} />);
    await waitFor(() => expect(empty.container).toBeEmptyDOMElement());
  });
});
