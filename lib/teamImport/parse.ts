import {
  cleanNameWord,
  parseCash,
  parseClub,
  parseInitial,
  parsePositions,
  parsePrice,
  parseSectionLabel,
  SURNAME_PARTICLES,
  type ParsedPrice,
} from "./tokens";
import type { Box, OcrWord, Position, SectionLine, SuggestedCash, TextLine, TextSource, TileRead } from "./types";

/**
 * Turns the lines of one source (OCR or pasted) into tile reads, a cash
 * suggestion and raw hints. With OCR boxes, tiles are put together by
 * position on the image (a price belongs to the name above it); without,
 * by reading order.
 */

type Kind = "initial" | "name" | "club" | "pos" | "price" | "section" | "bench";

interface Token {
  kind: Kind;
  text: string;
  line: number;
  index: number;
  box?: Box;
  initial?: string;
  name?: string;
  club?: string;
  positions?: Position[];
  price?: ParsedPrice;
  section?: SectionLine;
}

interface Rec {
  initial: string | null;
  surnameParts: string[];
  club: string | null;
  positions: Position[];
  price: ParsedPrice | null;
  tokens: Token[];
  line: number;
  lastKind: Kind | null;
}

export interface ParsedSource {
  reads: TileRead[];
  cash: SuggestedCash | null;
  rawHints: string[];
}

/** Splits glued words: "L.Whitfield", "$ 511,500", "$511.5 k", "Whitfield$511,500". */
function splitWords(words: OcrWord[]): OcrWord[] {
  const out: OcrWord[] = [];
  for (const word of words) {
    const pieces = word.text
      .replace(/^([A-Za-z])\.([A-Z][a-z])/, "$1. $2")
      .replace(/([a-z])(\$)/g, "$1 $2")
      .split(/\s+/)
      .filter(Boolean);
    for (const text of pieces) out.push({ text, box: word.box });
  }
  // Re-join "$" + number and number + "k".
  const joined: OcrWord[] = [];
  for (const word of out) {
    const prev = joined[joined.length - 1];
    if (prev && prev.text === "$" && /^[\dOoSlI]/.test(word.text)) {
      joined[joined.length - 1] = { text: `$${word.text}`, box: union(prev.box, word.box) };
    } else if (prev && /^[kK]$/.test(word.text) && /[\d.]$/.test(prev.text)) {
      joined[joined.length - 1] = { text: `${prev.text}k`, box: union(prev.box, word.box) };
    } else {
      joined.push(word);
    }
  }
  return joined;
}

function union(a?: Box, b?: Box): Box | undefined {
  if (!a) return b;
  if (!b) return a;
  return { x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) };
}

const CASH_LABEL = /\b(salary\s*(?:cap\s*)?(?:left|remaining|available)|remaining\s*salary|money\s*left|cash\s*(?:in\s*bank|left|remaining)?|bank(?:ed)?|budget\s*left)\b/i;
const TRADES_HINT = /\b(?:rd|round)\s*\d+\s*trades?\b(?:\s*[:\-]?\s*\d+(?:\s*\/\s*\d+)?)?|\btrades?\s*(?:left|remaining|used)?\s*[:\-]?\s*\d+(?:\s*\/\s*\d+)?/i;
const BOOST_HINT = /\bboosts?\b(?:\s*[:\-]?\s*\d+(?:\s*\/\s*\d+)?)?/i;

/** Lowercase, with OCR digits in words read as letters, for label matching. */
const labelText = (text: string) => text.replace(/1/g, "l").replace(/0/g, "o").replace(/5(?=[a-z])/gi, "s");

