import { getPlayers } from "@/lib/players";
import type { Candidate, Confidence, ImportResult, SourceResult, TileMatch, TileOrigin } from "@/lib/teamImport/types";
import type { Player } from "@/types/player";

/** Synthetic import results for component tests (the matcher is mocked). */

export const realPlayers = (): Player[] => getPlayers().filter((p) => p.price > 0);

export function candidate(player: Player, previousSeasonOnly = false): Candidate {
  return {
    key: `${previousSeasonOnly ? "previous" : "current"}:${player.id}`,
    playerId: player.id,
    name: player.name,
    team: player.team,
    positions: player.positions,
    score: 20,
    nameSimilarity: 1,
    evidence: [],
    previousSeasonOnly,
  };
}

export function tile(
  player: Player,
  confidence: Confidence,
  alternatives: Player[] = [],
  previousSeasonOnly = false,
  origin?: TileOrigin,
): TileMatch {
  return {
    read: {
      initial: player.name[0],
      surname: player.name.split(" ").slice(1).join(" "),
      club: player.team,
      positions: player.positions as never,
      price: player.price,
      priceForm: "full",
      priceCorrected: false,
      partial: false,
      raw: `${player.name[0]}. ${player.name.split(" ").slice(1).join(" ")} ${player.team}`,
    },
    confidence,
    best: candidate(player, previousSeasonOnly),
    alternatives: alternatives.map((p) => candidate(p)),
    reasons: confidence === "high" ? [] : ["close alternative"],
    ...(origin ? { origin } : {}),
  };
}

export function result({
  players,
  doubtful = [],
  looksLikeSquad = true,
  cash = null,
  unmatched = [],
}: {
  unmatched?: string[];
  players: TileMatch[];
  doubtful?: TileMatch[];
  looksLikeSquad?: boolean;
  cash?: ImportResult["cash"];
}): ImportResult {
  const source: SourceResult = { label: "Screenshot 1", looksLikeSquad, tiles: [], cash, rawHints: [] };
  return {
    sources: [source],
    players,
    unmatched: unmatched.map((raw) => ({
      read: { initial: null, surname: null, club: null, positions: [], price: null, priceForm: null, priceCorrected: false, partial: true, raw },
      confidence: "no match" as const,
      best: null,
      alternatives: [],
      reasons: ["no player close enough"],
    })),
    doubtful,
    found: players.length,
    target: 31,
    cash,
    rawHints: [],
    warnings: [],
  };
}

/** 31 single-position players that make a valid squad (8 DEF, 12 MID, 3 RUC, 8 FWD). */
export function validSquad(): Player[] {
  const all = realPlayers().filter((p) => p.positions.length === 1);
  const take = (pos: string, n: number) => all.filter((p) => p.positions[0] === pos).slice(0, n);
  return [...take("DEF", 8), ...take("MID", 12), ...take("RUC", 3), ...take("FWD", 8)];
}

/** Origin for screenshot n at reading position k. */
export const at = (input: number, order: number | null): TileOrigin => ({ input, fromImage: true, order });
