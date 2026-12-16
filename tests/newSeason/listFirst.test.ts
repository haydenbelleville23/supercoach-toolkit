import { describe, expect, it } from "vitest";

import { opponentFor } from "@/lib/fixtureDifficulty/fixtureDifficulty";
import { computePositionDifficulty } from "@/lib/fixtureDifficulty/positionDifficulty";
import { computeTeamDifficulty } from "@/lib/fixtureDifficulty/teamDifficulty";
import {
  buildNormalisedPlayers,
  formatCrossCheck,
  MAX_TEAM_MISMATCH_SHARE,
} from "@/lib/newSeason/buildNormalised";
import type { ListEntry, PlayersListFile } from "@/lib/newSeason/playersList";
import { validatePlayers } from "@/lib/players/validatePlayers";
import type { Player } from "@/types/player";
import type { SuperCoachPlayer } from "@/types/supercoach";

// ---------------------------------------------------------------------------
// Synthetic 2027 list and details
// ---------------------------------------------------------------------------

function entry(id: number, over: Partial<ListEntry> = {}): ListEntry {
  return {
    id,
    firstName: "Player",
    lastName: `No${id}`,
    team: "CAR",
    teamId: 3,
    positions: ["MID"],
    feedId: String(9000 + id),
    active: true,
    locked: null,
    injuryStatus: null,
    playedStatus: null,
    previousGames: 20,
    previousAverage: 80,
    previousTotal: 1600,
    price: 400_000,
    ...over,
  };
}

const listOf = (entries: ListEntry[]): PlayersListFile => ({
  version: 1,
  season: 2027,
  fetchedAt: "2027-01-01",
  source: "test",
  count: entries.length,
  players: entries,
});

/** A player's 2027 details: round 0 priced (and optionally one game in round 1). */
function detail(
  id: number,
  { team = "CAR", positions = ["MID"], price = 400_000, scores = [] as { round: number; points: number; opp: string }[] } = {},
): SuperCoachPlayer {
  const rows = [
    { player_id: id, round: 0, price, price_change: null, games: 0, points: 0, opp: { abbrev: "ESS" }, opph: 1 },
    ...scores.map((s) => ({ player_id: id, round: s.round, price, price_change: 0, games: 1, points: s.points, opp: { abbrev: s.opp }, opph: 1 })),
  ];
  return {
    id,
    feed_id: String(9000 + id),
    first_name: "Detail",
    last_name: `Name${id}`,
    previous_games: 5,
    previous_average: 50,
    active: true,
    injury_suspension_status: null,
    injury_suspension_status_text: null,
    team: { id: 1, abbrev: team, name: team },
    positions: positions.map((position, sort) => ({ position, position_long: position, sort })),
    player_stat_history: rows,
  } as unknown as SuperCoachPlayer;
}

const FIXTURES = { season: 2027, rounds: [] };

const build = (args: Partial<Parameters<typeof buildNormalisedPlayers>[0]> & { list: PlayersListFile }) =>
  buildNormalisedPlayers({ rawPlayers: [], fixtures: FIXTURES, snapshot: null, lastSeason: null, ...args });

// ---------------------------------------------------------------------------

