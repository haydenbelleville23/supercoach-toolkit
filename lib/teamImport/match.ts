import { nameSimilarity, oneDigitApart, surnameKey } from "./tokens";
import type { Candidate, Confidence, TileMatch, TileRead } from "./types";

import type { Player } from "@/types/player";

/**
 * Scores every player against one tile read. Evidence, strongest first:
 * surname (fuzzy), price (exact is strong; near or one OCR digit off only
 * supports, since a price may be from before or after a round), club
 * (this season's or last season's, for players who moved), initial and
 * position.
 */

export interface PoolPlayer {
  /** Unique across both lists ("current:123", "previous:456"): ids are per season. */
  key: string;
  id: number;
  name: string;
  firstInitial: string;
  surname: string;
  /** The last word of the surname too ("De Goey" -> "Goey"). */
  surnameKeys: string[];
  team: string;
  clubs: Set<string>;
  positions: string[];
  prices: number[];
  previousSeasonOnly: boolean;
}

/**
 * The players to match: this season's list, with last season's prices and
 * clubs added, and last season's players not in this list. Ids are per
 * season, so the two lists are linked by Champion Data id (or the name).
 */
export function buildPool(current: Player[], previous: Player[] = []): PoolPlayer[] {
  const previousByCd = new Map(previous.filter((p) => p.championDataId).map((p) => [p.championDataId, p]));
  const previousByName = new Map(previous.map((p) => [p.name, p]));
  const lastSeason = (p: Player) => (p.championDataId ? previousByCd.get(p.championDataId) : undefined) ?? previousByName.get(p.name);
  const pricesOf = (p: Player | undefined) =>
    p ? [p.price, ...p.history.map((h) => h.price)].filter((n): n is number => typeof n === "number" && n > 0) : [];

  const toPool = (p: Player, last: Player | undefined, previousSeasonOnly: boolean): PoolPlayer => {
    const [first, ...rest] = p.name.trim().split(/\s+/);
    const surname = rest.join(" ") || first;
    const keys = new Set([surnameKey(surname), surnameKey(rest[rest.length - 1] ?? surname)]);
    return {
      key: `${previousSeasonOnly ? "previous" : "current"}:${p.id}`,
      id: p.id,
      name: p.name,
      firstInitial: first[0]?.toUpperCase() ?? "",
      surname,
      surnameKeys: [...keys].filter(Boolean),
      team: p.team,
      clubs: new Set([p.team, last?.team].filter((t): t is string => !!t)),
      positions: p.positions,
      prices: [...new Set([...pricesOf(p), ...pricesOf(last)])],
      previousSeasonOnly,
    };
  };

  const linked = new Set<Player>();
  const pool = current.map((p) => {
    const last = lastSeason(p);
    if (last) linked.add(last);
    return toPool(p, last, false);
  });
  return [...pool, ...previous.filter((p) => !linked.has(p)).map((p) => toPool(p, undefined, true))];
}

/** Letters OCR mixes up in an initial. */
const INITIAL_LOOKALIKES: Record<string, string[]> = { I: ["L", "J", "T"], L: ["I"], J: ["I"], O: ["D", "C", "Q"], D: ["O"], C: ["G", "O"], G: ["C"] };

const MIN_NAME = 0.6;

