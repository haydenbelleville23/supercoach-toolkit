import type { Player } from "@/types/player";

import type { CashCowHiddenReason } from "./eligibility";

/** Hidden players by reason ("haven't played" split by last season). */
export interface HiddenCounts {
  /** Haven't played this season, but played last season. */
  notPlayedPlayedLastSeason: number;
  /** Haven't played this season, and no games last season either. */
  notPlayedNeverPlayed: number;
  noPrice: number;
  noRoundsLeft: number;
}

export const NO_HIDDEN: HiddenCounts = {
  notPlayedPlayedLastSeason: 0,
  notPlayedNeverPlayed: 0,
  noPrice: 0,
  noRoundsLeft: 0,
};

export function countHidden(
  rows: readonly { player: Pick<Player, "previousGames">; hidden?: CashCowHiddenReason }[],
): HiddenCounts {
  const counts = { ...NO_HIDDEN };
  for (const row of rows) {
    switch (row.hidden) {
      case "not-played":
        if (row.player.previousGames > 0) counts.notPlayedPlayedLastSeason++;
        else counts.notPlayedNeverPlayed++;
        break;
      case "no-price":
        counts.noPrice++;
        break;
      case "no-rounds-left":
        counts.noRoundsLeft++;
        break;
    }
  }
  return counts;
}

export function hiddenTotal(counts: HiddenCounts): number {
  return counts.notPlayedPlayedLastSeason + counts.notPlayedNeverPlayed + counts.noPrice + counts.noRoundsLeft;
}

const players = (n: number) => `${n} ${n === 1 ? "player" : "players"}`;

/**
 * The visible count line. `total` is every player the scope, search and
 * filters match; `shown` the rows listed (hidden players included when a
 * search matches them, `hiddenShown` of them).
 */
export function countLineText({ shown, total, hiddenShown }: { shown: number; total: number; hiddenShown: number }) {
  if (shown < total) return `Showing ${shown} of ${players(total)}`;
  if (hiddenShown > 0) return `Showing ${players(shown)} (${hiddenShown} hidden)`;
  return `Showing ${players(shown)}`;
}

/** The popover's lines for hidden groups, largest reasons first; groups with none are left out. */
export function hiddenGroupLines(counts: HiddenCounts): string[] {
  const notPlayed = counts.notPlayedPlayedLastSeason + counts.notPlayedNeverPlayed;
  const lines: string[] = [];
  if (notPlayed > 0) {
    lines.push(
      `${notPlayed} haven't played this season (${counts.notPlayedPlayedLastSeason} played last season, ${counts.notPlayedNeverPlayed} never played)`,
    );
  }
  if (counts.noPrice > 0) lines.push(`${counts.noPrice} have no price`);
  if (counts.noRoundsLeft > 0) lines.push(`${counts.noRoundsLeft} have no rounds left`);
  return lines;
}
