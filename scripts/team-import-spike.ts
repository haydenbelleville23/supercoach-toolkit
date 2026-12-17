/**
 * Team import spike: how accurate is reading a squad from a screenshot or
 * pasted text? Everything runs on this computer (Tesseract.js with local
 * language data; no upload, no external API).
 *
 *   node scripts/team-import-spike.ts            # synthetic tests + your samples
 *
 * Your screenshots go in scripts/output/team-import-samples/ (gitignored).
 * For them this prints COUNTS ONLY: never names, prices or text read.
 * Synthetic images (made here from the public 2026 player list) go in
 * scripts/output/team-import-samples/synthetic/ and are reported in full.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import * as nodeModule from "node:module";
import path from "node:path";
import process from "node:process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";

const ROOT = process.cwd();

type ResolveHook = (
  specifier: string,
  context: { parentURL?: string },
  nextResolve: (specifier: string, context: { parentURL?: string }) => unknown,
) => unknown;
const { registerHooks } = nodeModule as unknown as { registerHooks: (hooks: { resolve: ResolveHook }) => void };
registerHooks({
  resolve(specifier, context, nextResolve) {
    let target = specifier;
    if (target.startsWith("@/")) target = pathToFileURL(path.join(ROOT, target.slice(2))).href;
    const isLocal = target.startsWith(".") || target.startsWith("file:");
    if (isLocal && !path.extname(target) && context.parentURL) {
      const filePath = fileURLToPath(new URL(target, context.parentURL));
      for (const extension of [".ts", ".tsx"]) {
        if (existsSync(filePath + extension)) return nextResolve(pathToFileURL(filePath + extension).href, context);
      }
    }
    return nextResolve(target, context);
  },
});

const { buildPool } = await import("../lib/teamImport/match");
const { importTeam } = await import("../lib/teamImport/importTeam");
const { boostContrast, localContrast } = await import("../lib/teamImport/contrast");
const { createOcr } = await import("../lib/teamImport/ocr");
const { withCleanName } = await import("../lib/players/cleanName");
const sharp = (await import("sharp")).default;

import type { ImportResult, TextSource, TileMatch } from "../lib/teamImport/types";
import type { Player } from "../types/player";

const SAMPLES = path.join(ROOT, "scripts/output/team-import-samples");
const SYNTHETIC = path.join(SAMPLES, "synthetic");
mkdirSync(SYNTHETIC, { recursive: true });

const load = (season: number) =>
  (JSON.parse(readFileSync(path.join(ROOT, `data/${season}/players-normalised.json`), "utf8")) as Player[]).map(withCleanName);
const players2026 = load(2026);
const players2027 = load(2027);
// This season's list first; last season's adds its prices, clubs and players.
const pool = buildPool(players2027, players2026);

/* ------------------------------------------------------------ squad ---- */

let seed = 20261217;
const rand = () => {
  seed = (seed * 1103515245 + 12345) % 2 ** 31;
  return seed / 2 ** 31;
};
const pick = <T,>(list: T[]) => list[Math.floor(rand() * list.length)];

type Line = "DEF" | "MID" | "RUC" | "FWD" | "FLEX";
interface SquadEntry {
  player: Player;
  line: Line;
  bench: boolean;
}

/** A made-up squad of real 2026 players, with some awkward names on purpose. */
function makeSquad(): SquadEntry[] {
  const want: [Line, number, number][] = [["DEF", 6, 2], ["MID", 8, 3], ["RUC", 2, 1], ["FWD", 6, 2], ["FLEX", 1, 0]];
  const used = new Set<number>();
  const awkward = ["Bradley Hill", "Alex Neal-Bullen", "Balyn O'Brien", "Luke Ryan", "Lachie Whitfield", "Ned Long"];
  const squad: SquadEntry[] = [];
  for (const [line, field, bench] of want) {
    const pos = line === "FLEX" ? null : line;
    const fits = players2026.filter((p) => p.price > 0 && p.history.length > 3 && (!pos || p.positions.includes(pos)));
    const forced = awkward.map((n) => fits.find((p) => p.name === n)).filter((p): p is Player => !!p && !used.has(p.id));
    for (let i = 0; i < field + bench; i++) {
      let p = forced.shift();
      while (!p || used.has(p.id)) p = pick(fits);
      used.add(p.id);
      squad.push({ player: p, line, bench: i >= field });
    }
  }
  return squad;
}
const squad = makeSquad();
// The pool key each squad player should match: this season's entry (linked
// by Champion Data id), or last season's when he isn't in this season's list.
const keyFor = (p: Player) => {
  const now = players2027.find((q) => q.championDataId && q.championDataId === p.championDataId) ?? players2027.find((q) => q.name === p.name);
  return now ? `current:${now.id}` : `previous:${p.id}`;
};
const truth = new Set(squad.map((s) => keyFor(s.player)));