describe("list-first build", () => {
  it("builds everyone from the list alone when there are no details at all", () => {
    const list = listOf([entry(1), entry(2, { team: "GWS", positions: ["RUC", "FWD"], price: 123_000, previousGames: 0, previousAverage: 0 })]);
    const result = build({ list });

    expect(result.errors).toEqual([]);
    expect(result.fromListOnly).toBe(2);
    expect(result.withDetails).toBe(0);
    expect(result.round).toBe(-1);
    expect(validatePlayers(result.players).errors).toEqual([]);
    const two = result.players.find((p) => p.id === 2)!;
    expect(two).toMatchObject({
      name: "Player No2",
      championDataId: "CD_I9002",
      team: "GWS",
      teamName: "GWS Giants",
      positions: ["RUC", "FWD"],
      price: 123_000,
      games: 0,
      history: [],
      breakeven: null,
      previousGames: 0,
    });
  });

  it("uses details only for history and price; identity, team and positions from the list", () => {
    const list = listOf([entry(1, { price: 400_000 }), entry(2)]);
    const result = build({ list, rawPlayers: [detail(1, { price: 410_000 })] });

    expect(result.errors).toEqual([]);
    expect(result.fromListOnly).toBe(1);
    expect(result.withDetails).toBe(1);
    const one = result.players.find((p) => p.id === 1)!;
    expect(one.name).toBe("Player No1");
    expect(one.previousGames).toBe(20);
    expect(one.price).toBe(410_000); // the details' latest priced round
    expect(one.history.length).toBeGreaterThan(0);
    expect(typeof one.breakeven).toBe("number");
    expect(result.crossCheck?.mismatches.price).toEqual([
      { id: 1, name: "Player No1", list: "400000", details: "410000" },
    ]);
    expect(result.players.find((p) => p.id === 2)!.breakeven).toBeNull();
  });

  it("reports a traded player's stale team and uses the list's", () => {
    const entries = Array.from({ length: 30 }, (_, i) => entry(i + 1));
    entries[0] = entry(1, { team: "HAW" }); // traded to Hawthorn
    const raws = entries.map((e) => detail(e.id)); // details still say CAR
    const result = build({ list: listOf(entries), rawPlayers: raws });

    expect(result.errors).toEqual([]); // 1 of 30 (3.3%) is under 5%
    expect(result.players.find((p) => p.id === 1)!.team).toBe("HAW");
    expect(result.players.find((p) => p.id === 1)!.teamName).toBe("Hawthorn");
    expect(result.crossCheck?.mismatches.team).toEqual([{ id: 1, name: "Player No1", list: "HAW", details: "CAR" }]);
    expect(formatCrossCheck(result.crossCheck!).join("\n")).toMatch(/team 1, positions 0, price 0/);
  });

  it("treats the same positions in another order as no mismatch (the list's order is used)", () => {
    const list = listOf([entry(1, { positions: ["MID", "FWD"] }), entry(2, { positions: ["DEF"] })]);
    const result = build({ list, rawPlayers: [detail(1, { positions: ["FWD", "MID"] }), detail(2, { positions: ["MID"] })] });

    expect(result.crossCheck?.positionOrderOnly).toBe(1);
    expect(result.crossCheck?.mismatches.positions).toEqual([{ id: 2, name: "Player No2", list: "DEF", details: "MID" }]);
    expect(result.players.find((p) => p.id === 1)!.positions).toEqual(["MID", "FWD"]);
    expect(result.players.find((p) => p.id === 2)!.positions).toEqual(["DEF"]);
  });

  it(`stops when more than ${MAX_TEAM_MISMATCH_SHARE * 100}% of players have another team in their details, unless accepted`, () => {
    const entries = Array.from({ length: 20 }, (_, i) => entry(i + 1));
    const raws = entries.map((e, i) => detail(e.id, { team: i < 2 ? "GEE" : "CAR" })); // 2 of 20 = 10%
    const stopped = build({ list: listOf(entries), rawPlayers: raws });
    expect(stopped.errors.join("\n")).toMatch(/2 of 20 players \(10\.0%\) have a different team.*--accept-detail-mismatch/);

    const accepted = build({ list: listOf(entries), rawPlayers: raws, acceptDetailMismatch: true });
    expect(accepted.errors).toEqual([]);
    expect(accepted.warnings.join("\n")).toMatch(/Written anyway \(--accept-detail-mismatch\)/);
    expect(accepted.players.every((p) => p.team === "CAR")).toBe(true);

    // Exactly 1 of 20 (5%) doesn't stop.
    const atLimit = build({ list: listOf(entries), rawPlayers: entries.map((e, i) => detail(e.id, { team: i < 1 ? "GEE" : "CAR" })) });
    expect(atLimit.errors).toEqual([]);
  });

  it("--from-list ignores every detail file", () => {
    const result = build({ list: listOf([entry(1)]), rawPlayers: [detail(1, { team: "GEE" })], fromList: true });
    expect(result.fromListOnly).toBe(1);
    expect(result.crossCheck?.compared).toBe(0);
    expect(result.players[0].history).toEqual([]);
  });

  it("without a list (2026), builds from details as before", () => {
    const result = buildNormalisedPlayers({ rawPlayers: [detail(1)], fixtures: FIXTURES, list: null, snapshot: null, lastSeason: null });
    expect(result.errors).toEqual([]);
    expect(result.crossCheck).toBeNull();
    expect(result.players[0].name).toBe("Detail Name1");
  });
});

