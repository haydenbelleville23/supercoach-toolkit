import { SEASON_YEAR } from "@/lib/season/seasonYear";
import type { Player } from "@/types/player";

export interface SeasonStatLabels {
  average: { label: string; value: string };
  average3: string;
  average5: string;
}

/**
 * The Avg / 3RA / 5RA a player's stat strip shows. With games this
 * season, his own numbers. With none yet (preseason, or not played),
 * last season's average labelled "2026 avg" (a dash if he didn't play
 * last season either) and dashes for 3RA and 5RA, never "0.0".
 */
export function seasonStatLabels(
  player: Pick<Player, "games" | "average" | "average3" | "average5" | "previousGames" | "previousAverage">,
  season: number = SEASON_YEAR,
): SeasonStatLabels {
  if (player.games > 0) {
    return {
      average: { label: "Avg", value: player.average.toFixed(1) },
      average3: player.average3.toFixed(1),
      average5: player.average5.toFixed(1),
    };
  }
  const hasLastSeason = player.previousGames > 0 && player.previousAverage > 0;
  return {
    average: { label: `${season - 1} avg`, value: hasLastSeason ? player.previousAverage.toFixed(1) : "-" },
    average3: "-",
    average5: "-",
  };
}
