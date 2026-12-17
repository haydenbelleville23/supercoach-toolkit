import { describe, expect, it, vi } from "vitest";

// As of Round 10, so there are rounds played and rounds to project.
vi.hoisted(() => {
  vi.stubEnv("DEBUG_AS_OF_ROUND", "10");
});

import { CURRENT_COMPLETED_ROUND } from "@/data/season";
import { getTeamFixture } from "@/lib/fixtures";
import { buildPlayerRows } from "@/lib/projector/buildPlayerRows";
import { calculateScaledProjectionRows } from "@/lib/projector/calculateScaledProjectionRows";
import {
  comparisonRows,
  comparisonStorageKey,
  formatComparisonParam,
  parseComparisonParam,
  parseComparisonScore,
  parseProjectorView,
  projectorViewQuery,
} from "@/lib/projector/comparison";
import { getScaledRoundContexts } from "@/lib/projector/getScaledRoundContexts";
import { playerRepository } from "@/lib/repository/PlayerRepository";

const players = playerRepository.getAll();
const contexts = getScaledRoundContexts();
const regular = players.filter((p) => p.games >= 5).sort((a, b) => b.price - a.price);
const premium = regular[0];

describe("comparison scores", () => {
  it("accepts whole numbers 0 to 200 only", () => {
    expect(parseComparisonScore("0")).toBe(0);
    expect(parseComparisonScore("80")).toBe(80);
    expect(parseComparisonScore(" 200 ")).toBe(200);
    for (const bad of ["-1", "201", "abc", "8o", "80.5", "1e2", "", " ", "1000"]) {
      expect(parseComparisonScore(bad), bad).toBeNull();
    }
  });

  it("round-trips through the URL, keeping other params; Season projection drops them", () => {
    expect(parseComparisonParam("70,80,90")).toEqual(["70", "80", "90"]);
    expect(parseComparisonParam("70,,90")).toEqual(["70", "", "90"]);
    expect(parseComparisonParam("70")).toEqual(["70", "", ""]);
    expect(parseComparisonParam(null)).toBeNull();
    expect(formatComparisonParam(["60", "abc", "201"])).toBe("60,,");

    const query = projectorViewQuery(new URLSearchParams("p=123"), "comparison", ["60", "100", "150"]);
    const back = new URLSearchParams(query);
    expect(back.get("p")).toBe("123");
    expect(parseProjectorView(back.get("view"))).toBe("comparison");
    expect(parseComparisonParam(back.get("c"))).toEqual(["60", "100", "150"]);
    expect(projectorViewQuery(back, "season", ["60", "100", "150"])).toBe("?p=123");
    expect(parseProjectorView("nonsense")).toBe("season");
    expect(comparisonStorageKey(2027)).toBe("footynomics.projector-comparison.2027");
  });
});

describe("comparison prices", () => {
  it("his own average every round gives the same path as Season projection with every round set to it", () => {
    const average = Math.round(premium.average);
    const edits = Object.fromEntries(
      buildPlayerRows(premium).filter((r) => r.round > CURRENT_COMPLETED_ROUND).map((r) => [r.round, average]),
    );
    const season = calculateScaledProjectionRows(buildPlayerRows(premium, "projected", edits, { matchup: true }), premium, contexts)
      .filter((r) => r.round > CURRENT_COMPLETED_ROUND);
    const compared = comparisonRows(premium, average, contexts);
    expect(compared.map((r) => [r.round, r.price])).toEqual(season.map((r) => [r.round, r.price]));
    expect(compared.length).toBeGreaterThan(5);
  });

  it("starts from the next round; rounds already played aren't in it", () => {
    const rows = comparisonRows(premium, 80, contexts);
    expect(rows[0].round).toBe(CURRENT_COMPLETED_ROUND + 1);
  });

  it("higher scores never give a lower price, and every round uses the typed score", () => {
    const [low, mid, high] = [70, 80, 90].map((s) => comparisonRows(premium, s, contexts));
    low.forEach((row, i) => {
      if (row.price === null) return;
      expect(mid[i].price!).toBeGreaterThanOrEqual(row.price);
      expect(high[i].price!).toBeGreaterThanOrEqual(mid[i].price!);
      if (row.played) expect([row.score, mid[i].score, high[i].score]).toEqual([70, 80, 90]);
      expect(row.matchupAdjustment ?? null).toBeNull();
    });
  });

  it("a bye round holds the price", () => {
    const withBye = regular.find((p) =>
      comparisonRows(p, 100, contexts).some((r, i, all) => i > 0 && !r.played && all[i - 1].played),
    )!;
    const rows = comparisonRows(withBye, 100, contexts);
    rows.forEach((row, i) => {
      if (i > 0 && !row.played) {
        expect(getTeamFixture(withBye.team, row.round)).toBeNull();
        expect(row.price).toBe(rows[i - 1].price);
      }
    });
  });

  it("doesn't change the Season projection or the shared round estimates", () => {
    const seasonBefore = calculateScaledProjectionRows(buildPlayerRows(premium), premium, contexts);
    const contextsBefore = [...contexts.values()].map((c) => [c.round, c.k]);
    comparisonRows(premium, 150, contexts);
    comparisonRows(premium, 0, contexts);
    expect(calculateScaledProjectionRows(buildPlayerRows(premium), premium, contexts)).toEqual(seasonBefore);
    expect([...getScaledRoundContexts().values()].map((c) => [c.round, c.k])).toEqual(contextsBefore);
  });
});