describe("a player who changed club between 2026 and 2027", () => {
  // 2026: he played for GWS (history opponents recorded per game).
  const prior2026: Player[] = [
    {
      id: 77, championDataId: "CD_I9001", name: "Mover One", team: "GWS", teamName: "GWS Giants", positions: ["MID"],
      price: 500_000, games: 5, average: 100, average3: 100, average5: 100, recentScores: [100, 100], breakeven: 90,
      ownership: null, previousGames: 0, previousAverage: 0, active: true, availability: null,
      history: [1, 2, 3, 4, 5].map((round) => ({ round, score: 90 + round * 4, price: 500_000, priceChange: 0, games: 1, opponent: "ESS", homeAway: "H" as const })),
    },
  ];
  const snapshotOf2026 = JSON.stringify(prior2026);

  // 2027: the list says CAR; his details still say GWS; he played round 1 for CAR.
  const result = buildNormalisedPlayers({
    rawPlayers: [detail(1, { team: "GWS", scores: [{ round: 1, points: 88, opp: "ADE" }] })],
    fixtures: FIXTURES,
    list: listOf([entry(1, { team: "CAR" })]),
    snapshot: null,
    lastSeason: prior2026,
  });
  const built = result.players[0];
  const fixtures2027 = [
    { round: 1, homeTeam: "CAR", awayTeam: "ADE" },
    { round: 1, homeTeam: "GWS", awayTeam: "ESS" },
    { round: 2, homeTeam: "GWS", awayTeam: "CAR" },
    // Round 3: CAR has a bye; GWS plays.
    { round: 3, homeTeam: "GWS", awayTeam: "RIC" },
  ];

  it("is built with his 2027 team", () => {
    expect(built.team).toBe("CAR");
    expect(result.crossCheck?.mismatches.team).toHaveLength(1);
  });

  it("gets his 2027 club's fixtures and byes", () => {
    expect(opponentFor(fixtures2027, built.team, 1)).toEqual({ opponent: "ADE", homeAway: "H" });
    expect(opponentFor(fixtures2027, built.team, 2)).toEqual({ opponent: "GWS", homeAway: "A" });
    expect(opponentFor(fixtures2027, built.team, 3)).toBeNull(); // CAR's bye, not GWS's game
  });

  it("is grouped under his 2027 team in Fixture Difficulty's team totals", () => {
    const teams = computeTeamDifficulty([built, { ...built, id: 2, team: "ADE", history: [{ ...built.history[1], opponent: "CAR" }] }], 24);
    expect(teams.map((t) => t.team)).toEqual(["ADE", "CAR"]);
    expect(teams.some((t) => t.team === "GWS")).toBe(false);
  });

  it("leaves his 2026 matchup history untouched", () => {
    expect(JSON.stringify(prior2026)).toBe(snapshotOf2026);
    const difficulty2026 = computePositionDifficulty(prior2026, 24, { minSeasonAvg: 0, minGames: 1 });
    expect([...difficulty2026.keys()]).toEqual(["ESS"]);
    expect(prior2026[0].team).toBe("GWS");
  });
});