/** Finds the cash label and raw hints; returns the word indexes they used. */
function readHints(lines: OcrWord[][]): { cash: SuggestedCash | null; rawHints: string[]; used: Set<string> } {
  const used = new Set<string>();
  const rawHints: string[] = [];
  let cash: SuggestedCash | null = null;

  lines.forEach((words, l) => {
    const text = labelText(words.map((w) => w.text).join(" "));

    const cashMatch = CASH_LABEL.exec(text);
    if (cashMatch && !cash) {
      // The value: the first price after the label, on this line or the next.
      const labelWords = cashMatch[0].trim().split(/\s+/).length;
      const firstWord = cashMatch[0].trim().toLowerCase().split(/\s+/)[0];
      const start = words.findIndex((w) => labelText(w.text).toLowerCase().startsWith(firstWord));
      const candidates: [number, number][] = [];
      // After the label on its line, then before it ("$123.4k Salary Left"),
      // then the next line, then the one before.
      for (let i = Math.max(0, start) + labelWords; i < words.length; i++) candidates.push([l, i]);
      for (let i = Math.max(0, start) - 1; i >= 0; i--) candidates.push([l, i]);
      if (lines[l + 1]) lines[l + 1].forEach((_, i) => candidates.push([l + 1, i]));
      if (lines[l - 1]) lines[l - 1].forEach((_, i) => candidates.push([l - 1, i]));
      // With OCR boxes: the nearest money value to the label, anywhere.
      const labelBox = words[Math.max(0, start)]?.box;
      if (labelBox) {
        const h = labelBox.y1 - labelBox.y0;
        const near = lines
          .flatMap((ws, wl) => ws.map((w, wi) => ({ w, wl, wi })))
          .filter(({ w }) => w.box && parseCash(w.text))
          .map(({ w, wl, wi }) => ({ wl, wi, d: Math.hypot((w.box!.x0 + w.box!.x1) / 2 - (labelBox.x0 + labelBox.x1) / 2, (w.box!.y0 + w.box!.y1) / 2 - (labelBox.y0 + labelBox.y1) / 2) }))
          .filter(({ d }) => d < h * 12)
          .sort((a, b) => a.d - b.d);
        candidates.unshift(...near.map(({ wl, wi }) => [wl, wi] as [number, number]));
      }
      for (const [cl, ci] of candidates) {
        const price = parseCash(lines[cl][ci].text);
        if (price) {
          const exactLabel = /salary\s*(cap\s*)?left|cash\s*in\s*bank/i.test(cashMatch[0]) && !/\d/.test(words.slice(start, start + labelWords).map((w) => w.text).join(""));
          cash = { value: price.value, confidence: exactLabel && !price.corrected ? "high" : "check", label: cashMatch[0].trim() };
          for (let i = Math.max(0, start); i < Math.max(0, start) + labelWords; i++) used.add(`${l}:${i}`);
          used.add(`${cl}:${ci}`);
          break;
        }
      }
    }

    const original = words.map((w) => w.text).join(" ");
    for (const pattern of [TRADES_HINT, BOOST_HINT]) {
      const m = pattern.exec(original);
      if (!m) continue;
      rawHints.push(m[0].trim());
      // Mark the words the hint used.
      const hintWords = m[0].trim().toLowerCase().split(/\s+/);
      words.forEach((w, i) => {
        if (hintWords.includes(w.text.toLowerCase())) used.add(`${l}:${i}`);
      });
    }
  });

  return { cash, rawHints, used };
}

function classify(word: OcrWord, line: number, index: number): Token | null {
  const base = { text: word.text, line, index, box: word.box };
  const section = parseSectionLabel(word.text);
  if (section === "BENCH") return { ...base, kind: "bench" };
  if (section && /^[A-Z]/.test(word.text) && word.text.length > 3) return { ...base, kind: "section", section };
  const initial = parseInitial(word.text);
  if (initial) return { ...base, kind: "initial", initial };
  const price = parsePrice(word.text);
  if (price) return { ...base, kind: "price", price };
  const positions = parsePositions(word.text);
  if (positions) return { ...base, kind: "pos", positions };
  const club = parseClub(word.text);
  if (club) return { ...base, kind: "club", club };
  const name = cleanNameWord(word.text);
  if (name && /^[A-Z]/.test(name) && /[a-z]/.test(word.text)) return { ...base, kind: "name", name };
  return null;
}

const newRec = (line: number): Rec => ({
  initial: null,
  surnameParts: [],
  club: null,
  positions: [],
  price: null,
  tokens: [],
  line,
  lastKind: null,
});

function add(rec: Rec, token: Token) {
  rec.tokens.push(token);
  rec.lastKind = token.kind;
  if (token.kind === "initial") rec.initial = token.initial!;
  if (token.kind === "name") rec.surnameParts.push(token.name!);
  if (token.kind === "club" && !rec.club) rec.club = token.club!;
  if (token.kind === "pos") rec.positions = [...new Set([...rec.positions, ...token.positions!])];
  if (token.kind === "price" && !rec.price) rec.price = token.price!;
}

