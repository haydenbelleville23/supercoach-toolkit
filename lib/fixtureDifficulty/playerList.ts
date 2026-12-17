import type { Player } from "../../types/player";

import { LOW_SAMPLE_N, MIN_GAMES, MIN_SEASON_AVG, POSITION_GROUPS, SEASON_WEIGHTS, type PositionGroup } from "./config";
import type { IncludedPlayer, PositionDifficulty } from "./positionDifficulty";

/**
 * The player list behind Fixture Difficulty (npm run docs:fixture-players):
 * who the position difficulty is built from, the near misses, and how
 * many player-games each club/position cell has. Pure: the caller passes
 * the calculation's own filter and result, so the list can't disagree
 * with the maths.
 */

/** The calculation's module, as imported: the shared filter and the calculation. */
export interface DifficultyModule {
  includedPlayer?: (player: Player, asOfRound: number) => IncludedPlayer | null;
  computePositionDifficulty?: (players: readonly Player[], asOfRound: number) => PositionDifficulty;
}

export interface ListedPlayer {
  name: string;
  team: string;
  positions: string[];
  groups: PositionGroup[];
  dual: boolean;
  average: number;
  games: number;
}

export interface NearMiss extends Omit<ListedPlayer, "groups" | "dual"> {
  reason: string;
}

export interface CellCount {
  opponent: string;
  group: PositionGroup;
  n: number;
  lowSample: boolean;
}

export interface FixturePlayerList {
  season: number;
  asOfRound: number;
  byGroup: Record<PositionGroup, ListedPlayer[]>;
  includedPlayers: number;
  nearMisses: NearMiss[];
  cells: CellCount[];
}

/** The near-miss bands, from the rule itself: within 5 points of the average, or 1-2 games short. */
export const NEAR_MISS_AVG_FROM = MIN_SEASON_AVG - 5;
export const NEAR_MISS_GAMES_FROM = MIN_GAMES - 2;

const byAverage = <T extends { average: number; name: string }>(a: T, b: T) =>
  b.average - a.average || a.name.localeCompare(b.name);

/** Builds the list; refuses (throws) without the calculation's shared filter. */
export function buildFixturePlayerList(
  players: readonly Player[],
  { season, asOfRound, module }: { season: number; asOfRound: number; module: DifficultyModule },
): FixturePlayerList {
  const { includedPlayer, computePositionDifficulty } = module;
  if (typeof includedPlayer !== "function" || typeof computePositionDifficulty !== "function") {
    throw new Error(
      "Refusing to run: the shared inclusion filter (includedPlayer) or computePositionDifficulty is missing from lib/fixtureDifficulty/positionDifficulty.ts. The list must use the calculation's own filter.",
    );
  }

  const byGroup = Object.fromEntries(POSITION_GROUPS.map((g) => [g, [] as ListedPlayer[]])) as Record<PositionGroup, ListedPlayer[]>;
  const nearMisses: NearMiss[] = [];
  let includedPlayers = 0;

  for (const player of players) {
    const included = includedPlayer(player, asOfRound);
    if (included) {
      includedPlayers += 1;
      const row: ListedPlayer = {
        name: player.name,
        team: player.team,
        positions: player.positions,
        groups: included.groups,
        dual: included.groups.length > 1,
        average: included.average,
        games: included.games.length,
      };
      for (const group of included.groups) byGroup[group].push(row);
      continue;
    }

    // Near misses: the same games the filter counts.
    const games = player.history.filter((h) => h.round <= asOfRound && h.games > 0 && typeof h.score === "number");
    if (games.length === 0) continue;
    const average = games.reduce((t, h) => t + (h.score as number), 0) / games.length;
    const base = { name: player.name, team: player.team, positions: player.positions, average, games: games.length };
    if (games.length >= MIN_GAMES && average >= NEAR_MISS_AVG_FROM && average <= MIN_SEASON_AVG) {
      nearMisses.push({ ...base, reason: `average ${NEAR_MISS_AVG_FROM} to ${MIN_SEASON_AVG}` });
    } else if (games.length >= NEAR_MISS_GAMES_FROM && games.length < MIN_GAMES && average > MIN_SEASON_AVG) {
      nearMisses.push({ ...base, reason: `${games.length} games (needs ${MIN_GAMES})` });
    }
  }

  for (const group of POSITION_GROUPS) byGroup[group].sort(byAverage);
  nearMisses.sort(byAverage);

  const difficulty = computePositionDifficulty(players, asOfRound);
  const cells: CellCount[] = [...difficulty.keys()].sort().flatMap((opponent) =>
    POSITION_GROUPS.map((group) => {
      const n = difficulty.get(opponent)?.[group]?.n ?? 0;
      return { opponent, group, n, lowSample: n < LOW_SAMPLE_N };
    }),
  );

  // The list and the calculation must agree: every included game against an
  // opponent is one player-game in that club/position cell.
  for (const group of POSITION_GROUPS) {
    const listed = byGroup[group].length;
    const fromCells = cells.filter((c) => c.group === group).reduce((t, c) => t + c.n, 0);
    const fromList = players.reduce((t, player) => {
      const included = includedPlayer(player, asOfRound);
      return included?.groups.includes(group) ? t + included.games.filter((g) => g.opponent).length : t;
    }, 0);
    if (fromCells !== fromList) {
      throw new Error(`The list (${listed} ${group} players, ${fromList} player-games) disagrees with the calculation (${fromCells} player-games).`);
    }
  }

  return { season, asOfRound, byGroup, includedPlayers, nearMisses, cells };
}