const initialSurname = (p: Player) => {
  const [first, ...rest] = p.name.split(" ");
  return `${first[0]}. ${rest.join(" ")}`;
};
const shortPrice = (n: number) => `$${(n / 1000).toFixed(1).replace(/\.0$/, "")}k`;
const fullPrice = (n: number) => `$${n.toLocaleString("en-AU")}`;

/* ------------------------------------------------------------ scoring -- */

interface Tally {
  high: number;
  check: number;
  noMatch: number;
  wrongHigh: number;
  wrongCheck: number;
  missing: number;
  found: number;
  doubtful: number;
  /** Real squad players wrongly set aside as doubtful. */
  doubtfulRight: number;
}

/** Synthetic: against the known squad. */
function tallyKnown(result: ImportResult): Tally {
  const t: Tally = { high: 0, check: 0, noMatch: result.unmatched.length, wrongHigh: 0, wrongCheck: 0, missing: 0, found: result.found, doubtful: result.doubtful.length, doubtfulRight: result.doubtful.filter((m) => truth.has(m.best!.key)).length };
  for (const m of result.players) {
    const right = truth.has(m.best!.key);
    if (m.confidence === "high") {
      if (right) t.high++;
      else t.wrongHigh++;
    } else if (right) t.check++;
    else t.wrongCheck++;
  }
  t.missing = [...truth].filter((key) => !result.players.some((m) => m.best?.key === key)).length;
  return t;
}

/** Your screenshots: counts only (the true squad isn't known here). */
function tallyUnknown(result: ImportResult) {
  const count = (c: TileMatch["confidence"]) => result.players.filter((m) => m.confidence === c).length;
  const reasons = new Map<string, number>();
  for (const m of [...result.players, ...result.unmatched]) {
    for (const r of m.reasons) {
      const key = r.replace(/\d+%/, "N%");
      reasons.set(key, (reasons.get(key) ?? 0) + 1);
    }
  }
  const lines = new Map<string, number>();
  for (const m of result.players) {
    const key = m.read.line ?? "?";
    lines.set(key, (lines.get(key) ?? 0) + 1);
  }
  return {
    found: result.found,
    doubtful: result.doubtful.length,
    high: count("high"),
    check: count("check"),
    noMatch: result.unmatched.length,
    partial: result.players.filter((m) => m.read.partial).length + result.unmatched.filter((m) => m.read.partial).length,
    benchHints: result.players.filter((m) => m.read.bench === true).length,
    lineHints: Object.fromEntries(lines),
    cashRead: result.cash ? result.cash.confidence : "none",
    rawHints: result.rawHints.length,
    looksLikeSquad: result.sources.map((s) => s.looksLikeSquad),
    reasons: Object.fromEntries([...reasons.entries()].sort((a, b) => b[1] - a[1])),
  };
}

const fmt = (t: Tally) =>
  `found ${t.found}/31 · high ${t.high} · check ${t.check} · no match ${t.noMatch} · wrong(high) ${t.wrongHigh} · wrong(check) ${t.wrongCheck} · missing ${t.missing} · doubtful ${t.doubtful} (${t.doubtfulRight} real)`;

/* --------------------------------------------------------- text path --- */

const OCR_SLIPS: [RegExp, string][] = [[/o/, "0"], [/l/, "1"], [/S/, "5"], [/0/, "O"], [/1/, "l"], [/5/, "S"], [/8/, "B"], [/m/, "rn"]];
function noisy(text: string, rate: number) {
  let out = text;
  for (const [from, to] of OCR_SLIPS) if (rand() < rate) out = out.replace(from, to);
  return out;
}

