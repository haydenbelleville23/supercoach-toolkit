/** Build-time only (uses the file system): see anchor.ts. */
import type { SnapshotAnchor } from "./anchor";
import { listSnapshots } from "./snapshot";

/** The latest snapshot in a season's snapshots folder, as an anchor (null when none). */
export function latestSnapshotAnchor(snapshotsDir: string): SnapshotAnchor | null {
  const latest = listSnapshots(snapshotsDir).at(-1);
  if (!latest) return null;
  const { file, name } = latest;
  return {
    season: file.season,
    snapshot: name,
    label: file.label,
    takenAt: file.takenAt,
    poolTotal: file.poolTotal,
    playerCount: file.playerCount,
    priceRound: Math.max(0, ...file.players.map((p) => p.priceRound ?? 0)),
  };
}