// Two decimals, so an average just above the line (80.04) never reads as 80.0.
const fixed2 = (v: number) => v.toFixed(2);
const roundName = (round: number) => (round === 0 ? "Opening Round" : `Round ${round}`);

/** One season's section: its header lines, the groups, the near misses and the cells. */
function seasonSection(list: FixturePlayerList): string[] {
  const lines: string[] = [];
  lines.push(`## ${list.season}`);
  lines.push("");
  if (list.asOfRound < 0) {
    lines.push(`- Season of data: **${list.season}**, no games yet.`);
    lines.push(`- Included players: 0. No one has played ${MIN_GAMES} games yet, so ${list.season} adds nothing to the cells.`);
    lines.push("");
    return lines;
  }
  lines.push(`- Season of data: **${list.season}**, games up to ${roundName(list.asOfRound)}, from data/${list.season}/players-normalised.json.`);
  lines.push(`- Included players: ${list.includedPlayers}. By group: ${POSITION_GROUPS.map((g) => `${g} ${list.byGroup[g].length}`).join(", ")}.`);
  lines.push(`- Each player qualified in ${list.season} on his ${list.season} average, games and positions.`);
  lines.push("");

  for (const group of POSITION_GROUPS) {
    lines.push(`### ${list.season} ${group} (${list.byGroup[group].length})`);
    lines.push("");
    if (list.byGroup[group].length === 0) {
      lines.push("No player qualifies yet.");
      lines.push("");
      continue;
    }
    lines.push("| # | Player | Club | Position(s) | Avg | Games |");
    lines.push("|---:|---|---|---|---:|---:|");
    list.byGroup[group].forEach((p, i) => {
      lines.push(`| ${i + 1} | ${p.name} | ${p.team} | ${p.positions.join("/")}${p.dual ? " (dual)" : ""} | ${fixed2(p.average)} | ${p.games} |`);
    });
    lines.push("");
  }

  lines.push(`### ${list.season}: just missed (${list.nearMisses.length})`);
  lines.push("");
  lines.push(`Not included, but close: an average of ${NEAR_MISS_AVG_FROM} to ${MIN_SEASON_AVG} with ${MIN_GAMES}+ games, or ${NEAR_MISS_GAMES_FROM}-${MIN_GAMES - 1} games with an average above ${MIN_SEASON_AVG}.`);
  lines.push("");
  if (list.nearMisses.length > 0) {
    lines.push("| Player | Club | Position(s) | Avg | Games | Why not |");
    lines.push("|---|---|---|---:|---:|---|");
    for (const p of list.nearMisses) {
      lines.push(`| ${p.name} | ${p.team} | ${p.positions.join("/")} | ${fixed2(p.average)} | ${p.games} | ${p.reason} |`);
    }
    lines.push("");
  }

  const low = list.cells.filter((c) => c.lowSample).length;
  lines.push(`### ${list.season}: player-games per cell (${list.cells.length} cells)`);
  lines.push("");
  lines.push(`How many ${list.season} player-games each opponent/position cell is built from (unweighted). **Bold with \\*** = low sample on its own (under ${LOW_SAMPLE_N}); ${low} cell(s). In the blend, these count at the season's weight.`);
  lines.push("");
  if (list.cells.length > 0) {
    lines.push(`| Opponent | ${POSITION_GROUPS.join(" | ")} |`);
    lines.push(`|---|${POSITION_GROUPS.map(() => "---:").join("|")}|`);
    for (const opponent of [...new Set(list.cells.map((c) => c.opponent))]) {
      const row = POSITION_GROUPS.map((group) => {
        const cell = list.cells.find((c) => c.opponent === opponent && c.group === group)!;
        return cell.lowSample ? `**${cell.n}\\***` : String(cell.n);
      });
      lines.push(`| ${opponent} | ${row.join(" | ")} |`);
    }
    lines.push("");
  }
  return lines;
}

