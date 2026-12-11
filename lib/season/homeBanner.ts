import type { PlayersState } from "@/data/season";

/**
 * The home page banner before the season's Round 1 and once it's complete
 * (none while it's under way): the fixtures line only says they're in when
 * this season's fixtures are actually loaded.
 */
export function homeBannerText({
  season,
  playersState,
  hasFixtures,
  seasonComplete = false,
}: {
  season: number;
  playersState: PlayersState;
  hasFixtures: boolean;
  seasonComplete?: boolean;
}): string | null {
  if (seasonComplete) return `The ${season} season is complete. See how it finished in the results archive.`;
  if (playersState === "live") return null;
  const fixtures = hasFixtures ? `${season} fixtures are in.` : "Fixtures are coming.";
  return playersState === "none"
    ? `${fixtures} Prices and players open when AFL SuperCoach launches.`
    : `${fixtures} ${season} prices are in. Before Round 1: projections use last season's averages.`;
}
