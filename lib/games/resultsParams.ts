/**
 * Results archive addresses: /live/results?year=2026&round=24. The year is
 * always in the address so a link can be shared. ?season= (older links)
 * still works.
 */
export function resultsHref(year: number, round?: number): string {
  return `/live/results?year=${year}${round === undefined ? "" : `&round=${round}`}`;
}

/** The years the Year selector offers: this season and every season with games, newest first. */
export function resultsYears(currentSeason: number, seasonsWithGames: number[]): number[] {
  return [...new Set([currentSeason, ...seasonsWithGames])].sort((a, b) => b - a);
}
