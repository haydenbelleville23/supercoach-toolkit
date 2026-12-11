import { TEAMS } from "@/lib/teams";

import type { Game, GameTeamScore } from "./types";

/** Kickoff times: Melbourne time with an AEDT/AEST label (lib/time/melbourneTime.ts). */
export { formatKickoff } from "@/lib/time/melbourneTime";

/** "17.12 (114)" */
export function formatScore(score: GameTeamScore): string {
  return `${score.goals}.${score.behinds} (${score.total})`;
}

/** "ADE by 28", or "Draw". */
export function resultLine(game: Game): string {
  if (game.winner === null) return "Draw";
  return `${game.winner} by ${Math.abs(game.margin)}`;
}

/** "R0" is Opening Round. */
export function roundLabel(round: number): string {
  return round === 0 ? "Opening Round" : `Round ${round}`;
}

/** Clubs with no game in a round (a bye), alphabetical. */
export function byeTeams(games: readonly Game[]): string[] {
  const playing = new Set(games.flatMap((g) => [g.home.team, g.away.team]));
  return Object.keys(TEAMS).filter((code) => !playing.has(code)).sort();
}
