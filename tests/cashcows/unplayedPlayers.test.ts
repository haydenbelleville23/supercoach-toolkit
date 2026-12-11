import { describe, expect, it, vi } from "vitest";

// Mid-season (as of Round 10).
vi.hoisted(() => {
  vi.stubEnv("DEBUG_AS_OF_ROUND", "10");
});

import { calculateCashCowRows } from "@/lib/cashcows";
import { getPlayers } from "@/lib/players";
import { getScaledRoundContexts } from "@/lib/projector/getScaledRoundContexts";

describe("Cash Cows mid-season", () => {
  it("doesn't list players yet to play this season (only launch day does)", () => {
    const players = getPlayers();
    const unplayed = players.filter((p) => p.games === 0);
    expect(unplayed.length).toBeGreaterThan(0);

    const rows = calculateCashCowRows(players, "projected", {}, getScaledRoundContexts(), { matchup: true });
    const listed = new Set(rows.map((r) => r.player.id));
    expect(unplayed.filter((p) => listed.has(p.id))).toEqual([]);
    expect(rows.length).toBeGreaterThan(500);
  });
});
