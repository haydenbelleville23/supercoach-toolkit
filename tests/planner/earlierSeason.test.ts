import { readFileSync } from "node:fs";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { describe, expect, it, vi } from "vitest";

/**
 * A returning player with no games last season but games the season
 * before projects that plain average until he plays (not the debutant
 * line, not shrunk). The 2027 preseason on the real 2027 players.
 */
vi.hoisted(() => {
  vi.stubEnv("DEBUG_SEASON", "2027");
  vi.stubEnv("PLAYERS_DATA_SEASON", "2027");
});

vi.mock("@/data/2026/fixtures-raw.json", async () => {
  const { readFileSync } = await import("node:fs");
  return { default: JSON.parse(readFileSync("data/2027/fixtures-raw.json", "utf8")) };
});

vi.mock("@/data/2026/players-normalised.json", async () => {
  const { readFileSync } = await import("node:fs");
  return { default: JSON.parse(readFileSync("data/2027/players-normalised.json", "utf8")) };
});

import { createPlanProjector } from "@/components/planner/plannerData";
import LastSeasonTag from "@/components/ui/LastSeasonTag";
import { calculateCashCowRow } from "@/lib/cashcows/calculateCashCowRows";
import { buildEarlierSeasonFile } from "@/lib/planner/earlierSeason";
import { EARLIER_SEASON_FILES, earlierSeasonAverage } from "@/lib/planner/earlierSeasonFiles";
import { debutantProjection, isPreDebutRookie, LAST_SEASON_LABEL, priorSeasonLabel, projectionBasis, projectScore } from "@/lib/planner/projectScore";
import { createEmptyTeam, createPlan } from "@/lib/planner/teamFile";
import { buildPlayerRows } from "@/lib/projector/buildPlayerRows";
import { getProjectedScore } from "@/lib/projector/getProjectedScore";
import { playerRepository } from "@/lib/repository/PlayerRepository";
import type { Player } from "@/types/player";

const read = (file: string) => JSON.parse(readFileSync(file, "utf8")) as Player[];
const byCd = (cd: string) => playerRepository.getAll().find((p) => p.championDataId === cd)!;

// 2025: 22 games at 110.86; none in 2026.
const BIG = "CD_I1009528";
// 2025: 1 game at 13; none in 2026.
const ONE_GAME = "CD_I1027011";

describe("the earlier-season file", () => {
  it("lists players with no games last season but games the season before", () => {
    const p = (cd: string, previousGames: number, previousAverage: number, games = 0) =>
      ({ championDataId: cd, previousGames, previousAverage, games }) as Player;
    const file = buildEarlierSeasonFile(
      2027,
      [p("A", 0, 0), p("B", 0, 0), p("C", 10, 70), p("D", 0, 0), p(null as never, 0, 0)],
      // Last season's records: previousGames/previousAverage are the season before.
      [p("A", 20, 90), p("B", 12, 60, 5), p("C", 15, 80), p("D", 0, 0)],
    );
    expect(file).toEqual({ season: 2027, fromSeason: 2025, players: { A: { games: 20, average: 90 } } });
  });

  it("the committed 2027 file is up to date with the data (npm run earlier-season)", () => {
    const built = buildEarlierSeasonFile(2027, read("data/2027/players-normalised.json"), read("data/2026/players-normalised.json"));
    expect(EARLIER_SEASON_FILES[2027]).toEqual(built);
    expect(Object.keys(built.players).length).toBe(26);
  });

  it("has nothing for 2026 (no 2024 data), so 2026 is unchanged", () => {
    expect(EARLIER_SEASON_FILES[2026]).toBeUndefined();
    const player = byCd(BIG);
    expect(earlierSeasonAverage(player, 2026)).toBeNull();
    expect(projectScore(player, 1, -1, { season: 2026 })).toBe(debutantProjection(player.price));
  });
});

