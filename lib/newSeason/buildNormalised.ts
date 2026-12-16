/**
 * Builds a season's players-normalised.json.
 *
 * LIST-FIRST (a season with data/{season}/players-list.json, 2027 on): the
 * list decides who the players are and their id, name, team, positions,
 * feed_id and previous-season games and average. The per-player details
 * (players-complete.json) only add history: round scores, per-round prices
 * and price changes. The price is the details' latest priced round when
 * they exist, otherwise the list's. A listed player with no details is
 * built from the list alone: no games, an empty history, the list's price
 * and no breakeven (null, shown as a dash).
 *
 * Where both exist, team, positions (as a set) and price are compared with
 * the list and every mismatch is reported. The list wins. If more than 5%
 * of compared players have a different team, the details look stale and
 * the build stops unless acceptDetailMismatch.
 *
 * WITHOUT A LIST (2026): as before, every player from their details.
 *
 * Breakevens come from our scaled engine (withScaledBreakevens) for players
 * with details. Nothing subscriber-only. The result is checked before it's
 * written: the Player type, everyone priced, no stale rounds.
 */
import { cleanPlayerName } from "@/lib/players/cleanName";
import { latestHistoryPriceRound, validatePlayers } from "@/lib/players/validatePlayers";
import { SUPERCOACH_TEAM_NAMES } from "@/lib/season/fixtureImport";
import { normaliseSuperCoachPlayer } from "@/lib/supercoach/normalisePlayer";
import { latestPricedRound, withScaledBreakevens } from "@/lib/supercoach/publicPlayerState";
import { TEAMS } from "@/lib/teams";

import type { Player } from "@/types/player";
import type { SuperCoachPlayer } from "@/types/supercoach";

import { fullName, type ListEntry, type PlayersListFile } from "./playersList";
import type { SnapshotFile } from "./snapshot";

/** More than this share of compared players on a different team stops the build. */
export const MAX_TEAM_MISMATCH_SHARE = 0.05;
/** Examples printed per mismatch type. */
export const MISMATCH_EXAMPLES = 20;

export type MismatchType = "team" | "positions" | "price";

export interface DetailMismatch {
  id: number;
  name: string;
  list: string;
  details: string;
}

export interface CrossCheck {
  /** Players with both a list entry and details. */
  compared: number;
  mismatches: Record<MismatchType, DetailMismatch[]>;
  /** Players whose details list the same positions in another order (not a mismatch). */
  positionOrderOnly: number;
  teamMismatchShare: number;
}

export interface NormalisedBuild {
  players: Player[];
  /** Latest round with published prices, league-wide (-1 when nobody has details). */
  round: number;
  /** Errors stop the write. */
  errors: string[];
  /** Reported only. */
  warnings: string[];
  /** Players whose last-season figures came from our linked data. */
  filledFromLastSeason: number;
  /** Players built from the list alone (list-first only). */
  fromListOnly: number;
  /** Players built with details. */
  withDetails: number;
  /** List-first only. */
  crossCheck: CrossCheck | null;
}

type FixtureFile = Parameters<typeof withScaledBreakevens>[1];

const teamName = (code: string | null) =>
  code === null ? "Unknown" : (SUPERCOACH_TEAM_NAMES[code] ?? TEAMS[code]?.name ?? code);

const sameSet = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && [...a].sort().join("/") === [...b].sort().join("/");

/** A listed player with no details: no games, no history, the list's price, no breakeven. */
export function playerFromList(entry: ListEntry): Player {
  return {
    id: entry.id,
    championDataId: entry.feedId ? `CD_I${entry.feedId}` : null,
    name: cleanPlayerName(fullName(entry)),
    team: entry.team ?? "UNK",
    teamName: teamName(entry.team),
    positions: entry.positions ?? [],
    price: entry.price ?? 0,
    games: 0,
    average: 0,
    average3: 0,
    average5: 0,
    recentScores: [],
    history: [],
    breakeven: null,
    ownership: null,
    previousGames: entry.previousGames ?? 0,
    previousAverage: entry.previousAverage ?? 0,
    active: entry.active ?? true,
    availability: entry.injuryStatus ?? null,
  };
}

/** A player with details, given the list's identity, team and positions; records mismatches. */
function mergeWithList(detail: Player, entry: ListEntry, check: CrossCheck): Player {
  const name = cleanPlayerName(fullName(entry)) || detail.name;
  check.compared += 1;

  if (entry.team && entry.team !== detail.team) {
    check.mismatches.team.push({ id: entry.id, name, list: entry.team, details: detail.team });
  }
  if (entry.positions) {
    if (!sameSet(entry.positions, detail.positions)) {
      check.mismatches.positions.push({
        id: entry.id,
        name,
        list: entry.positions.join("/"),
        details: detail.positions.join("/"),
      });
    } else if (entry.positions.join("/") !== detail.positions.join("/")) {
      check.positionOrderOnly += 1;
    }
  }
  if (entry.price != null && entry.price !== detail.price) {
    check.mismatches.price.push({ id: entry.id, name, list: String(entry.price), details: String(detail.price) });
  }

  return {
    ...detail,
    id: entry.id,
    championDataId: entry.feedId ? `CD_I${entry.feedId}` : detail.championDataId,
    name,
    team: entry.team ?? detail.team,
    teamName: entry.team ? teamName(entry.team) : detail.teamName,
    positions: entry.positions ?? detail.positions,
    previousGames: entry.previousGames ?? detail.previousGames,
    previousAverage: entry.previousAverage ?? detail.previousAverage,
  };
}

