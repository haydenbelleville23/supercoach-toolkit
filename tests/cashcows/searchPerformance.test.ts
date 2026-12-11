import { writeFileSync } from "node:fs";

import { describe, expect, it, vi } from "vitest";

// Mid-season (as of Round 10), when Cash Cows has a full table.
vi.hoisted(() => {
  vi.stubEnv("DEBUG_AS_OF_ROUND", "10");
});

import { calculateCashCowRows } from "@/lib/cashcows";
import { getPlayers } from "@/lib/players";
import { getScaledRoundContexts } from "@/lib/projector/getScaledRoundContexts";
import { sortRows } from "@/lib/table/sortRows";

type Row = ReturnType<typeof calculateCashCowRows>[number];

/** What one keystroke in the search box does: filter by name, then sort (peak gain). */
function filterAndSort(rows: Row[], search: string) {
  const query = search.trim().toLowerCase();
  const matched = rows.filter((row) => query === "" || row.player.name.toLowerCase().includes(query));
  return sortRows(matched, (row) => row.toppedOutGain, "desc");
}

const KEYSTROKES = ["c", "co", "cod", "cody", "cody ", "cody w", "cody we", "cody wei", "cody weig", "cody weigh"];

function timePerKeystroke(work: (search: string) => unknown): number {
  for (const search of KEYSTROKES.slice(0, 3)) work(search); // warm up
  const start = performance.now();
  for (const search of KEYSTROKES) work(search);
  return (performance.now() - start) / KEYSTROKES.length;
}

describe("Cash Cows search performance", () => {
  it("filters the precomputed projections instead of projecting every player on each keystroke", () => {
    const players = getPlayers();
    const contexts = getScaledRoundContexts();
    const project = () => calculateCashCowRows(players, "projected", {}, contexts, { matchup: true });

    // Before: the old single memo re-projected every player for each keystroke.
    const before = timePerKeystroke((search) => filterAndSort(project(), search));

    // After: projections computed once (their own memo); a keystroke only filters and sorts.
    const rows = project();
    const after = timePerKeystroke((search) => filterAndSort(rows, search));

    const report = `Cash Cows, per keystroke (${players.length} players, ${rows.length} rows): before ${before.toFixed(2)} ms, after ${after.toFixed(2)} ms (${(before / after).toFixed(0)}x faster)`;
    if (process.env.BENCH_OUT) writeFileSync(process.env.BENCH_OUT, `${report}\n`);

    expect(rows.length).toBeGreaterThan(500);
    expect(after * 5).toBeLessThan(before);
  });
});
