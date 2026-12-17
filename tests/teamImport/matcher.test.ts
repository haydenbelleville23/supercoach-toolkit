import { describe, expect, it } from "vitest";

import { boostContrast } from "@/lib/teamImport/contrast";
import { foundLabel, importTeam } from "@/lib/teamImport/importTeam";
import { buildPool, matchReads } from "@/lib/teamImport/match";
import { parseSource, textToSource } from "@/lib/teamImport/parse";
import { parseCash, parseClub, parsePositions, parsePrice } from "@/lib/teamImport/tokens";
import type { TextSource, TileMatch } from "@/lib/teamImport/types";
import { getPlayers } from "@/lib/players";
import type { Player } from "@/types/player";

/**
 * Team import spike: reading squad tiles from noisy text and matching them
 * to players. Synthetic lines only (no screenshots), on the 2026 list.
 */

const players = getPlayers();
const pool = buildPool(players);
const byName = (name: string) => players.find((p) => p.name === name)!;

/** Matches pasted text; returns the tiles. */
function read(text: string): TileMatch[] {
  return matchReads(parseSource(textToSource(text)).reads, pool);
}
const one = (text: string) => {
  const tiles = read(text);
  expect(tiles).toHaveLength(1);
  return tiles[0];
};

describe("prices", () => {
  it("reads full and short prices, and OCR slips", () => {
    expect(parsePrice("$511,500")).toEqual({ value: 511_500, form: "full", corrected: false });
    expect(parsePrice("511500")).toMatchObject({ value: 511_500, form: "full" });
    expect(parsePrice("$511.500")).toMatchObject({ value: 511_500 });
    expect(parsePrice("$511.5k")).toEqual({ value: 511_500, form: "short", corrected: false });
    expect(parsePrice("$430k")).toMatchObject({ value: 430_000, form: "short" });
    expect(parsePrice("$99.1k")).toMatchObject({ value: 99_100, form: "short" });
    expect(parsePrice("$5l1,5OO")).toEqual({ value: 511_500, form: "full", corrected: true });
    expect(parsePrice("S511,500")).toMatchObject({ value: 511_500, corrected: true });
    expect(parsePrice("5511,500")).toMatchObject({ value: 511_500, corrected: true });
    expect(parsePrice("$9O.1k")).toMatchObject({ value: 90_100, corrected: true });
    // A short price whose "k" was lost.
    expect(parsePrice("$271.7")).toMatchObject({ value: 271_700, form: "short", corrected: true });
  });

  it("isn't fooled by words or small numbers", () => {
    for (const word of ["SOS", "Whitfield", "112", "BE", "$45", "Rd12", "2/2"]) expect(parsePrice(word)).toBeNull();
  });

  it("clubs and positions, with OCR slips", () => {
    expect(parseClub("GWS")).toBe("GWS");
    expect(parseClub("GW5")).toBe("GWS");
    expect(parseClub("Hill")).toBeNull();
    expect(parsePositions("DEF/MID")).toEqual(["DEF", "MID"]);
    expect(parsePositions("MlD")).toEqual(["MID"]);
    expect(parsePositions("Mid")).toBeNull();
  });
});

