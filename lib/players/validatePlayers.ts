import type { Player, PlayerHistoryRow } from "@/types/player";

/**
 * Runtime check of a players-normalised.json file against the Player type
 * (types/player.ts). The app imports the file with a cast; the builders
 * run this first so a malformed file is never written.
 */
export function validatePlayers(value: unknown): { players: Player[]; errors: string[] } {
  const errors: string[] = [];
  if (!Array.isArray(value)) return { players: [], errors: ["The players file isn't an array."] };

  const isNum = (v: unknown) => typeof v === "number" && Number.isFinite(v);
  const isStr = (v: unknown) => typeof v === "string";
  const isNumOrNull = (v: unknown) => v === null || isNum(v);
  const isStrOrNull = (v: unknown) => v === null || isStr(v);

  value.forEach((raw, index) => {
    const p = raw as Partial<Record<keyof Player, unknown>>;
    const where = `player ${isNum(p?.id) ? p.id : `#${index}`}`;
    const fail = (field: string) => errors.push(`${where}: "${field}" is missing or the wrong type.`);

    if (!p || typeof p !== "object") return void errors.push(`${where}: not an object.`);
    if (!isNum(p.id) || !Number.isInteger(p.id)) fail("id");
    if (!isStrOrNull(p.championDataId)) fail("championDataId");
    for (const field of ["name", "team", "teamName"] as const) if (!isStr(p[field])) fail(field);
    if (!Array.isArray(p.positions) || !p.positions.every(isStr)) fail("positions");
    for (const field of ["games", "average", "average3", "average5", "previousGames", "previousAverage"] as const) {
      if (!isNum(p[field])) fail(field);
    }
    if (!isNumOrNull(p.breakeven)) fail("breakeven");
    if (!isNum(p.price) || (p.price as number) <= 0) errors.push(`${where}: no price.`);
    if (!Array.isArray(p.recentScores) || !p.recentScores.every(isNum)) fail("recentScores");
    if (!isNumOrNull(p.ownership)) fail("ownership");
    if (typeof p.active !== "boolean") fail("active");
    if (!isStrOrNull(p.availability)) fail("availability");

    if (!Array.isArray(p.history)) {
      fail("history");
    } else {
      p.history.forEach((row: Partial<PlayerHistoryRow>, i: number) => {
        const ok =
          row &&
          isNum(row.round) &&
          isNumOrNull(row.score) &&
          isNumOrNull(row.price) &&
          isNumOrNull(row.priceChange) &&
          isNum(row.games) &&
          isStrOrNull(row.opponent) &&
          (row.homeAway === null || row.homeAway === "H" || row.homeAway === "A");
        if (!ok) errors.push(`${where}: history row ${i} is malformed.`);
      });
    }
  });

  const seen = new Set<number>();
  for (const p of value as { id?: unknown }[]) {
    if (typeof p?.id === "number") {
      if (seen.has(p.id)) errors.push(`player ${p.id}: duplicate id.`);
      seen.add(p.id);
    }
  }

  return { players: errors.length === 0 ? (value as Player[]) : [], errors };
}

/** The latest round with a published price in a player's history, or null. */
export function latestHistoryPriceRound(player: Pick<Player, "history">): number | null {
  const rounds = player.history.filter((row) => row.price !== null).map((row) => row.round);
  return rounds.length === 0 ? null : Math.max(...rounds);
}