function textLines(rate: number, short: boolean): string {
  const lines = squad.map(({ player }) => {
    let price = short ? shortPrice(player.price) : fullPrice(player.price);
    if (rand() < rate) price = price.replace("$", "");
    if (rand() < rate) price = price.replace(",", "");
    const club = rand() < 0.5 ? ` ${player.team}` : "";
    const pos = rand() < 0.4 ? ` ${player.positions.join("/")}` : "";
    return noisy(`${initialSurname(player)}${club}${pos} ${price}`, rate);
  });
  // Some merged and split lines.
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const r = rand();
    if (r < rate && lines[i + 1]) out.push(`${lines[i]}   ${lines[++i]}`);
    else if (r < rate * 2) out.push(...lines[i].split(/ (?=\$|\d)/));
    else out.push(lines[i]);
  }
  return ["Salary Left $123.4k", "Rd 12 Trades 2", "BOOST", ...out].join("\n");
}

/* ------------------------------------------------------ synthetic images */

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
const BAR_COLOURS = ["#1d4ed8", "#b91c1c", "#15803d", "#7c3aed", "#0f766e"];

function phoneSvg(layout: "popup" | "classic"): string {
  const W = 1080;
  const cols = layout === "popup" ? 3 : 4;
  const fieldW = layout === "popup" ? 760 : 820;
  const tileW = Math.floor(fieldW / cols) - 12;
  const tileH = layout === "popup" ? 170 : 150;
  const font = layout === "popup" ? 28 : 23;
  const benchX = fieldW + 30;
  const parts: string[] = [];
  let y = 40;
  parts.push(`<text x="30" y="${y + 30}" font-size="30" fill="#111" font-family="Arial">Salary Left $123.4k</text>`);
  parts.push(`<rect x="560" y="${y}" width="220" height="60" rx="10" fill="#eee"/><text x="575" y="${y + 40}" font-size="26" font-family="Arial" fill="#111">Rd 12 Trades 2</text>`);
  parts.push(`<rect x="800" y="${y}" width="200" height="60" rx="10" fill="#fde68a"/><text x="840" y="${y + 40}" font-size="26" font-family="Arial" fill="#111">BOOST</text>`);
  y += 110;
  parts.push(`<text x="${benchX + 20}" y="${y + 30}" font-size="30" font-weight="bold" font-family="Arial" fill="#111">Bench</text>`);
  const labels: Record<Line, string> = { DEF: "Defenders", MID: "Midfielders", RUC: "Rucks", FWD: "Forwards", FLEX: "Flex" };
  const tile = (e: SquadEntry, x: number, ty: number, w: number) => {
    const colour = pick(BAR_COLOURS);
    const price = layout === "popup" ? shortPrice(e.player.price) : shortPrice(e.player.price);
    parts.push(`<rect x="${x}" y="${ty}" width="${w}" height="${tileH - 14}" rx="12" fill="#f3f4f6" stroke="#ccc"/>`);
    parts.push(`<circle cx="${x + w / 2}" cy="${ty + 42}" r="30" fill="#9ca3af"/>`);
    parts.push(`<rect x="${x}" y="${ty + 80}" width="${w}" height="${font + 14}" fill="${colour}"/>`);
    parts.push(`<text x="${x + w / 2}" y="${ty + 80 + font + 2}" font-size="${font}" text-anchor="middle" fill="#fff" font-family="Arial">${esc(initialSurname(e.player))}</text>`);
    parts.push(`<text x="${x + w / 2}" y="${ty + tileH - 22}" font-size="${font}" text-anchor="middle" fill="#111" font-family="Arial">${price}</text>`);
  };
  for (const line of ["DEF", "MID", "RUC", "FWD", "FLEX"] as Line[]) {
    parts.push(`<text x="30" y="${y + 34}" font-size="30" font-weight="bold" font-family="Arial" fill="#111">${labels[line]}</text>`);
    y += 50;
    const field = squad.filter((s) => s.line === line && !s.bench);
    const bench = squad.filter((s) => s.line === line && s.bench);
    field.forEach((e, i) => tile(e, 20 + (i % cols) * (tileW + 12), y + Math.floor(i / cols) * tileH, tileW));
    bench.forEach((e, i) => tile(e, benchX, y + i * tileH, W - benchX - 20));
    y += Math.max(Math.ceil(field.length / cols), bench.length) * tileH + 10;
  }
  const H = y + 40;
  // The nav bar and a floating arrow cover the bottom of the last tile.
  parts.push(`<rect x="0" y="${H - 115}" width="${W}" height="115" fill="#0f172a"/>`);
  parts.push(`<text x="60" y="${H - 45}" font-size="26" fill="#fff" font-family="Arial">Home      Team      Leagues      Stats</text>`);
  parts.push(`<circle cx="${W - 90}" cy="${H - 170}" r="40" fill="#2563eb"/>`);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><rect width="100%" height="100%" fill="#fff"/>${parts.join("")}</svg>`;
}

function desktopSvg(): string {
  const W = 1600;
  const rows: string[] = [];
  let y = 60;
  rows.push(`<text x="40" y="${y}" font-size="22" font-family="Arial" fill="#111">Salary Left $123,400</text>`);
  y += 50;
  const labels: Record<Line, string> = { DEF: "Defenders", MID: "Midfielders", RUC: "Rucks", FWD: "Forwards", FLEX: "Flex" };
  for (const line of ["DEF", "MID", "RUC", "FWD", "FLEX"] as Line[]) {
    rows.push(`<text x="40" y="${y}" font-size="22" font-weight="bold" font-family="Arial" fill="#111">${labels[line]}</text>`);
    y += 36;
    for (const e of squad.filter((s) => s.line === line)) {
      rows.push(
        `<text y="${y}" font-size="18" font-family="Arial" fill="#111"><tspan x="60">${esc(initialSurname(e.player))}</tspan><tspan x="360">${e.player.team}</tspan><tspan x="460">${e.player.positions.join("/")}</tspan><tspan x="620">${fullPrice(e.player.price)}</tspan><tspan x="800">${e.bench ? "Bench" : ""}</tspan></text>`,
      );
      y += 32;
    }
    y += 16;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${y + 40}"><rect width="100%" height="100%" fill="#fff"/>${rows.join("")}</svg>`;
}