describe("matching", () => {
  it("O/0 and l/1 confusion in the name and price still matches at high", () => {
    const m = one("L. Wh1tfie1d GWS $5l1,5OO");
    expect(m.best?.name).toBe("Lachie Whitfield");
    expect(m.confidence).toBe("high");
    expect(m.best?.evidence).toContain("price exact");
  });

  it("a missing price: matched, high alone, check when the others have prices", () => {
    expect(one("L. Whitfield GWS DEF")).toMatchObject({ confidence: "high", best: { name: "Lachie Whitfield" } });

    const tiles = read(["B. Hill STK $563,400", "N. Long COL $345,000", "L. Ryan FRE $409,900", "L. Whitfield GWS DEF"].join("\n"));
    expect(tiles[3].best?.name).toBe("Lachie Whitfield");
    expect(tiles[3].read.partial).toBe(true);
    expect(tiles[3].confidence).toBe("check");
    expect(tiles[3].reasons).toContain("tile partly read");
  });

  it("a duplicate surname is resolved by club", () => {
    // Bobby Hill (COL) and Bradley Hill (STK): same initial.
    const m = one("B. Hill STK");
    expect(m.best?.name).toBe("Bradley Hill");
    expect(m.confidence).toBe("high");
    expect(m.alternatives[0].name).toBe("Bobby Hill");
  });

  it("a duplicate surname is resolved by price", () => {
    const m = one(`B. Hill $${byName("Bobby Hill").price.toLocaleString("en-AU")}`);
    expect(m.best?.name).toBe("Bobby Hill");
    expect(m.confidence).toBe("high");
  });

  it("a duplicate surname with nothing else to go on is check", () => {
    const m = one("Hill");
    expect(m.best?.name).toMatch(/Hill$/);
    expect(m.confidence).toBe("check");
    expect(m.reasons).toContain("close alternative");
  });

  it("an unknown name is no match", () => {
    const m = one("Q. Zzyzxbottom WCE $250,000");
    expect(m.confidence).toBe("no match");
    expect(m.best).toBeNull();
  });

  it("hyphenated and apostrophe names, as OCR writes them", () => {
    expect(one("A. Neal-Bullen ADE $360,400").best?.name).toBe("Alex Neal-Bullen");
    expect(one("A. NealBullen ADE").best?.name).toBe("Alex Neal-Bullen");
    expect(one("B. O'Brien PTA").best?.name).toBe("Balyn O'Brien");
    expect(one("B. 0’Brien PTA").best?.name).toBe("Balyn O'Brien");
  });

  it("dual positions count as a match for either", () => {
    const m = one("B. Hill MID/FWD $563.4k");
    expect(m.best?.name).toBe("Bradley Hill");
    expect(m.best?.evidence).toEqual(expect.arrayContaining(["position", "price exact"]));
  });

  it("a price from before or after a round supports the match", () => {
    const whitfield = byName("Lachie Whitfield");
    const earlier = whitfield.history.find((h) => h.price !== whitfield.price)!.price!;
    const m = one(`L. Whitfield $${earlier.toLocaleString("en-AU")}`);
    expect(m.best?.name).toBe("Lachie Whitfield");
    expect(m.best?.evidence).toContain("price exact");
    // A price that's only close supports the match but isn't "exact".
    const near = one("L. Whitfield $523,700");
    expect(near.best?.name).toBe("Lachie Whitfield");
    expect(near.best?.evidence).not.toContain("price exact");
  });

  it("a player who changed clubs matches on last season's club (seasons linked by Champion Data id)", () => {
    const base = byName("Lachie Whitfield");
    // Ids are per season: the same player has a different id each year.
    const now: Player = { ...base, id: 9001, championDataId: "777", name: "Test Mover", team: "COL", price: 300_000, history: [] };
    const last: Player = { ...base, id: 12, championDataId: "777", name: "Test Mover", team: "MEL", price: 250_000, history: [] };
    const movers = buildPool([now], [last]);
    const [m] = matchReads(parseSource(textToSource("T. Mover MEL $250,000")).reads, movers);
    expect(m.best).toMatchObject({ name: "Test Mover", playerId: 9001, key: "current:9001", previousSeasonOnly: false });
    expect(m.best?.evidence).toEqual(expect.arrayContaining(["last season's club", "price exact"]));
    expect(movers).toHaveLength(1);
    expect(m.confidence).toBe("high");
  });

  it("two tiles can't be the same player: the weaker moves to its next choice", () => {
    const tiles = read(["B. Hill STK $563,400", "B. Hill"].join("\n"));
    expect(tiles[0].best?.name).toBe("Bradley Hill");
    expect(tiles[1].best?.name).toBe("Bobby Hill");
    expect(tiles[1].confidence).toBe("check");
  });
});

describe("noisy layouts in pasted text", () => {
  it("merged lines: two tiles on one line", () => {
    const tiles = read("L. Whitfield $511.5k B. Hill STK $563.4k");
    expect(tiles.map((t) => t.best?.name)).toEqual(["Lachie Whitfield", "Bradley Hill"]);
  });

  it("split lines: name, club and price on separate lines", () => {
    expect(one("L.\nWhitfield\nGWS DEF\n$511,500")).toMatchObject({ confidence: "high", best: { name: "Lachie Whitfield" } });
  });

  it("a row of names over a row of prices", () => {
    const tiles = read("L. Whitfield B. Hill\n$511.5k $563.4k");
    expect(tiles.map((t) => [t.best?.name, t.read.price])).toEqual([
      ["Lachie Whitfield", 511_500],
      ["Bradley Hill", 563_400],
    ]);
  });

  it("section labels give a line hint; the bench label marks bench tiles", () => {
    const tiles = read("Defenders\nL. Whitfield $511.5k\nBench\nL. Ryan FRE $409.9k\nForwards\nB. Hill $563.4k");
    expect(tiles.map((t) => [t.read.line, t.read.bench])).toEqual([
      ["DEF", false],
      ["DEF", true],
      ["FWD", false],
    ]);
  });
});

describe("cash and hints", () => {
  it("Salary Left becomes a suggested cash value; trades and boost cards stay raw hints", () => {
    const parsed = parseSource(textToSource("Salary Left $123.4k\nRd 12 Trades 2\nBOOST\nL. Whitfield $511.5k"));
    expect(parsed.cash).toEqual({ value: 123_400, confidence: "high", label: "Salary Left" });
    expect(parsed.rawHints).toEqual(["Rd 12 Trades 2", "BOOST"]);
    expect(parsed.reads).toHaveLength(1);
  });

  it("cash can be small, and printed before its label", () => {
    expect(parseCash("$4.3k")).toMatchObject({ value: 4_300 });
    expect(parseCash("$0")).toMatchObject({ value: 0 });
    expect(parseCash("43")).toBeNull();
    expect(parseSource(textToSource("$4.3k Salary Left\nL. Whitfield $511.5k")).cash).toMatchObject({ value: 4_300, confidence: "high" });
  });

  it("an OCR-corrected cash value is check", () => {
    expect(parseSource(textToSource("Salary Left $l23.4k")).cash).toMatchObject({ value: 123_400, confidence: "check" });
  });
});

