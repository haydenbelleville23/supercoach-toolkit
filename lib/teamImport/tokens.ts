import type { Position, SectionLine } from "./types";

/**
 * Reading single words from noisy OCR text: prices ("$511,500", "$511.5k",
 * "S11,5OO"), club codes, positions, initials and surname words.
 */

/** OCR letters that are really digits, inside a number. */
const DIGIT_FIXES: Record<string, string> = {
  O: "0", o: "0", Q: "0", D: "0", U: "0",
  l: "1", I: "1", i: "1", "|": "1", "!": "1", L: "1",
  S: "5", s: "5", B: "8", Z: "2", z: "2", g: "9", G: "6", b: "6",
};

/** OCR digits that are really letters, inside a name. */
const LETTER_FIXES: Record<string, string> = { "0": "o", "1": "l", "5": "s", "8": "b", "|": "l", "6": "b", "4": "a" };

export interface ParsedPrice {
  value: number;
  form: "full" | "short";
  corrected: boolean;
}

const MIN_PRICE = 50_000;
const MAX_PRICE = 1_500_000;

/** Cash can be any amount ("$0", "$4.3k"); prices are $50k and up. */
export const parseCash = (word: string) => (/^\$|[kK]$/.test(word.trim()) ? parsePrice(word, 0) : null);

/**
 * A price in one word (or two: "$511.5" "k"). Accepts "$511,500", "511500",
 * "$511.500", "$511.5k", "$430k", "$99.1k", and OCR slips (O/0, l/1, S/5,
 * B/8, a "$" read as "S" or "5"). Short prices round to the nearest $100.
 */
