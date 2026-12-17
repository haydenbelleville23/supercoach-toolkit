import { buildPool, matchReads, type PoolPlayer } from "./match";
import { parseSource, textToSource } from "./parse";
import type { Confidence, ImportResult, SourceResult, SuggestedCash, TextSource, TileMatch, TileOrigin } from "./types";

import type { Player } from "@/types/player";

/**
 * Team import (spike): 1 to 3 sources (OCR'd screenshots or pasted text),
 * merged. A player found in more than one source counts once, with the
 * best read kept. The goal is 31 (DEF 6+2, MID 8+3, RUC 2+1, FWD 6+2,
 * Flex 1).
 */

export const SQUAD_SIZE = 31 as const;
/** Fewer tiles than this and it isn't a squad screenshot. */
const MIN_TILES = 5;

const RANK: Record<Confidence, number> = { high: 2, check: 1, "no match": 0 };

export interface ImportOptions {
  /** This season's players. */
  players: Player[];
  /** Last season's, for "last season" prices and clubs. */
  previousPlayers?: Player[];
  /** Reuse a pool across calls (tests, the spike script). */
  pool?: PoolPlayer[];
}

export function importSource(source: TextSource, pool: PoolPlayer[]): SourceResult {
  const { reads, cash, rawHints } = parseSource(source);
  const matched = matchReads(reads, pool);
  // A lone word that resembles nobody is page text, not a tile.
  const tiles = matched.filter(
    (m) => m.best || m.read.initial || m.read.price !== null || m.read.club || m.read.positions.length > 0,
  );
  const real = tiles.filter((t) => t.best || (t.read.initial && t.read.price !== null) || (t.read.surname && t.read.price !== null));
  return { label: source.label, looksLikeSquad: real.length >= MIN_TILES, tiles, cash, rawHints };
}

const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;

/**
 * Reading order of a source's tiles: with OCR boxes, top to bottom in rows
 * (tiles whose tops are within about half a tile of each other), then left
 * to right; for pasted text, the order read. Tiles of an image with no box
 * get no order (the review falls back to price).
 */
export function readingOrder(tiles: TileMatch[], fromImage: boolean): (number | null)[] {
  if (!fromImage) return tiles.map((_, i) => i);
  const boxed = tiles.map((t, i) => ({ i, box: t.read.box })).filter((t) => t.box);
  const height = median(boxed.map((t) => t.box!.y1 - t.box!.y0)) || 1;
  const byTop = [...boxed].sort((a, b) => a.box!.y0 - b.box!.y0);
  const rows: (typeof boxed)[] = [];
  for (const t of byTop) {
    const row = rows[rows.length - 1];
    if (row && t.box!.y0 - row[0].box!.y0 < height * 0.6) row.push(t);
    else rows.push([t]);
  }
  const order: (number | null)[] = tiles.map(() => null);
  rows.flatMap((row) => row.sort((a, b) => a.box!.x0 - b.box!.x0)).forEach((t, rank) => (order[t.i] = rank));
  return order;
}

const earlier = (a: TileOrigin | undefined, b: TileOrigin | undefined) =>
  !a ? b : !b ? a : a.input !== b.input ? (a.input < b.input ? a : b) : (b.order ?? Infinity) < (a.order ?? Infinity) ? b : a;

/**
 * One input per screenshot or text block (1 to 3). A screenshot may be
 * several OCR passes (different image preparations): give them as an
 * array; they're merged like the screenshots are.
 */