/** Reading order (pasted text): a tile is name, then club, positions, price. */
function groupByOrder(tokenLines: Token[][]): { recs: Rec[]; lineOf: Map<Rec, SectionLine | undefined>; benchOf: Map<Rec, boolean> } {
  const recs: Rec[] = [];
  const lineOf = new Map<Rec, SectionLine | undefined>();
  const benchOf = new Map<Rec, boolean>();
  let cur: Rec | null = null;
  let section: SectionLine | undefined;
  let bench = false;
  let previousLineRecs: Rec[] = [];

  const start = (line: number) => {
    cur = newRec(line);
    recs.push(cur);
    lineOf.set(cur, section);
    benchOf.set(cur, bench);
    return cur;
  };

  tokenLines.forEach((tokens, l) => {
    // A row of prices under a row of names: one price per name, in order.
    const prices = tokens.filter((t) => t.kind === "price");
    const waiting = previousLineRecs.filter((r) => !r.price);
    if (prices.length >= 2 && prices.length === tokens.length && waiting.length === prices.length) {
      waiting.forEach((r, i) => add(r, prices[i]));
      previousLineRecs = [];
      return;
    }

    const started: Rec[] = [];
    tokens.forEach((token, i) => {
      const previous = tokens[i - 1];
      const c = cur as Rec | null;
      switch (token.kind) {
        case "section":
          section = token.section;
          bench = false;
          return;
        case "bench":
          bench = true;
          return;
        case "initial":
          if (!c || c.surnameParts.length > 0 || c.price || c.initial) started.push(start(l));
          add(cur!, token);
          return;
        case "name": {
          const sameLineJoin =
            c &&
            previous?.kind === "name" &&
            c.line === l &&
            !c.price &&
            SURNAME_PARTICLES.has(c.surnameParts[c.surnameParts.length - 1]?.toLowerCase() ?? "");
          if (sameLineJoin) {
            add(c!, token);
            return;
          }
          if (!c || c.surnameParts.length > 0 || c.price || c.club || (c.positions.length > 0 && !c.initial)) {
            started.push(start(l));
          }
          add(cur!, token);
          return;
        }
        default:
          if (!c || (token.kind === "price" && c.price)) {
            started.push(start(l));
          }
          add(cur!, token);
      }
    });
    previousLineRecs = started;
  });

  return { recs, lineOf, benchOf };
}

const height = (b: Box) => b.y1 - b.y0;
const centerX = (b: Box) => (b.x0 + b.x1) / 2;
const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
};

