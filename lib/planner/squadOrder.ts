import type { Player } from "@/types/player";

import type { SquadEntry } from "./types";

/**
 * The squad's display order: current price, highest first, ties by name
 * (then id, so the order is always the same). Placeholders sort by their
 * price ($99,100, or a typed price where one is given).
 *
 * It's a display order, worked out from the prices each time, so it stays
 * right as prices change without saving the team again. Slot assignment
 * (positionMatching) doesn't use it, and pins are untouched.
 */
export function compareSquadPlayers(
  a: Player,
  b: Player,
  priceOf: (player: Player) => number = (player) => player.price,
): number {
  return priceOf(b) - priceOf(a) || a.name.localeCompare(b.name) || a.id - b.id;
}

/** Players in squad order (a new array). */
export function sortSquadPlayers<T extends Player>(
  players: readonly T[],
  priceOf?: (player: Player) => number,
): T[] {
  return [...players].sort((a, b) => compareSquadPlayers(a, b, priceOf));
}

/**
 * Saved entries in squad order, for storing (import) and the export file.
 * Entries whose player isn't known keep their place at the end.
 */
export function sortSquadEntries(
  entries: readonly SquadEntry[],
  playersById: ReadonlyMap<number, Player>,
): SquadEntry[] {
  const known = entries.filter((entry) => playersById.has(entry.id));
  const unknown = entries.filter((entry) => !playersById.has(entry.id));

  return [
    ...known.sort((a, b) => compareSquadPlayers(playersById.get(a.id)!, playersById.get(b.id)!)),
    ...unknown,
  ];
}