/* ---------------------------------------------------------- image prep - */

interface Prep {
  name: string;
  /** plain colour, grey (normalised), local contrast, or boost. */
  mode: "plain" | "gray" | "contrast" | "boost";
  scale: number;
  crop?: boolean;
  /** Several passes, merged (each is OCR'd separately). */
  passes?: Prep[];
}
const BOOST_2X: Prep = { name: "boost+2x", mode: "boost", scale: 2 };
const BOOST_3X: Prep = { name: "boost+3x", mode: "boost", scale: 3 };
const CONTRAST_3X: Prep = { name: "contrast+3x", mode: "contrast", scale: 3 };
const PREPS: Prep[] = [
  { name: "none", mode: "plain", scale: 1 },
  { name: "gray", mode: "gray", scale: 1 },
  { name: "gray+2x", mode: "gray", scale: 2 },
  CONTRAST_3X,
  BOOST_2X,
  BOOST_3X,
  { name: "boost+3x+crop", mode: "boost", scale: 3, crop: true },
  { name: "boost+2x & boost+3x", mode: "plain", scale: 1, passes: [BOOST_2X, BOOST_3X] },
];
const BEST = "boost+2x";

async function prepare(input: Buffer, prep: Prep): Promise<{ buffer: Buffer; width: number; height: number }> {
  let img = sharp(input);
  const meta = await img.metadata();
  let width = meta.width!;
  let height = meta.height!;
  if (prep.crop) {
    // The squad area: drop the phone's status and title bar.
    const top = Math.round(height * 0.04);
    img = img.extract({ left: 0, top, width, height: height - top });
    height -= top;
  }
  if (prep.mode !== "plain") img = img.grayscale();
  if (prep.scale !== 1) {
    img = img.resize({ width: width * prep.scale, kernel: "lanczos3" });
    width *= prep.scale;
    height *= prep.scale;
  }
  if (prep.mode === "contrast" || prep.mode === "boost") {
    const gray = new Uint8Array(await img.raw().toBuffer());
    const out = prep.mode === "boost" ? boostContrast(gray, 3) : localContrast(gray, width, height, Math.round(width * 0.02));
    return { buffer: await sharp(Buffer.from(out), { raw: { width, height, channels: 1 } }).png().toBuffer(), width, height };
  }
  if (prep.mode === "gray") img = img.normalise();
  return { buffer: await img.png().toBuffer(), width, height };
}

/* -------------------------------------------------------------- run ---- */

const langPath = path.join(ROOT, "node_modules/@tesseract.js-data/eng/4.0.0_best_int");
const report: Record<string, unknown> = {};