/** By position on the image: names side by side on a line are separate tiles. */
function groupBySpace(tokenLines: Token[][]): { recs: Rec[]; lineOf: Map<Rec, SectionLine | undefined>; benchOf: Map<Rec, boolean> } {
  const all = tokenLines.flat();
  const h = median(all.map((t) => height(t.box!))) || 10;
  const recs: Rec[] = [];

  // 1. Names: an initial and surname words side by side (by position, as
  //    sparse OCR puts most words on lines of their own).
  const nameTokens = all
    .filter((t) => t.kind === "initial" || t.kind === "name")
    .sort((a, b) => a.box!.y0 - b.box!.y0 || a.box!.x0 - b.box!.x0);
  const rows: Token[][] = [];
  for (const token of nameTokens) {
    const row = rows.find((r) => {
      const b = r[0].box!;
      return Math.min(b.y1, token.box!.y1) - Math.max(b.y0, token.box!.y0) > Math.min(height(b), height(token.box!)) * 0.5;
    });
    if (row) row.push(token);
    else rows.push([token]);
  }
  for (const row of rows) {
    row.sort((a, b) => a.box!.x0 - b.box!.x0);
    let cur: Rec | null = null;
    let lastBox: Box | null = null;
    for (const token of row) {
      const gap = lastBox ? token.box!.x0 - lastBox.x1 : Infinity;
      const joins = cur && gap < h * 1.2 && !(token.kind === "initial" && cur.surnameParts.length > 0);
      if (!joins) {
        cur = newRec(token.line);
        recs.push(cur);
      }
      add(cur!, token);
      lastBox = token.box!;
    }
  }

  const recBox = (r: Rec) => r.tokens.map((t) => t.box!).reduce((a, b) => union(a, b)!);

  // 2. Club, positions and price: to the name above them, or to the left on
  //    the same line (desktop rows). Closest first; one price per name.
  const extras = all.filter((t) => t.kind === "club" || t.kind === "pos" || t.kind === "price");
  const pairs: { token: Token; rec: Rec; cost: number }[] = [];
  for (const token of extras) {
    const b = token.box!;
    for (const rec of recs) {
      const r = recBox(rec);
      const sameLine = Math.min(b.y1, r.y1) - Math.max(b.y0, r.y0) > h * 0.5;
      if (sameLine && b.x0 >= r.x1) {
        // Desktop rows: the nearest name to the left on the same line.
        const gap = (b.x0 - r.x1) / h;
        if (gap < 60) pairs.push({ token, rec, cost: 0.2 + gap / 60 });
        continue;
      }
      const dy = (b.y0 - r.y1) / h;
      const dx = Math.abs(centerX(b) - centerX(r)) / h;
      const width = Math.max(r.x1 - r.x0, b.x1 - b.x0) / h;
      if (dy > -0.3 && dy < 5 && dx < width * 0.75 + 1) pairs.push({ token, rec, cost: Math.max(dy, 0) + dx * 0.5 });
    }
  }
  pairs.sort((a, b) => a.cost - b.cost);
  const placed = new Set<Token>();
  for (const { token, rec } of pairs) {
    if (placed.has(token)) continue;
    if (token.kind === "price" && rec.price) continue;
    if (token.kind === "club" && rec.club) continue;
    add(rec, token);
    placed.add(token);
  }

  // 3. Hints: the section label above, and the bench column.
  const sections = all.filter((t) => t.kind === "section");
  const benchLabel = all.find((t) => t.kind === "bench");
  const lineOf = new Map<Rec, SectionLine | undefined>();
  const benchOf = new Map<Rec, boolean>();
  for (const rec of recs) {
    const r = recBox(rec);
    const above = sections.filter((s) => s.box!.y0 <= r.y0 + h * 0.5).sort((a, b) => b.box!.y0 - a.box!.y0)[0];
    lineOf.set(rec, above?.section);
    if (benchLabel) benchOf.set(rec, centerX(r) >= benchLabel.box!.x0 - h * 2);
  }
  return { recs, lineOf, benchOf };
}

export function parseSource(source: TextSource): ParsedSource {
  const wordLines = source.lines.map((line) => splitWords(line.words));
  const { cash, rawHints, used } = readHints(wordLines);

  const tokenLines = wordLines.map((words, l) =>
    words.flatMap((w, i) => {
      if (used.has(`${l}:${i}`)) return [];
      const token = classify(w, l, i);
      return token ? [token] : [];
    }),
  );

  const spatial = wordLines.flat().length > 0 && wordLines.flat().every((w) => w.box);
  const { recs, lineOf, benchOf } = spatial ? groupBySpace(tokenLines) : groupByOrder(tokenLines);

  // A tile needs a surname, or an initial with a price.
  const tiles = recs.filter((r) => r.surnameParts.length > 0 || (r.initial && r.price));
  const withPrice = tiles.filter((r) => r.price).length;
  const mostHavePrices = tiles.length >= 4 && withPrice >= tiles.length / 2;

  const reads = tiles.map((r): TileRead => {
    const box = r.tokens.every((t) => t.box) ? r.tokens.map((t) => t.box!).reduce((a, b) => union(a, b)!) : undefined;
    const nearBottom = !!(box && source.imageHeight && box.y1 > source.imageHeight * 0.92);
    const read: TileRead = {
      initial: r.initial,
      surname: r.surnameParts.length > 0 ? r.surnameParts.join(" ") : null,
      club: r.club,
      positions: r.positions,
      price: r.price?.value ?? null,
      priceForm: r.price?.form ?? null,
      priceCorrected: r.price?.corrected ?? false,
      partial: (mostHavePrices && !r.price) || (nearBottom && !r.price),
      raw: r.tokens.map((t) => t.text).join(" "),
    };
    if (box) read.box = box;
    const line = lineOf.get(r);
    if (line) read.line = line;
    if (benchOf.has(r)) read.bench = benchOf.get(r);
    return read;
  });

  return { reads, cash, rawHints };
}

/** Pasted text to lines of words. */
export function textToSource(text: string, label?: string): TextSource {
  return {
    label,
    lines: text
      .split(/\r?\n/)
      .map((line) => ({ words: line.split(/\s+/).filter(Boolean).map((t) => ({ text: t })) }))
      .filter((l) => l.words.length > 0),
  };
}

export type { TextLine };

