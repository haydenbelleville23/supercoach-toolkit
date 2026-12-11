/**
 * A player's display name without masked tokens: the public data writes a
 * few names with "***" in the middle ("Alex *** Condon"). Asterisks are
 * removed and runs of spaces collapsed, so "Alex *** Condon" is shown and
 * searched as "Alex Condon". Players are keyed by id everywhere (saved
 * teams, watchlists, plans), so a cleaned name changes nothing stored.
 *
 * Used where names are built from the public data (the players and games
 * pipelines) and where the committed files are read (lib/players.ts,
 * lib/games/read.ts), so data built before this cleaning is covered too.
 */
export function cleanPlayerName(name: string): string {
  if (!name.includes("*") && !/\s{2}|^\s|\s$/.test(name)) return name;
  return name.replace(/\*+/g, " ").replace(/\s+/g, " ").trim();
}

/** The same object when the name is already clean, so caches keyed by player stay valid. */
export function withCleanName<T extends { name: string }>(item: T): T {
  const name = cleanPlayerName(item.name);
  return name === item.name ? item : { ...item, name };
}