export function parsePrice(word: string, min = MIN_PRICE): ParsedPrice | null {
  let text = word.trim().replace(/[’'`]/g, "");
  const short = /[kK]$/.test(text);
  if (short) text = text.slice(0, -1);
  let dollar = false;
  if (text.startsWith("$")) {
    dollar = true;
    text = text.slice(1);
  }
  text = text.replace(/[,.]$/, "");
  if (!text) return null;

  // Needs mostly digits already, so words aren't read as numbers.
  const realDigits = (text.match(/\d/g) ?? []).length;
  const chars = text.replace(/[,.\s]/g, "").length;
  if (realDigits < (min < MIN_PRICE && (dollar || short) ? 1 : 2) || realDigits < chars * 0.5) return null;

  let corrected = false;
  let fixed = "";
  for (const ch of text) {
    if (/[\d,.]/.test(ch)) fixed += ch;
    else if (DIGIT_FIXES[ch] !== undefined) {
      fixed += DIGIT_FIXES[ch];
      corrected = true;
    } else return null;
  }

  // "$271.7": a short price whose "k" was lost.
  const lostK = !short && dollar && /^\d{2,3}\.\d$/.test(fixed);
  if (short || lostK) {
    const thousands = Number(fixed.replace(/,/g, "."));
    if (!Number.isFinite(thousands)) return null;
    const value = Math.round((thousands * 1000) / 100) * 100;
    return value >= min && value <= MAX_PRICE ? { value, form: "short", corrected: corrected || lostK } : null;
  }

  let digits = fixed.replace(/[,.]/g, "");
  // "$" read as "S" (fixed to 5) or "5": a 7-digit price starting with 5.
  if (!dollar && digits.length === 7 && /^[S5$]/.test(text) && Number(digits.slice(1)) >= min) {
    digits = digits.slice(1);
    corrected = true;
  }
  if (digits.length < (min < MIN_PRICE ? 1 : 5) || digits.length > 7) return null;
  const value = Number(digits);
  // Full prices are whole hundreds; anything else is a misread digit.
  if (value % 100 !== 0 && digits.length === 6) return { value, form: "full", corrected: true };
  return value >= min && value <= MAX_PRICE ? { value, form: "full", corrected } : null;
}

/** Club codes and the other spellings SuperCoach and OCR produce. */
const CLUB_ALIASES: Record<string, string> = {
  ADE: "ADE", ADL: "ADE", ADEL: "ADE", CROWS: "ADE",
  BRL: "BRL", BRI: "BRL", BL: "BRL", BRIS: "BRL", LIONS: "BRL",
  CAR: "CAR", CARL: "CAR", BLUES: "CAR",
  COL: "COL", COLL: "COL", PIES: "COL",
  ESS: "ESS", BOMBERS: "ESS",
  FRE: "FRE", FREO: "FRE", DOCKERS: "FRE",
  GEE: "GEE", GEEL: "GEE", CATS: "GEE",
  GCS: "GCS", GC: "GCS", GCFC: "GCS", SUNS: "GCS",
  GWS: "GWS", GIA: "GWS", GIANTS: "GWS",
  HAW: "HAW", HAWKS: "HAW",
  MEL: "MEL", DEMONS: "MEL",
  NTH: "NTH", NM: "NTH", NMFC: "NTH", KAN: "NTH", NOR: "NTH",
  PTA: "PTA", PA: "PTA", POR: "PTA", PORT: "PTA", PAFC: "PTA",
  RIC: "RIC", RICH: "RIC", TIGERS: "RIC",
  STK: "STK", SK: "STK", STKILDA: "STK", SAINTS: "STK",
  SYD: "SYD", SWANS: "SYD",
  WBD: "WBD", WB: "WBD", BUL: "WBD", DOGS: "WBD",
  WCE: "WCE", WC: "WCE", EAG: "WCE", EAGLES: "WCE",
};

/** A club code ("GWS", "GW5", "G.W.S"); only all-capitals words count. */
export function parseClub(word: string): string | null {
  const bare = word.replace(/[.\-()[\]]/g, "");
  if (bare.length < 2 || bare.length > 7) return null;
  // Names are "Whitfield", codes are "GWS": codes are written in capitals.
  if (bare !== bare.toUpperCase() || !/[A-Z]/.test(bare)) return null;
  const fixed = bare.replace(/0/g, "O").replace(/5/g, "S").replace(/1/g, "I").replace(/8/g, "B");
  if (/[^A-Z]/.test(fixed)) return null;
  // Two-letter aliases are too easy to hit by chance unless the word is exact.
  if (fixed.length === 2 && bare !== fixed) return null;
  return CLUB_ALIASES[fixed] ?? null;
}

const POSITION_WORDS: Record<string, Position> = {
  DEF: "DEF", DEFENDER: "DEF", DEE: "DEF", OEF: "DEF",
  MID: "MID", MIDFIELDER: "MID",
  RUC: "RUC", RUCK: "RUC", RUK: "RUC",
  FWD: "FWD", FWO: "FWD", FOR: "FWD", FORWARD: "FWD", FWB: "FWD",
};

/** "DEF", "DEF/MID", "MID-FWD", "MlD" (OCR); capitals only. */
export function parsePositions(word: string): Position[] | null {
  const bare = word.replace(/[.,()]/g, "");
  if (bare.length < 3) return null;
  // Capitals only; "MlD" (a lower-case l inside a capital word) is an OCR I.
  if (bare !== bare.toUpperCase() && !/^[A-Z/]+l[A-Z/]*$/.test(bare)) return null;
  const fixed = bare.replace(/l/g, "I").replace(/1/g, "I").replace(/0/g, "O").toUpperCase();
  const parts = fixed.split(/[/\\|\-+]/).filter(Boolean);
  if (parts.length === 0 || parts.length > 2) return null;
  const positions = parts.map((p) => POSITION_WORDS[p]);
  if (positions.some((p) => p === undefined)) {
    // "DEFMID": two codes run together.
    if (parts.length === 1 && fixed.length === 6) {
      const a = POSITION_WORDS[fixed.slice(0, 3)];
      const b = POSITION_WORDS[fixed.slice(3)];
      if (a && b) return [a, b];
    }
    return null;
  }
  return [...new Set(positions as Position[])];
}

/** Section labels on the team page, and the bench column's label. */
export function parseSectionLabel(word: string): SectionLine | "BENCH" | null {
  const w = word.toLowerCase().replace(/[^a-z]/g, "");
  if (/^defenders?$/.test(w) || w === "defence") return "DEF";
  if (/^midfielders?$/.test(w) || w === "midfield") return "MID";
  if (/^rucks?$/.test(w) || w === "ruckmen") return "RUC";
  if (/^forwards?$/.test(w)) return "FWD";
  if (w === "flex" || w === "utility") return "FLEX";
  if (w === "bench" || w === "interchange") return "BENCH";
  return null;
}

/** Words on a team page that are never part of a name. */
const NOT_NAMES = new Set(
  (
    "defenders defender defence midfielders midfielder midfield rucks ruck ruckmen forwards forward flex utility " +
    "bench interchange salary left cap remaining trades trade boost boosts rd round captain vice team home " +
    "leagues league stats players player score scores points pts rank total save share my emergency emg avg " +
    "price prices change value bank cash field on off supercoach afl the and of be bye tbc rookie view edit " +
    "next back menu settings classic draft live news fixture lockout locked swap swaps out in your x2 overall"
  ).split(" "),
);

/** A name word, with OCR digits fixed: "Wh1tfield" to "Whitfield". */
export function cleanNameWord(word: string): string | null {
  const stripped = word.replace(/^[^A-Za-z0-9’'|]+|[^A-Za-z0-9’'|]+$/g, "").replace(/’/g, "'");
  if (stripped.length < 2) return null;
  const letters = (stripped.match(/[A-Za-z]/g) ?? []).length;
  if (letters < stripped.replace(/['-]/g, "").length * 0.6) return null;
  let fixed = "";
  for (const ch of stripped) fixed += /[A-Za-z'-]/.test(ch) ? ch : (LETTER_FIXES[ch] ?? "");
  // OCR's "rn" for "m" and stray apostrophes are left to the fuzzy match.
  if (!/^[A-Za-z][A-Za-z'-]*[A-Za-z]$/.test(fixed)) return null;
  if (NOT_NAMES.has(fixed.toLowerCase())) return null;
  return fixed[0].toUpperCase() + fixed.slice(1);
}

/** "L." "L," "L" before a surname; "l." (OCR) counts as "I." */
export function parseInitial(word: string): string | null {
  const m = /^([A-Za-z|0-9])[.,·]$/.exec(word.trim());
  if (!m) return null;
  const ch = m[1];
  if (ch === "|" || ch === "l" || ch === "1") return "I";
  if (ch === "0") return "O";
  if (ch === "5") return "S";
  return /[A-Za-z]/.test(ch) ? ch.toUpperCase() : null;
}

/** Surname particles that join the next word ("De Goey", "Van Rooyen"). */
export const SURNAME_PARTICLES = new Set(["de", "van", "von", "der", "den", "du", "le", "la", "mac", "st", "o", "di", "da", "ah"]);

/** Comparable form of a surname: lower case letters only. */
export function surnameKey(text: string): string {
  return text
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z]/g, "");
}

/** Edit distance (insert, delete, substitute, swap neighbours). */
export function editDistance(a: string, b: string): number {
  const rows = a.length + 1;
  const cols = b.length + 1;
  const d: number[][] = Array.from({ length: rows }, (_, i) => Array.from({ length: cols }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)));
  for (let i = 1; i < rows; i++) {
    for (let j = 1; j < cols; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[a.length][b.length];
}

/** 1 = same, 0 = nothing alike. OCR's "rn"/"m" and "cl"/"d" count as the same. */
export function nameSimilarity(read: string, actual: string): number {
  const a = surnameKey(read);
  const b = surnameKey(actual);
  if (!a || !b) return 0;
  if (a === b) return 1;
  const ocr = (s: string) => s.replace(/rn/g, "m").replace(/cl/g, "d").replace(/vv/g, "w").replace(/ii/g, "u");
  const distance = Math.min(editDistance(a, b), editDistance(ocr(a), ocr(b)));
  return Math.max(0, 1 - distance / Math.max(a.length, b.length));
}

/** Two prices that differ in a single digit (an OCR slip), same length. */
export function oneDigitApart(a: number, b: number): boolean {
  const x = String(a);
  const y = String(b);
  if (x.length !== y.length) return false;
  let diff = 0;
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) diff++;
  return diff === 1;
}
