/**
 * Team import from a screenshot or pasted text (spike; no page uses it yet).
 * Text in, candidate players out: lib/teamImport/importTeam.ts.
 */

export type Position = "DEF" | "MID" | "RUC" | "FWD";
/** A squad line as SuperCoach labels it (Flex holds one player of any position). */
export type SectionLine = Position | "FLEX";
export type Confidence = "high" | "check" | "no match";

/** A rectangle in image pixels (OCR only). */
export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface OcrWord {
  text: string;
  box?: Box;
}

/** One line of text; words carry boxes when they came from OCR. */
export interface TextLine {
  words: OcrWord[];
}

/** One input: an OCR'd image or a block of pasted text. */
export interface TextSource {
  lines: TextLine[];
  /** Image size, when the lines came from OCR. */
  imageWidth?: number;
  imageHeight?: number;
  label?: string;
}

/** What was read from one squad tile. Anything may be missing. */
export interface TileRead {
  initial: string | null;
  surname: string | null;
  club: string | null;
  positions: Position[];
  price: number | null;
  /** "$511,500" (full) or "$511.5k" (short, to the nearest $100). */
  priceForm: "full" | "short" | null;
  /** OCR characters were corrected to read the price (O to 0 and so on). */
  priceCorrected: boolean;
  /** Probably cut off (covered by a nav bar, or no price where others have one). */
  partial: boolean;
  /** Layout hints from OCR boxes; absent for pasted text. */
  line?: SectionLine;
  bench?: boolean;
  box?: Box;
  /** The text this was read from (may hold a player's name: never log it). */
  raw: string;
}

export interface Candidate {
  /** Unique across seasons ("current:123"); playerId is that season's id. */
  key: string;
  playerId: number;
  name: string;
  team: string;
  positions: string[];
  score: number;
  nameSimilarity: number;
  /** Plain reasons, e.g. "price exact", "club differs". */
  evidence: string[];
  /** Only in last season's list. */
  previousSeasonOnly: boolean;
}

export interface TileMatch {
  read: TileRead;
  confidence: Confidence;
  best: Candidate | null;
  alternatives: Candidate[];
  /** Why it isn't high (for the report; no names). */
  reasons: string[];
  /** Where it was first read (set by importTeam). */
  origin?: TileOrigin;
}

/** Which input a tile came from and where it sits in it. */
export interface TileOrigin {
  /** 1-based input number (screenshot or text block). */
  input: number;
  /** A screenshot (OCR) rather than pasted text. */
  fromImage: boolean;
  /**
   * Reading position in that input: top to bottom, then left to right
   * (OCR boxes), or the pasted order. Null when neither is known.
   */
  order: number | null;
}

export interface SuggestedCash {
  value: number;
  confidence: Exclude<Confidence, "no match">;
  label: string;
}

export interface SourceResult {
  label?: string;
  /** False when no squad tiles were found (not a team screenshot). */
  looksLikeSquad: boolean;
  tiles: TileMatch[];
  cash: SuggestedCash | null;
  /** "Rd 12 Trades", "BOOST" and the like, as read. Never used as values. */
  rawHints: string[];
}

export interface ImportResult {
  sources: SourceResult[];
  /** One entry per player found (merged across sources), best read kept. */
  players: TileMatch[];
  /** Tiles that matched nobody (not merged). */
  unmatched: TileMatch[];
  /**
   * More than 31 found: the weakest "check" matches beyond 31 (likely
   * misreads matched to someone), for the user to confirm or drop.
   */
  doubtful: TileMatch[];
  found: number;
  target: 31;
  cash: SuggestedCash | null;
  rawHints: string[];
  warnings: string[];
}
