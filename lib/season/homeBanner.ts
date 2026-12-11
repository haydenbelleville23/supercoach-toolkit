import type { PlayersState } from "@/data/season";

/**
 * The home page banner before the season's Round 1 (none once it's live):
 * the fixtures line only says they're in when this season's fixtures are
 * actually loaded.
 */
export function homeBannerText({
  season,
  playersState,
  hasFixtures,
}: {
  season: number;
  playersState: PlayersState;
  hasFixtures: boolean;
}): string {
  const fixtures = hasFixtures ? `${season} fixtures are in.` : "Fixtures are coming.";
  return playersState === "none"
    ? `${fixtures} Prices and players open when AFL SuperCoach launches.`
    : `${fixtures} ${season} prices are in. Before Round 1: projections use last season's averages.`;
}