console.log("Team import spike\n");

// Text path.
console.log("TEXT PATH (synthetic squad of real 2026 players, 31 lines)");
for (const [label, rate, short] of [["clean, full prices", 0, false], ["noisy 15%, full prices", 0.15, false], ["noisy 30%, short prices", 0.3, true]] as const) {
  seed = 99 + Math.round(rate * 100);
  const result = importTeam([textLines(rate, short)], { players: players2027, pool });
  const t = tallyKnown(result);
  report[`text ${label}`] = t;
  console.log(`  ${label.padEnd(26)} ${fmt(t)} · cash ${result.cash ? `${result.cash.value} (${result.cash.confidence})` : "none"}`);
}

// OCR path.
const ocrStart = performance.now();
const ocr = await createOcr({ langPath });
const loadMs = performance.now() - ocrStart;
console.log(`\nOCR worker ready in ${(loadMs / 1000).toFixed(1)} s (first load, local language data)\n`);

/** One image, one prep (or several passes): the OCR'd text, and the time. */
async function ocrFile(buffer: Buffer, prep: Prep, label: string): Promise<{ source: TextSource[]; ms: number }> {
  const start = performance.now();
  const sources: TextSource[] = [];
  for (const pass of prep.passes ?? [prep]) {
    const prepared = await prepare(buffer, pass);
    sources.push(await ocr.read(prepared.buffer, { width: prepared.width, height: prepared.height }, label));
  }
  return { source: sources, ms: performance.now() - start };
}

seed = 7;
const synthetic: [string, Buffer][] = [
  ["synthetic phone popup", await sharp(Buffer.from(phoneSvg("popup"))).png().toBuffer()],
  ["synthetic phone classic", await sharp(Buffer.from(phoneSvg("classic"))).png().toBuffer()],
  ["synthetic desktop", await sharp(Buffer.from(desktopSvg())).png().toBuffer()],
];
// Phone screenshots like yours are ~700 px wide: the same images at 65%.
for (const [label, png] of synthetic.slice(0, 2)) {
  const meta = await sharp(png).metadata();
  synthetic.push([`${label} (704 px)`, await sharp(png).resize({ width: 704 }).png().toBuffer()]);
  void meta;
}
for (const [label, png] of synthetic) writeFileSync(path.join(SYNTHETIC, `${label.replace(/[^a-z0-9]+/gi, "-")}.png`), png);

console.log("OCR PATH, synthetic screenshots (known squad)");
const syntheticSources = new Map<string, TextSource[]>();
for (const [label, png] of synthetic) {
  for (const prep of PREPS) {
    const { source, ms } = await ocrFile(png, prep, label);
    const result = importTeam([source], { players: players2027, pool });
    const t = tallyKnown(result);
    report[`ocr ${label} ${prep.name}`] = { ...t, ms: Math.round(ms) };
    if (prep.name === BEST) syntheticSources.set(label, source);
    console.log(`  ${`${label} [${prep.name}]`.padEnd(48)} ${fmt(t)} · ${(ms / 1000).toFixed(1)} s · cash ${result.cash?.confidence ?? "none"}`);
  }
}
const pair = importTeam([syntheticSources.get("synthetic phone popup (704 px)")!, syntheticSources.get("synthetic phone classic (704 px)")!, syntheticSources.get("synthetic desktop")!], { players: players2027, pool });
console.log(`  ${`merged popup + classic + desktop (${BEST})`.padEnd(48)} ${fmt(tallyKnown(pair))}`);
report["ocr synthetic merged pair"] = tallyKnown(pair);

