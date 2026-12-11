/**
 * The anchor total for the season's first projected price changes: the
 * latest snapshot's pool total (`npm run new-season -- snapshot`).
 *
 * next.config.ts reads the snapshots at build time (latestSnapshotAnchor,
 * in anchorFile.ts, which uses the file system) and inlines the result as
 * SEASON_SNAPSHOT_ANCHOR, so the browser never loads a snapshot file.
 * lib/projector/getScaledRoundContexts.ts reads it back.
 */
export interface SnapshotAnchor {
  season: number;
  snapshot: string;
  label: string;
  takenAt: string;
  poolTotal: number;
  playerCount: number;
  /** The round the snapshot's prices are for (0 = starting prices). */
  priceRound: number;
}

/** Reads the inlined SEASON_SNAPSHOT_ANCHOR (empty or unset: none). */
export function parseSnapshotAnchor(value: string | undefined, season: number): SnapshotAnchor | null {
  if (!value) return null;
  try {
    const anchor = JSON.parse(value) as SnapshotAnchor;
    return anchor.season === season && Number.isFinite(anchor.poolTotal) && anchor.poolTotal > 0 ? anchor : null;
  } catch {
    return null;
  }
}

/**
 * The anchor for projections starting at firstRound: the snapshot's pool
 * total when its prices are the ones before firstRound (starting prices for
 * Round 0 and Round 1, as no price changes before a player's third game),
 * else null (the players data's own total is used).
 */
export function anchorForFirstRound(anchor: SnapshotAnchor | null, firstRound: number): number | null {
  if (!anchor) return null;
  return anchor.priceRound === Math.max(0, firstRound - 1) ? anchor.poolTotal : null;
}