export function scorePlayer(read: TileRead, p: PoolPlayer): Candidate | null {
  const evidence: string[] = [];
  let score = 0;

  let nameSim = 0;
  if (read.surname) {
    nameSim = Math.max(...p.surnameKeys.map((k) => nameSimilarity(read.surname!, k)));
    if (nameSim < MIN_NAME) return null;
    score += 10 * nameSim + (nameSim === 1 ? 1 : 0);
    evidence.push(nameSim === 1 ? "surname exact" : `surname ${Math.round(nameSim * 100)}%`);
  }

  if (read.initial) {
    if (read.initial === p.firstInitial) {
      score += 2;
      evidence.push("initial");
    } else if (INITIAL_LOOKALIKES[read.initial]?.includes(p.firstInitial)) {
      score += 0.5;
    } else {
      score -= 2;
      evidence.push("initial differs");
    }
  }

  if (read.club) {
    if (read.club === p.team) {
      score += 3;
      evidence.push("club");
    } else if (p.clubs.has(read.club)) {
      score += 2;
      evidence.push("last season's club");
    } else {
      score -= 2;
      evidence.push("club differs");
    }
  }

  if (read.price !== null) {
    const tolerance = read.priceForm === "short" ? 100 : 0;
    const nearest = p.prices.reduce((best, price) => (Math.abs(price - read.price!) < Math.abs(best - read.price!) ? price : best), Infinity);
    const gap = Math.abs(nearest - read.price);
    if (gap <= tolerance) {
      score += read.priceCorrected ? 4 : 5;
      evidence.push("price exact");
    } else if (p.prices.some((price) => oneDigitApart(price, read.price!))) {
      score += 2;
      evidence.push("price one digit off");
    } else if (gap / read.price <= 0.03) {
      score += 1.5;
      evidence.push("price near");
    } else if (gap / read.price <= 0.08) {
      score += 0.5;
    } else {
      score -= 1.5;
      evidence.push("price far");
    }
  } else if (!read.surname) {
    return null;
  }

  const positionsRead = read.positions.length > 0 ? read.positions : read.line && read.line !== "FLEX" ? [read.line] : [];
  if (positionsRead.length > 0) {
    if (positionsRead.some((pos) => p.positions.includes(pos))) {
      score += 1;
      evidence.push("position");
    } else {
      score -= 1.5;
      evidence.push("position differs");
    }
  }

  // A price alone (no name read) is only worth considering when exact.
  if (!read.surname && !evidence.includes("price exact")) return null;

  return {
    key: p.key,
    playerId: p.id,
    name: p.name,
    team: p.team,
    positions: p.positions,
    score: Math.round(score * 10) / 10,
    nameSimilarity: Math.round(nameSim * 100) / 100,
    evidence,
    previousSeasonOnly: p.previousSeasonOnly,
  };
}

const HIGH_NAME = 0.85;
const HIGH_MARGIN = 3;
const MIN_SCORE = 7;

/** Best match, ranked alternatives and a confidence label for one read. */
export function matchTile(read: TileRead, pool: PoolPlayer[], taken: ReadonlySet<string> = new Set()): TileMatch {
  const ranked = pool
    .map((p) => scorePlayer(read, p))
    .filter((c): c is Candidate => c !== null)
    .sort((a, b) => b.score - a.score);

  const available = ranked.filter((c) => !taken.has(c.key));
  const best = available[0] ?? null;
  const second = available[1] ?? null;
  const reasons: string[] = [];

  if (!best || best.score < MIN_SCORE) {
    return { read, confidence: "no match", best: null, alternatives: available.slice(0, 5), reasons: ["no player close enough"] };
  }

  const margin = best.score - (second?.score ?? 0);
  const supporting = best.evidence.some((e) => ["initial", "club", "last season's club", "price exact", "price one digit off", "price near"].includes(e));
  const conflicting = best.evidence.filter((e) => e.endsWith("differs") || e === "price far");
  const unique = !second || second.nameSimilarity < HIGH_NAME;

  if (best.nameSimilarity < HIGH_NAME) reasons.push(read.surname ? "surname read poorly" : "no surname read");
  if (margin < HIGH_MARGIN) reasons.push("close alternative");
  if (!supporting && !(best.nameSimilarity === 1 && unique)) reasons.push("nothing but the surname");
  if (conflicting.length > 0) reasons.push(...conflicting);
  if (read.partial) reasons.push("tile partly read");
  if (taken.size > 0 && ranked[0] && taken.has(ranked[0].key)) reasons.push("first choice already used");

  const confidence: Confidence = reasons.length === 0 ? "high" : "check";
  return { read, confidence, best, alternatives: available.slice(1, 5), reasons };
}

/**
 * Matches every read of one source, then settles clashes: two tiles can't
 * be the same player, so the weaker one moves to its next choice (as check).
 */
export function matchReads(reads: TileRead[], pool: PoolPlayer[]): TileMatch[] {
  const first = reads.map((read) => matchTile(read, pool));
  const order = first.map((m, i) => ({ m, i })).sort((a, b) => (b.m.best?.score ?? -1) - (a.m.best?.score ?? -1));
  const taken = new Set<string>();
  const result: TileMatch[] = new Array(reads.length);
  for (const { m, i } of order) {
    const match = m.best && taken.has(m.best.key) ? matchTile(m.read, pool, taken) : m;
    if (match !== m && match.confidence === "high") match.confidence = "check";
    if (match.best) taken.add(match.best.key);
    result[i] = match;
  }
  return result;
}
