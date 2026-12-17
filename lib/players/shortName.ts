/**
 * A compact player name for narrow table columns: the first initial plus
 * the surname, e.g. "Max Gawn" -> "M. Gawn".
 *
 * The surname is everything after the first name, so compound surnames
 * stay whole ("Jordan De Goey" -> "J. De Goey", "Jye van Rooyen" ->
 * "J. van Rooyen"). Apostrophes and hyphens are kept ("O'Brien").
 * A single name (no first name) is returned unchanged.
 *
 * Two players can share a short name (for example two "J. Henry"s);
 * PlayerCell tells them apart with the team badge and the full name in its
 * title and accessible label.
 */
export function shortPlayerName(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);

  if (parts.length < 2) {
    return parts.join(" ");
  }

  const [first, ...surname] = parts;

  return `${first.charAt(0).toUpperCase()}. ${surname.join(" ")}`;
}

/**
 * How a page shows player names:
 * - "full": the whole name, e.g. "Aaron Cadman", on every screen size.
 *   Where space is tight it wraps or ends in an ellipsis; the first name
 *   is never shortened.
 * - "compact": the first initial on phones ("A. Cadman", shortPlayerName)
 *   and the full name from the sm breakpoint up.
 */
export type PlayerNameVariant = "full" | "compact";

/** The name as a variant shows it on a phone (from sm up both are the full name). */
export function formatPlayerName(fullName: string, variant: PlayerNameVariant): string {
  return variant === "compact" ? shortPlayerName(fullName) : fullName.trim();
}

/**
 * Which variant each page uses. Change it here only. My Team, the
 * Watchlist and Live Scores are as they were (see the notes).
 */
export const PAGE_NAME_VARIANT = {
  projector: "full",
  tradePlanner: "full",
  cashCows: "compact",
  /** Squad rows and the add box show full names (the box never shows a pick). */
  myTeam: "full",
  /** The Watchlist table (Cash Cows and My Team) uses PlayerCell's compact names. */
  watchlist: "compact",
  /** Live Scores' player tables use PlayerCell's compact names. */
  live: "compact",
} as const satisfies Record<string, PlayerNameVariant>;
