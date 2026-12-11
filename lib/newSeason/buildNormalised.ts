/**
 * Builds a season's players-normalised.json from players-complete.json, the
 * same way for every season (the cleaned 2026 pipeline): each player is
 * normalised from their public round-by-round history
 * (normaliseSuperCoachPlayer: price, games, averages), and breakevens come
 * from our scaled engine (withScaledBreakevens). Nothing subscriber-only.
 *
 * For a new season it also:
 * - fills last season's games and average from our own last-season data
 *   (linked by feed_id / championDataId) when the public record has none;
 * - checks the result before it's written: the Player type, every listed
 *   player present and nobody extra, a price for everyone, and no stale
 *   rounds (everyone priced to the same latest round). The launch
 *   snapshot's prices are compared too (reported, not fatal).
 */
import { latestHistoryPriceRound, validatePlayers } from "@/lib/players/validatePlayers";
import { normaliseSuperCoachPlayer } from "@/lib/supercoach/normalisePlayer";
import { latestPricedRound, withScaledBreakevens } from "@/lib/supercoach/publicPlayerState";

import type { Player } from "@/types/player";
import type { SuperCoachPlayer } from "@/types/supercoach";

import type { PlayersListFile } from "./playersList";
import type { SnapshotFile } from "./snapshot";

export interface NormalisedBuild {
  players: Player[];
  /** Latest round with published prices, league-wide. */
  round: number;
  /** Errors stop the write. */
  errors: string[];
  /** Reported only. */
  warnings: string[];
  /** Players whose last-season figures came from our linked data. */
  filledFromLastSeason: number;
}

type FixtureFile = Parameters<typeof withScaledBreakevens>[1];

export function buildNormalisedPlayers({
  rawPlayers,
  fixtures,
  list,
  snapshot,
  lastSeason,
}: {
  rawPlayers: SuperCoachPlayer[];
  fixtures: FixtureFile;
  /** The season's public list, when there is one (new seasons). */
  list: PlayersListFile | null;
  /** The latest snapshot, for a price cross-check. */
  snapshot: SnapshotFile | null;
  /** Last season's normalised players, for previous-season figures. */
  lastSeason: Player[] | null;
}): NormalisedBuild {
  const errors: string[] = [];
  const warnings: string[] = [];
  const normalised: Player[] = [];

  for (const raw of rawPlayers) {
    try {
      normalised.push(normaliseSuperCoachPlayer(raw));
    } catch (error) {
      errors.push(`player ${raw.id}: couldn't be normalised (${error instanceof Error ? error.message : String(error)}).`);
    }
  }

  // Last season's figures from our data when the public record has none.
  let filledFromLastSeason = 0;
  if (lastSeason) {
    const byFeed = new Map(lastSeason.filter((p) => p.championDataId).map((p) => [p.championDataId as string, p]));
    for (const player of normalised) {
      const last = player.championDataId ? byFeed.get(player.championDataId) : undefined;
      if (last && last.games > 0 && !(player.previousGames > 0 && player.previousAverage > 0)) {
        player.previousGames = last.games;
        player.previousAverage = Math.round(last.average * 100) / 100;
        filledFromLastSeason += 1;
      }
    }
  }

  const round = Math.max(-1, ...normalised.map((player) => latestPricedRound(player) ?? -1));
  const players = withScaledBreakevens(normalised, fixtures, round);
  players.sort((a, b) => a.name.localeCompare(b.name));

  errors.push(...validatePlayers(players).errors);

  // Stale rounds: everyone is priced to the league's latest round.
  const stale = players.filter((p) => latestHistoryPriceRound(p) !== round);
  if (stale.length > 0) {
    errors.push(
      `${stale.length} player(s) aren't priced to Round ${round} (stale): ${stale
        .slice(0, 10)
        .map((p) => `${p.name} (${p.id}) R${latestHistoryPriceRound(p) ?? "none"}`)
        .join(", ")}${stale.length > 10 ? ", ..." : ""}.`,
    );
  }

  if (list) {
    const built = new Set(players.map((p) => p.id));
    const listed = new Set(list.players.map((p) => p.id));
    const missing = [...listed].filter((id) => !built.has(id));
    const extra = [...built].filter((id) => !listed.has(id));
    if (players.length !== list.players.length) {
      errors.push(`Count mismatch: ${players.length} built, ${list.players.length} in players-list.json.`);
    }
    if (missing.length > 0) errors.push(`Missing listed players: ${missing.slice(0, 20).join(", ")}${missing.length > 20 ? ", ..." : ""}.`);
    if (extra.length > 0) errors.push(`Players not in the list: ${extra.slice(0, 20).join(", ")}${extra.length > 20 ? ", ..." : ""}.`);
  }

  if (snapshot) {
    const snap = new Map(snapshot.players.map((p) => [p.id, p]));
    const differ = players.filter((p) => {
      const s = snap.get(p.id);
      return s && (s.priceRound ?? 0) === round && s.price !== p.price;
    });
    if (differ.length > 0) {
      warnings.push(
        `${differ.length} price(s) differ from the snapshot at Round ${round}: ${differ
          .slice(0, 10)
          .map((p) => `${p.name} ${snap.get(p.id)?.price} -> ${p.price}`)
          .join(", ")}.`,
      );
    }
  }

  return { players, round, errors, warnings, filledFromLastSeason };
}