describe("screenshots (OCR boxes)", () => {
  // Two tiles side by side, prices under the names; a bench column at the right.
  const word = (text: string, x0: number, y0: number, w = 60): { text: string; box: { x0: number; y0: number; x1: number; y1: number } } => ({
    text,
    box: { x0, y0, x1: x0 + w, y1: y0 + 20 },
  });
  const source: TextSource = {
    imageWidth: 600,
    imageHeight: 400,
    lines: [
      { words: [word("Defenders", 10, 10, 100), word("Bench", 450, 10)] },
      { words: [word("L.", 10, 50, 15), word("Whitfield", 30, 50, 90), word("L.", 200, 50, 15), word("Ryan", 220, 50), word("B.", 450, 50, 15), word("Hill", 470, 50)] },
      { words: [word("$511.5k", 20, 75, 70), word("$409.9k", 210, 75, 70), word("$563.4k", 460, 75, 70)] },
      { words: [word("Flex", 10, 300)] },
      // Cut off by the nav bar: name only, at the very bottom.
      { words: [word("N.", 10, 370, 15), word("Long", 30, 370)] },
    ],
  };

  it("prices go to the name above; section and bench hints come from the labels", () => {
    const tiles = matchReads(parseSource(source).reads, pool);
    expect(tiles.map((t) => [t.best?.name, t.read.price, t.read.line, t.read.bench])).toEqual([
      ["Lachie Whitfield", 511_500, "DEF", false],
      ["Luke Ryan", 409_900, "DEF", false],
      ["Bradley Hill", 563_400, "DEF", true],
      ["Ned Long", null, "FLEX", false],
    ]);
    // The covered tile is returned as check, not dropped.
    expect(tiles[3]).toMatchObject({ confidence: "check", read: { partial: true } });
  });
});

describe("importing 1 to 3 sources", () => {
  const squadText = (names: string[]) => names.map((n) => {
    const p = byName(n);
    const [first, ...rest] = p.name.split(" ");
    return `${first[0]}. ${rest.join(" ")} ${p.team} $${p.price.toLocaleString("en-AU")}`;
  });

  it("players in more than one source count once", () => {
    const a = squadText(["Lachie Whitfield", "Bradley Hill", "Luke Ryan", "Ned Long", "Alex Neal-Bullen"]).join("\n");
    const b = squadText(["Bradley Hill", "Luke Ryan", "Bobby Hill", "Balyn O'Brien", "Lachie Whitfield"]).join("\n");
    const result = importTeam([a, b], { players, pool });
    expect(result.found).toBe(7);
    expect(foundLabel(result)).toBe("Found 7 of 31");
    expect(result.warnings).toEqual([]);
  });

  it("more than 31 found: the weakest checks beyond 31 are set aside as doubtful", () => {
    // 31 exact lines plus two surname-only reads of other players.
    const squad = players.filter((p) => p.price > 150_000).slice(0, 31);
    const lines = squad.map((p) => {
      const [first, ...rest] = p.name.split(" ");
      return `${first[0]}. ${rest.join(" ")} ${p.team} $${p.price.toLocaleString("en-AU")}`;
    });
    const result = importTeam([[...lines, "Whitfeld", "Neal-Bulen"].join("\n")], { players, pool });
    expect(result.found).toBe(31);
    expect(result.doubtful.length).toBeGreaterThan(0);
    // Every real squad player survives the cap.
    const kept = new Set(result.players.map((m) => m.best!.playerId));
    expect(squad.every((p) => kept.has(p.id))).toBe(true);
    expect(result.warnings.join(" ")).toMatch(/doubtful/);
  });

  it("text that isn't a squad is flagged", () => {
    const result = importTeam(["Preheat the oven to 180 degrees.\nMix flour and sugar."], { players, pool });
    expect(result.sources[0].looksLikeSquad).toBe(false);
    expect(result.found).toBe(0);
    expect(result.warnings[0]).toMatch(/no squad tiles found/);
  });

  it("takes 1 to 3 inputs", () => {
    expect(() => importTeam([], { players, pool })).toThrow();
    expect(() => importTeam(["a", "b", "c", "d"], { players, pool })).toThrow();
  });
});

describe("image preparation", () => {
  it("boost turns mid-grey name bars black and keeps white text white", () => {
    // White text (255) on a blue bar (~80 grey), dark price (30) on white.
    expect([...boostContrast(Uint8Array.from([255, 80, 30, 250]))]).toEqual([255, 0, 0, 240]);
  });
});