describe("before he plays (2027 preseason)", () => {
  it("projects his plain 2025 average, not the debutant line or a shrunk one", () => {
    const big = byCd(BIG);
    expect(big.previousGames).toBe(0);
    expect(projectScore(big, 1, -1)).toBe(110.86);
    expect(projectScore(byCd(ONE_GAME), 1, -1)).toBe(13);
    expect(projectionBasis(big, -1)).toBe("lastSeason");
    expect(isPreDebutRookie(big, -1)).toBe(false);
  });

  it("on every page's shared path", () => {
    const big = byCd(BIG);
    expect(getProjectedScore({ player: big, round: 1, completedRound: -1, mode: "season-average" })).toBe(111);
    expect(getProjectedScore({ player: big, round: 1, completedRound: -1, mode: "projected", matchup: false })).toBe(111);

    // Like any player with a prior, the matchup adjustment applies.
    const rows = buildPlayerRows(big, "projected", {}, { matchup: true }).filter((r) => r.score !== null);
    expect(rows.some((r) => r.matchupAdjustment !== null && r.matchupAdjustment !== 0)).toBe(true);
    expect(rows.every((r) => r.score === Math.round(110.86 + (r.matchupAdjustment ?? 0)))).toBe(true);

    const cow = calculateCashCowRow(byCd(ONE_GAME), "season-average", {}, undefined, { matchup: false })!;
    expect(cow.projectedRounds.every((r) => r.score === 13)).toBe(true);

    const team = { ...createEmptyTeam(2027, -1), players: [{ id: big.id, pin: null }] };
    const path = createPlanProjector(createPlan("Test"), team, false)
      .getPath(big.id)
      .filter((r) => !r.onBye);
    expect(path.slice(0, 5).every((r) => r.score === 110.86)).toBe(true);
  });

  it("true debutants (no 2025 games either) stay on the debutant line", () => {
    const debutant = playerRepository
      .getAll()
      .find((p) => p.championDataId && isPreDebutRookie(p, -1) && earlierSeasonAverage(p, 2027) === null)!;
    expect(projectScore(debutant, 1, -1)).toBe(debutantProjection(debutant.price));
  });
});

describe("after his first games in 2027", () => {
  const withGames = (scores: number[]): Player => {
    const big = byCd(BIG);
    return {
      ...big,
      games: scores.length,
      history: scores.map((score, i) => ({ round: i + 1, score, price: big.price, priceChange: 0, games: 1, opponent: "COL", homeAway: "H" })),
    } as Player;
  };

  it("blends with the 2025 average by games played, as for any returning player", () => {
    expect(projectScore(withGames([60]), 2, 1)).toBeCloseTo((1 / 3) * 60 + (2 / 3) * 110.86, 9);
    expect(projectionBasis(withGames([60]), 1)).toBe("blend");
    expect(projectScore(withGames([60, 90, 120]), 4, 3)).toBe(90);
  });
});

describe("the tag on his projected scores", () => {
  it("says \"based on 2025\" for him and \"based on last season\" for a player who played in 2026", () => {
    const big = byCd(BIG);
    const returning = playerRepository.getAll().find((p) => p.previousGames > 0 && p.previousAverage > 0)!;
    expect(priorSeasonLabel(big)).toBe("based on 2025");
    expect(priorSeasonLabel(returning)).toBe(LAST_SEASON_LABEL);
    expect(LAST_SEASON_LABEL).toBe("based on last season");
    // 2026 has no earlier-season file, so the tag is unchanged there.
    expect(priorSeasonLabel(big, 2026)).toBe(LAST_SEASON_LABEL);
  });

  it("is what the screen-reader tag says (Cash Cows)", () => {
    expect(renderToStaticMarkup(createElement(LastSeasonTag, { label: priorSeasonLabel(byCd(BIG)) }))).toContain("(based on 2025)");
    expect(renderToStaticMarkup(createElement(LastSeasonTag))).toContain("(based on last season)");
  });
});