/** The Markdown document: one section per season, newest first. */
export function playerListMarkdown(lists: FixturePlayerList | readonly FixturePlayerList[], generatedOn: string): string {
  const seasons = (Array.isArray(lists) ? [...lists] : [lists as FixturePlayerList]).sort((a, b) => b.season - a.season);
  const years = seasons.map((l) => l.season);
  const lines: string[] = [];
  lines.push(`# Fixture Difficulty: players included (${[...years].reverse().join(" and ")} data)`);
  lines.push("");
  lines.push(`- Seasons of data: ${years.map((y) => `**${y}**`).join(", ")}; one section each below.`);
  lines.push(`- Generated: ${generatedOn} by \`npm run docs:fixture-players\` from data/{season}/players-normalised.json (public player data in the repo).`);
  lines.push(`- Rule (lib/fixtureDifficulty/positionDifficulty.ts, includedPlayer), applied per season on that season's own average, games and positions: a season average above ${MIN_SEASON_AVG} with at least ${MIN_GAMES} games, and a position group (DEF, MID, RUC, FWD). A dual-position player counts in both groups. A player may qualify in one season and not the other.`);
  lines.push(`- Blend: each season's games count at its weight (SEASON_WEIGHTS in lib/fixtureDifficulty/config.ts: this season ${SEASON_WEIGHTS.current.toFixed(1)}, last season ${SEASON_WEIGHTS.previous.toFixed(1)}).`);
  lines.push(`- Rules and reasons: [fixture-difficulty.md](fixture-difficulty.md). The same rows: [fixture-difficulty-players.csv](fixture-difficulty-players.csv).`);
  lines.push("");
  for (const list of seasons) lines.push(...seasonSection(list));
  return lines.join("\n");
}

const csvField = (value: string | number) => {
  const text = String(value);
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

/** The CSV for several seasons: one header, every season's rows (newest first). */
export function playerListsCsv(lists: readonly FixturePlayerList[]): string {
  const [header, ...rest] = [...lists]
    .sort((a, b) => b.season - a.season)
    .map((list, i) => {
      const lines = playerListCsv(list).trimEnd().split("\n");
      return i === 0 ? lines : lines.slice(1);
    });
  return [...(header ?? []), ...rest.flat()].join("\n") + "\n";
}

/** The CSV: the same included rows, one per player and group. */
export function playerListCsv(list: FixturePlayerList): string {
  const rows = [["season", "group", "player", "club", "positions", "dual", "average", "games"]];
  for (const group of POSITION_GROUPS) {
    for (const p of list.byGroup[group]) {
      rows.push([String(list.season), group, p.name, p.team, p.positions.join("/"), p.dual ? "yes" : "no", fixed2(p.average), String(p.games)]);
    }
  }
  return rows.map((row) => row.map(csvField).join(",")).join("\n") + "\n";
}
