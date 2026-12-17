import type { Player } from "../../types/player";

export interface TeamDifficulty {
  team: string;
  games: number;
  /** Average total SuperCoach points scored per game. */
  pointsFor: number;
  /** Average total SuperCoach points conceded per game. */
  pointsAgainst: number;
  /** Against minus For: positive = a soft team to play (easy). */
  net: number;
  /** Blended rows: the games from each season (unweighted); games is then weighted. */
  samples?: { season: number; games: number }[];
}

/** Team -> the raw sums behind its Teams view row. */
export type TeamIngredients = Record<string, { scoredSum: number; concededSum: number; games: number }>;

/**
 * The raw sums behind the Teams view, for one season, from rounds up to
 * `asOfRound`: per team, the total SuperCoach points it scored and
 * conceded over its games, and the game count.
 *
 * Who counts as playing: every player with a recorded game that round
 * (games > 0), substitutes included. A game is a (round, team) pair with
 * at least one recorded player; its opponent is the opponent on those
 * players' records. A game whose opponent has no recorded players is
 * skipped.
 */
export function computeTeamIngredients(players: readonly Player[], asOfRound: number): TeamIngredients {
  // "round:team" -> { total, opponent }
  const games = new Map<string, { round: number; team: string; opponent: string; total: number }>();

  for (const player of players) {
    for (const h of player.history) {
      if (h.round > asOfRound || !(h.games > 0) || typeof h.score !== "number" || !h.opponent) continue;
      const key = `${h.round}:${player.team}`;
      const game = games.get(key) ?? { round: h.round, team: player.team, opponent: h.opponent, total: 0 };
      game.total += h.score;
      games.set(key, game);
    }
  }

  const byTeam: TeamIngredients = {};
  for (const game of games.values()) {
    const against = games.get(`${game.round}:${game.opponent}`);
    if (!against) continue; // opponent has no recorded players: skip the game
    const row = (byTeam[game.team] ??= { scoredSum: 0, concededSum: 0, games: 0 });
    row.scoredSum += game.total;
    row.concededSum += against.total;
    row.games += 1;
  }
  return byTeam;
}

/**
 * Each team's total SuperCoach points per game (the sum of its players'
 * scores in that game) and the total its opponents score against it, from
 * one season's rounds up to `asOfRound` (see computeTeamIngredients).
 * Several seasons: blendTeamDifficulty.
 */
export function computeTeamDifficulty(players: readonly Player[], asOfRound: number): TeamDifficulty[] {
  return Object.entries(computeTeamIngredients(players, asOfRound))
    .map(([team, row]) => {
      const pointsFor = row.scoredSum / row.games;
      const pointsAgainst = row.concededSum / row.games;
      return { team, games: row.games, pointsFor, pointsAgainst, net: pointsAgainst - pointsFor };
    })
    .sort((a, b) => a.team.localeCompare(b.team));
}

/** One game's totals, e.g. for checking against SuperCoach's gameday totals. */
export function gameTotals(players: readonly Player[], round: number, team: string): number {
  return players
    .filter((p) => p.team === team)
    .reduce((t, p) => {
      const h = p.history.find((row) => row.round === round && row.games > 0);
      return t + (typeof h?.score === "number" ? h.score : 0);
    }, 0);
}