export function importTeam(inputs: (TextSource | string | TextSource[])[], options: ImportOptions): ImportResult {
  if (inputs.length < 1 || inputs.length > 3) throw new Error("Give 1 to 3 screenshots or text blocks.");
  const pool = options.pool ?? buildPool(options.players, options.previousPlayers);
  const sources = inputs.flatMap((input, i) =>
    (Array.isArray(input) ? input : [typeof input === "string" ? textToSource(input, `Text ${i + 1}`) : input]).map((s) => {
      const result = importSource(s, pool);
      const fromImage = s.imageWidth !== undefined || s.lines.some((l) => l.words.some((w) => w.box));
      const order = readingOrder(result.tiles, fromImage);
      result.tiles = result.tiles.map((t, k) => ({ ...t, origin: { input: i + 1, fromImage, order: order[k] } }));
      return result;
    }),
  );

  const warnings: string[] = [];
  const labels = [...new Set(sources.map((s, i) => s.label ?? `Input ${i + 1}`))];
  for (const label of labels) {
    const passes = sources.filter((s, i) => (s.label ?? `Input ${i + 1}`) === label);
    if (!passes.some((s) => s.looksLikeSquad)) warnings.push(`${label}: no squad tiles found. Is this a team screenshot?`);
  }

  const byPlayer = new Map<string, TileMatch>();
  const unmatched: TileMatch[] = [];
  const seenUnmatched = new Set<string>();
  for (const source of sources.filter((s) => s.looksLikeSquad)) {
    for (const tile of source.tiles) {
      if (!tile.best || tile.confidence === "no match") {
        const key = tile.read.raw.toLowerCase();
        if (!seenUnmatched.has(key)) unmatched.push(tile);
        seenUnmatched.add(key);
        continue;
      }
      const existing = byPlayer.get(tile.best.key);
      // Listed where it was first seen (image 1 before image 2), whichever read is kept.
      if (existing) existing.origin = earlier(existing.origin, tile.origin);
      if (!existing || RANK[tile.confidence] > RANK[existing.confidence] || (RANK[tile.confidence] === RANK[existing.confidence] && tile.best.score > existing.best!.score)) {
        // Keep the layout hints either read had.
        const merged: TileMatch = {
          ...tile,
          read: { ...tile.read, line: tile.read.line ?? existing?.read.line, bench: tile.read.bench ?? existing?.read.bench },
          origin: earlier(existing?.origin, tile.origin),
        };
        byPlayer.set(tile.best.key, merged);
      }
    }
  }

  // More than a squad: the weakest checks beyond 31 are doubtful (a
  // position that clashes with the tile's line counts against).
  const strength = (m: TileMatch) =>
    RANK[m.confidence] * 100 + (m.best?.score ?? 0) - (m.best?.evidence.includes("position differs") ? 5 : 0);
  const ranked = [...byPlayer.values()].sort((a, b) => strength(b) - strength(a));
  const highs = ranked.filter((m) => m.confidence === "high");
  const keep = Math.max(SQUAD_SIZE, highs.length);
  const players = ranked.slice(0, keep);
  const doubtful = ranked.slice(keep);
  for (const m of doubtful) byPlayer.delete(m.best!.key);

  // An unreadable tile in one screenshot may be a player found in another.
  const remaining = unmatched.filter((u) => !(u.alternatives[0] && byPlayer.has(u.alternatives[0].key)));

  if (players.length > SQUAD_SIZE) warnings.push(`Found ${players.length} players; a squad has ${SQUAD_SIZE}. Some may be misreads.`);
  if (doubtful.length > 0) warnings.push(`${doubtful.length} more possible players set aside as doubtful (beyond ${SQUAD_SIZE}).`);

  const cashes = sources.map((s) => s.cash).filter((c): c is SuggestedCash => c !== null);
  const cash = cashes.sort((a, b) => RANK[b.confidence] - RANK[a.confidence])[0] ?? null;
  if (cashes.length > 1 && new Set(cashes.map((c) => c.value)).size > 1 && cash) cash.confidence = "check";

  return {
    sources,
    players,
    unmatched: remaining,
    doubtful,
    found: players.length,
    target: SQUAD_SIZE,
    cash,
    rawHints: [...new Set(sources.flatMap((s) => s.rawHints))],
    warnings,
  };
}

/** "Found 29 of 31". */
export const foundLabel = (result: ImportResult) => `Found ${result.found} of ${result.target}`;