/** The cross-check as plain text: counts, then the first 20 examples of each type. */
export function formatCrossCheck(check: CrossCheck): string[] {
  const lines = [
    `Cross-check against the list (${check.compared} players with details): team ${check.mismatches.team.length}, positions ${check.mismatches.positions.length}, price ${check.mismatches.price.length}. Same positions in another order: ${check.positionOrderOnly} (not a mismatch).`,
  ];
  for (const type of ["team", "positions", "price"] as const) {
    const items = check.mismatches[type];
    if (items.length === 0) continue;
    lines.push(`  ${type}: first ${Math.min(items.length, MISMATCH_EXAMPLES)} of ${items.length} (the list's value is used):`);
    for (const m of items.slice(0, MISMATCH_EXAMPLES)) {
      lines.push(`    ${m.name} (${m.id}): list ${m.list}, details ${m.details}`);
    }
  }
  return lines;
}

export function buildNormalisedPlayers({
  rawPlayers,
  fixtures,
  list,
  snapshot,
  lastSeason,
  fromList = false,
  acceptDetailMismatch = false,
}: {
  rawPlayers: SuperCoachPlayer[];
  /** Null when the season has no fixtures yet (breakevens are then left out). */
  fixtures: FixtureFile | null;
  /** The season's public list, when there is one (new seasons): list-first. */
  list: PlayersListFile | null;
  /** The latest snapshot, for a price cross-check. */
  snapshot: SnapshotFile | null;
  /** Last season's normalised players, for previous-season figures. */
  lastSeason: Player[] | null;
  /** Build everyone from the list alone, ignoring any details. */
  fromList?: boolean;
  /** Write even when more than 5% of players' details have another team. */
  acceptDetailMismatch?: boolean;
}): NormalisedBuild {
  const errors: string[] = [];
  const warnings: string[] = [];

  // Normalise every player who has details (none with --from-list).
  const detailed = new Map<number, Player>();
  for (const raw of fromList && list ? [] : rawPlayers) {
    try {
      detailed.set(raw.id, normaliseSuperCoachPlayer(raw));
    } catch (error) {
      errors.push(`player ${raw.id}: couldn't be normalised (${error instanceof Error ? error.message : String(error)}).`);
    }
  }

  let normalised: Player[];
  let crossCheck: CrossCheck | null = null;
  let fromListOnly = 0;

  if (list) {
    const check: CrossCheck = {
      compared: 0,
      mismatches: { team: [], positions: [], price: [] },
      positionOrderOnly: 0,
      teamMismatchShare: 0,
    };
    crossCheck = check;
    const listed = new Set(list.players.map((p) => p.id));

    normalised = list.players.map((entry) => {
      const detail = detailed.get(entry.id);
      if (!detail) {
        fromListOnly += 1;
        return playerFromList(entry);
      }
      return mergeWithList(detail, entry, check);
    });

    const unlisted = [...detailed.keys()].filter((id) => !listed.has(id));
    if (unlisted.length > 0) {
      warnings.push(
        `${unlisted.length} detail file(s) for players not in the list were ignored: ${unlisted.slice(0, 20).join(", ")}${unlisted.length > 20 ? ", ..." : ""}.`,
      );
    }

    const noPrice = list.players.filter((p) => !detailed.has(p.id) && (p.price === null || p.price <= 0));
    if (noPrice.length > 0) {
      errors.push(
        `${noPrice.length} player(s) have neither details nor a list price: ${noPrice
          .slice(0, 20)
          .map((p) => `${fullName(p)} (${p.id})`)
          .join(", ")}.`,
      );
    }

    check.teamMismatchShare = check.compared === 0 ? 0 : check.mismatches.team.length / check.compared;
    if (check.teamMismatchShare > MAX_TEAM_MISMATCH_SHARE) {
      const message = `${check.mismatches.team.length} of ${check.compared} players (${(check.teamMismatchShare * 100).toFixed(1)}%) have a different team in their details than in the list: more than ${MAX_TEAM_MISMATCH_SHARE * 100}% suggests stale details.`;
      if (acceptDetailMismatch) warnings.push(`${message} Written anyway (--accept-detail-mismatch), with the list's teams.`);
      else errors.push(`${message} Re-run with --accept-detail-mismatch to write anyway (the list's teams are used).`);
    }
  } else {
    normalised = [...detailed.values()];
  }

  // Last season's figures from our data when neither source has any.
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

  // Breakevens for players with details; list-only players keep null.
  const withHistory = normalised.filter((p) => p.history.length > 0);
  const round = Math.max(-1, ...withHistory.map((player) => latestPricedRound(player) ?? -1));
  let players: Player[];
  if (withHistory.length > 0 && fixtures) {
    const scaled = new Map(withScaledBreakevens(withHistory, fixtures, round).map((p) => [p.id, p]));
    players = normalised.map((p) => scaled.get(p.id) ?? p);
  } else {
    if (withHistory.length > 0) warnings.push("No fixtures for the season: breakevens are left out (shown as a dash).");
    players = normalised.map((p) => (p.history.length > 0 ? { ...p, breakeven: null } : p));
  }
  players.sort((a, b) => a.name.localeCompare(b.name));

  errors.push(...validatePlayers(players).errors);

  // Stale rounds: everyone with details is priced to the league's latest round.
  const stale = players.filter((p) => p.history.length > 0 && latestHistoryPriceRound(p) !== round);
  if (stale.length > 0) {
    errors.push(
      `${stale.length} player(s) aren't priced to Round ${round} (stale): ${stale
        .slice(0, 10)
        .map((p) => `${p.name} (${p.id}) R${latestHistoryPriceRound(p) ?? "none"}`)
        .join(", ")}${stale.length > 10 ? ", ..." : ""}.`,
    );
  }

  if (snapshot && round >= 0) {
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

  return {
    players,
    round,
    errors,
    warnings,
    filledFromLastSeason,
    fromListOnly,
    withDetails: normalised.length - fromListOnly,
    crossCheck,
  };
}