// Not a squad.
const blank = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="700" height="900"><rect width="100%" height="100%" fill="#fff"/><text x="40" y="100" font-size="30" font-family="Arial">Preheat the oven to 180 degrees.</text><text x="40" y="160" font-size="30" font-family="Arial">Mix the flour and sugar together.</text></svg>`))
  .png()
  .toBuffer();
const blankResult = importTeam([(await ocrFile(blank, PREPS.find((p) => p.name === BEST)!, "not a squad")).source], { players: players2027, pool });
console.log(`  ${"not a squad (recipe text)".padEnd(48)} looks like a squad: ${blankResult.sources[0].looksLikeSquad} · warnings ${blankResult.warnings.length}`);

// Your screenshots: counts only.
const yours = readdirSync(SAMPLES)
  .filter((f) => statSync(path.join(SAMPLES, f)).isFile() && /\.(png|jpe?g|webp)$/i.test(f))
  .sort();
console.log(`\nOCR PATH, your screenshots (${yours.length} found; counts only, nothing read is printed)`);
if (yours.length === 0) console.log("  None in scripts/output/team-import-samples/: text and synthetic tests only.");
const yourSources = new Map<string, TextSource[][]>();
for (const [i, file] of yours.entries()) {
  const buffer = readFileSync(path.join(SAMPLES, file));
  for (const prep of PREPS) {
    const { source, ms } = await ocrFile(buffer, prep, `Image ${i + 1}`);
    const result = importTeam([source], { players: players2027, pool });
    const t = tallyUnknown(result);
    report[`yours image ${i + 1} ${prep.name}`] = { ...t, ms: Math.round(ms) };
    yourSources.set(prep.name, [...(yourSources.get(prep.name) ?? []), source]);
    console.log(`  Image ${i + 1} [${prep.name}]`.padEnd(30) + ` found ${t.found}/31 · high ${t.high} · check ${t.check} · doubtful ${t.doubtful} · no match ${t.noMatch} · partial ${t.partial} · ${(ms / 1000).toFixed(1)} s`);
  }
}
if (yours.length >= 2) {
  // Same team in every image: do the high-confidence players agree?
  const highs = yourSources
    .get(BEST)!
    .map((source) => new Set(importTeam([source], { players: players2027, pool }).players.filter((m) => m.confidence === "high").map((m) => m.best!.key)));
  const union = new Set(highs.flatMap((h) => [...h]));
  const inAll = [...union].filter((k) => highs.every((h) => h.has(k))).length;
  const inOne = [...union].filter((k) => highs.filter((h) => h.has(k)).length === 1).length;
  const words = yourSources.get(BEST)!.flat().flatMap((src) => src.lines.flatMap((l) => l.words.map((w) => w.text.toLowerCase())));
  console.log(`  Agreement [${BEST}]: ${union.size} different players at high across images (a squad is 31) · in every image ${inAll} · in only one ${inOne}`);
  console.log(`  Cash labels seen: salary ${words.filter((w) => w.includes("salary")).length} · left ${words.filter((w) => w === "left").length} · bank ${words.filter((w) => w.includes("bank")).length} · remaining ${words.filter((w) => w.includes("remain")).length}`);
  report.agreement = { highUnion: union.size, inAll, inOne };

  for (const prep of PREPS) {
    const result = importTeam(yourSources.get(prep.name)!.slice(0, 3), { players: players2027, pool });
    const t = tallyUnknown(result);
    report[`yours merged ${prep.name}`] = t;
    console.log(`  Merged [${prep.name}]`.padEnd(30) + ` found ${t.found}/31 · high ${t.high} · check ${t.check} · doubtful ${t.doubtful} · no match ${t.noMatch} · cash ${t.cashRead} · raw hints ${t.rawHints}`);
    console.log(`    line hints ${JSON.stringify(t.lineHints)} · bench hints ${t.benchHints} · reasons ${JSON.stringify(t.reasons)}`);
  }
}

await ocr.terminate();

// Sizes.
const size = (file: string) => {
  const p = path.join(ROOT, "node_modules", file);
  if (!existsSync(p)) return null;
  const raw = readFileSync(p);
  return { file, kb: Math.round(raw.length / 1024), gzipKb: Math.round(gzipSync(raw).length / 1024) };
};
const sizes = [
  "tesseract.js/dist/tesseract.min.js",
  "tesseract.js/dist/worker.min.js",
  "tesseract.js-core/tesseract-core-simd-lstm.wasm.js",
  "tesseract.js-core/tesseract-core-lstm.wasm.js",
  "@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz",
  "@tesseract.js-data/eng/4.0.0/eng.traineddata.gz",
].map(size);
console.log("\nSIZES (raw / gzip)");
for (const s of sizes) if (s) console.log(`  ${s.file.padEnd(58)} ${String(s.kb).padStart(6)} KB / ${String(s.gzipKb).padStart(6)} KB`);
report.sizes = sizes;

writeFileSync(path.join(SAMPLES, "report.json"), JSON.stringify(report, null, 2));
console.log(`\nReport: scripts/output/team-import-samples/report.json (gitignored)`);
