/**
 * Stable player links. A player's id changes between seasons (only 54 of
 * 2026's 812 ids stayed the same in 2027, and most were reused for other
 * players), but the feed_id doesn't. Every link the site makes to the
 * Projector uses ?p=<feed_id>, which is resolved to the shown season's
 * player.
 *
 * The old ?player=<id> links still work while the season shown is 2026
 * (the season those ids belong to). For any other season they're ignored:
 * no selection from them, and no error.
 */

export const PLAYER_PARAM = "p";
export const LEGACY_PLAYER_PARAM = "player";
/** The season the legacy ?player= ids belong to. */
export const LEGACY_ID_SEASON = 2026;

/** "CD_I1022607", "1022607" or 1022607 -> "1022607"; anything else -> null. */
export function feedIdOf(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const text = String(value).trim().replace(/^CD_I/, "");
  return /^\d+$/.test(text) ? text : null;
}

/** The Projector link for a player, by feed_id; null when he has none (no link). */
export function projectorHref(player: { championDataId?: string | null; feedId?: string | null }): string | null {
  const feed = feedIdOf(player.feedId ?? player.championDataId);
  return feed === null ? null : `/projector?${PLAYER_PARAM}=${feed}`;
}

interface Resolvable {
  id: number;
  championDataId: string | null;
}

/**
 * The player a link asks for, in the shown season's players: ?p=<feed_id>
 * first, then (2026 only) the legacy ?player=<id>. Null when neither
 * resolves, so the page shows its default.
 */
export function resolvePlayerParam<P extends Resolvable>(
  params: { get(name: string): string | null },
  players: readonly P[],
  season: number,
): P | null {
  const feed = feedIdOf(params.get(PLAYER_PARAM));
  if (feed !== null) {
    return players.find((player) => feedIdOf(player.championDataId) === feed) ?? null;
  }

  if (season !== LEGACY_ID_SEASON) return null;
  const legacy = params.get(LEGACY_PLAYER_PARAM);
  if (legacy === null || !/^\d+$/.test(legacy)) return null;
  const id = Number(legacy);
  return players.find((player) => player.id === id) ?? null;
}
