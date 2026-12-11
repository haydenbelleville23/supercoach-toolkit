/**
 * Validates a downloaded fixture file (data/{season}/fixtures-raw.json)
 * with the CSV importer's rules (lib/season/fixtureImport.ts), so both
 * routes are checked the same way: unknown teams, duplicates, a team with
 * two games in a round, kickoffs without an offset or outside the season,
 * uneven game counts, missing rounds. Byes come from the same report.
 */
import { validateFixtureCsv, type FixtureImportReport } from "@/lib/season/fixtureImport";

const quote = (value: unknown) => `"${String(value ?? "").replace(/"/g, '""')}"`;

/** The downloaded file as importer CSV: round, home, away, venue, kickoff. */
export function rawFixtureToCsv(raw: unknown): string {
  const rounds = (raw as { rounds?: unknown } | null)?.rounds;
  const lines = ["round,home,away,venue,kickoff"];
  if (!Array.isArray(rounds)) return lines.join("\n");

  for (const entry of rounds) {
    const response = (entry as { response?: unknown })?.response;
    if (!Array.isArray(response)) continue;
    for (const game of response) {
      const g = game as {
        round?: unknown;
        kickoff?: unknown;
        location?: unknown;
        venue?: { name?: unknown; abbrev?: unknown } | null;
        team1?: { abbrev?: unknown } | null;
        team2?: { abbrev?: unknown } | null;
      };
      const round = g.round ?? (entry as { round?: unknown }).round;
      const venue = g.location ?? g.venue?.abbrev ?? g.venue?.name ?? "";
      lines.push([round, g.team1?.abbrev, g.team2?.abbrev, venue, g.kickoff].map(quote).join(","));
    }
  }
  return lines.join("\n");
}

export function validateRawFixtures(
  raw: unknown,
  { season, firstRound, finalRound }: { season: number; firstRound: number; finalRound: number },
): FixtureImportReport & { fileSeasonMatches: boolean } {
  const report = validateFixtureCsv(rawFixtureToCsv(raw), { season, firstRound, finalRound });
  const fileSeason = Number((raw as { season?: unknown } | null)?.season);
  const fileSeasonMatches = fileSeason === season;
  if (!fileSeasonMatches) report.errors.push(`The file says season ${String(fileSeason)}, not ${season}.`);
  return { ...report, fileSeasonMatches };
}
