import type { Player } from "@/types/player";

import { importTeam } from "./importTeam";
import { buildPool, type PoolPlayer } from "./match";
import type { ReaderStage } from "./screenshotReader";
import type { ImportResult } from "./types";

/**
 * Import team's entry points for the page: pasted text, or 1 to 3
 * screenshots, both through the spike's matcher and merge. Everything
 * heavy is loaded on first use with dynamic imports: last season's player
 * list (for screenshots of last season's squad and prices) and, for
 * screenshots only, the OCR reader.
 */

let poolFor: { players: readonly Player[]; pool: Promise<PoolPlayer[]> } | null = null;

/**
 * The active season's players, linked to last season's by Champion Data
 * id (the spike's cross-season link), so a player read with last season's
 * club or price maps to this season's player.
 */
export function loadPool(players: Player[]): Promise<PoolPlayer[]> {
  if (poolFor?.players !== players) {
    poolFor = {
      players,
      pool: import("@/lib/season/previousSeasonPlayers").then(({ PREVIOUS_SEASON_PLAYERS }) =>
        buildPool(players, PREVIOUS_SEASON_PLAYERS ?? []),
      ),
    };
  }
  return poolFor.pool;
}

export async function importFromText(text: string, players: Player[]): Promise<ImportResult> {
  const pool = await loadPool(players);
  return importTeam([text], { players, pool });
}

export interface ImageImport {
  run(files: File[]): Promise<ImportResult>;
  /** Stops reading and frees the reader (also after a finished run). */
  cancel(): void;
}

export function createImageImport(players: Player[], onStage: (stage: ReaderStage) => void): ImageImport {
  let reader: import("./screenshotReader").ScreenshotReader | null = null;
  let cancelled = false;
  return {
    async run(files) {
      const [{ createScreenshotReader }, pool] = await Promise.all([import("./screenshotReader"), loadPool(players)]);
      if (cancelled) throw new Error("Reading was cancelled.");
      reader = createScreenshotReader(onStage);
      try {
        const sources = await reader.read(files);
        return importTeam(sources, { players, pool });
      } finally {
        // The worker holds the engine in memory: free it after every run.
        reader.cancel();
        reader = null;
      }
    },
    cancel() {
      cancelled = true;
      reader?.cancel();
    },
  };
}
