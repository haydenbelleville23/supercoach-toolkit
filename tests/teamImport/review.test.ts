import { describe, expect, it } from "vitest";

import {
  boostRgba,
  checkImageFile,
  HEIC_MESSAGE,
  preparedSize,
  UNSUPPORTED_MESSAGE,
} from "@/lib/teamImport/browserImage";
import { importTeam, readingOrder } from "@/lib/teamImport/importTeam";
import { buildPool } from "@/lib/teamImport/match";
import {
  acceptRow,
  addRow,
  buildReview,
  changeRow,
  groupRows,
  LINE_SIZE,
  noSquadFound,
  removeRow,
  reviewState,
  type ReviewRow,
} from "@/lib/teamImport/review";
import type { Player } from "@/types/player";

import { at, realPlayers, result, tile, validSquad } from "./helpers";

const squad = validSquad();
const byId = new Map(realPlayers().map((p) => [p.id, p]));
const info = (row: ReviewRow) => {
  const p = byId.get(row.playerId ?? -1);
  return { positions: p?.positions ?? row.previous?.positions ?? [], price: p?.price ?? 0 };
};
const groupsOf = (rows: ReviewRow[]) => groupRows(rows, info);
const summary = (rows: ReviewRow[]) =>
  groupsOf(rows).groups.map((g) => `${g.title} ${g.count} of ${g.expected}${g.note ? ` (${g.note})` : ""}`);
const ofLine = (line: string) => squad.filter((p) => p.positions[0] === line);

describe("review rows", () => {
  it("statuses: high is Good, check is Check, last season only is Not in the list; extras and unmatched lines are set aside", () => {
    const { rows, setAside } = buildReview(
      result({
        players: [tile(squad[0], "high"), tile(squad[1], "check", [squad[2]]), tile(squad[3], "high", [squad[4]], true)],
        doubtful: [tile(squad[5], "check")],
        unmatched: ["Q. Zzyzx $123,400"],
      }),
    );
    expect(rows.map((r) => [r.status, r.playerId, r.resolved])).toEqual([
      ["good", squad[0].id, true],
      ["check", squad[1].id, false],
      ["notInList", null, false],
    ]);
    expect(rows[2].previous).toEqual({ name: squad[3].name, team: squad[3].team, positions: squad[3].positions });
    expect(rows[2].alternatives).toEqual([squad[4].id]);
    expect(setAside.map((i) => [i.kind, i.playerId, i.readAs])).toEqual([
      ["extra", squad[5].id, expect.stringContaining(squad[5].team)],
      ["unmatched", null, "Q. Zzyzx $123,400"],
    ]);
  });

  it("can save only with every row resolved, 31 players and valid starting values", () => {
    let { rows } = buildReview(result({ players: [...squad.slice(0, 30).map((p) => tile(p, "high")), tile(squad[30], "check")] }));
    const check = rows.find((r) => r.status === "check")!;
    expect(reviewState(rows, true)).toMatchObject({ count: 31, unresolved: 1, canSave: false });
    rows = acceptRow(rows, check.rowId);
    expect(reviewState(rows, true).canSave).toBe(true);
    expect(reviewState(rows, false).canSave).toBe(false);
    const removed = rows[1].playerId!;
    rows = removeRow(rows, rows[1].rowId);
    expect(reviewState(rows, true)).toMatchObject({ count: 30, canSave: false });
    rows = addRow(rows, removed);
    expect(reviewState(rows, true)).toMatchObject({ count: 31, canSave: true });
  });

  it("a not-in-list row can't be accepted, only changed or removed", () => {
    let { rows } = buildReview(result({ players: [tile(squad[0], "high", [], true)] }));
    rows = acceptRow(rows, rows[0].rowId);
    expect(rows[0].resolved).toBe(false);
    rows = changeRow(rows, rows[0].rowId, squad[1].id);
    expect(rows[0]).toMatchObject({ playerId: squad[1].id, resolved: true });
  });

  it("duplicates are counted once and reported", () => {
    const { rows } = buildReview(result({ players: [tile(squad[0], "high"), tile(squad[0], "high")] }));
    expect(reviewState(rows, true)).toMatchObject({ count: 1, duplicates: [squad[0].id] });
  });

  it("no squad found only when no input looked like a squad", () => {
    expect(noSquadFound(result({ players: [], looksLikeSquad: false }))).toBe(true);
    expect(noSquadFound(result({ players: [] }))).toBe(false);
  });
});

describe("team order: groups and counts per line", () => {
  const rowsFor = (players: Player[]) => buildReview(result({ players: players.map((p) => tile(p, "high")) })).rows;

  it("a full squad: each line against its slots, the flex counted in its own line", () => {
    // 8 DEF, 12 MID (one is the flex), 3 RUC, 8 FWD.
    expect(summary(rowsFor(squad))).toEqual(["Defenders 8 of 8", "Midfielders 12 of 12", "Rucks 3 of 3", "Forwards 8 of 8"]);
    const grouping = groupsOf(rowsFor(squad));
    expect(grouping.groups.find((g) => g.line === "MID")!.holdsFlex).toBe(true);
    expect(grouping.flexMissing).toBe(false);
    expect(LINE_SIZE).toEqual({ DEF: 8, MID: 11, RUC: 3, FWD: 8 });
  });

  it("counts that are off say so: too many and missing", () => {
    const def = realPlayers().filter((p) => p.positions.length === 1 && p.positions[0] === "DEF");
    // Two extra defenders in place of a forward and the spare midfielder.
    const players = [...def.slice(0, 10), ...ofLine("MID").slice(0, 11), ...ofLine("RUC"), ...ofLine("FWD").slice(0, 7)];
    expect(summary(rowsFor(players))).toEqual([
      "Defenders 10 of 9 (1 too many)",
      "Midfielders 11 of 11",
      "Rucks 3 of 3",
      "Forwards 7 of 8 (1 missing)",
    ]);
  });

  it("no spare in any line: the flex is missing", () => {
    const thirty = squad.filter((p) => p !== ofLine("MID")[11]);
    expect(groupsOf(rowsFor(thirty)).flexMissing).toBe(true);
    expect(summary(rowsFor(thirty))).toEqual(["Defenders 8 of 8", "Midfielders 11 of 11", "Rucks 3 of 3", "Forwards 8 of 8"]);
  });

  it("without a placement, a dual-position player sits under his first listed position", () => {
    const dpp = realPlayers().find((p) => p.positions.length === 2 && p.positions[0] === "FWD" && p.positions[1] === "MID")!;
    const { groups } = groupsOf(rowsFor([dpp]));
    expect(groups.find((g) => g.line === "FWD")!.rows.map((r) => r.playerId)).toEqual([dpp.id]);
    expect(groups.find((g) => g.line === "MID")!.rows).toEqual([]);
  });

  it("with the squad check's placement: a dual-position player counts in the line he fills; the flex is where it put him", () => {
    const midFwd = realPlayers().filter((p) => p.positions.join("/") === "MID/FWD").slice(0, 3);
    const players = [...ofLine("DEF"), ...ofLine("MID").slice(0, 12), ...ofLine("RUC"), ...ofLine("FWD").slice(0, 5), ...midFwd];
    const rows = rowsFor(players);
    // Without a placement: first listed position.
    expect(summary(rows)).toEqual([
      "Defenders 8 of 8",
      "Midfielders 15 of 12 (3 too many)",
      "Rucks 3 of 3",
      "Forwards 5 of 8 (3 missing)",
    ]);
    const slotFor = (p: Player) => (midFwd.includes(p) ? "FWD" : p === ofLine("MID")[11] ? "FLEX" : (p.positions[0] as "MID"));
    const placement = new Map(rows.map((r) => [r.rowId, slotFor(byId.get(r.playerId!)!)] as const));
    const grouping = groupRows(rows, info, placement);
    expect(grouping.groups.map((g) => `${g.title} ${g.count} of ${g.expected}${g.note ? ` (${g.note})` : ""}`)).toEqual([
      "Defenders 8 of 8",
      "Midfielders 12 of 12",
      "Rucks 3 of 3",
      "Forwards 8 of 8",
    ]);
    expect(grouping.groups.find((g) => g.line === "MID")!.holdsFlex).toBe(true);
    expect(grouping.groups.find((g) => g.line === "FWD")!.rows.map((r) => r.playerId)).toEqual(
      expect.arrayContaining(midFwd.map((p) => p.id)),
    );
  });

  it("within a line: image 1 in reading order, then players new in image 2; no position by price; added by hand last", () => {
    const mids = ofLine("MID");
    const { rows } = buildReview(
      result({
        players: [
          tile(mids[0], "high", [], false, at(2, 0)),
          tile(mids[1], "high", [], false, at(1, 7)),
          tile(mids[2], "high", [], false, at(1, 2)),
          tile(mids[3], "high", [], false, at(1, null)),
          tile(mids[4], "high", [], false, at(1, null)),
        ],
      }),
    );
    const order = groupsOf(addRow(rows, mids[5].id)).groups.find((g) => g.line === "MID")!.rows.map((r) => r.playerId);
    const [cheap, dear] = [mids[3], mids[4]].sort((a, b) => a.price - b.price);
    expect(order).toEqual([mids[2].id, mids[1].id, mids[0].id, dear.id, cheap.id, mids[5].id]);
  });

  it("reading order from OCR boxes: rows top to bottom, then left to right; pasted text keeps its order", () => {
    const boxAt = (x: number, y: number) => {
      const t = tile(squad[0], "high");
      return { ...t, read: { ...t.read, box: { x0: x, y0: y, x1: x + 100, y1: y + 40 } } };
    };
    // Same row (tops a few px apart) read left to right; the lower row after.
    const tiles = [boxAt(300, 103), boxAt(10, 100), boxAt(150, 400), boxAt(500, 98)];
    expect(readingOrder(tiles, true)).toEqual([1, 0, 3, 2]);
    expect(readingOrder(tiles, false)).toEqual([0, 1, 2, 3]);
  });

  it("merging: a player in two inputs is listed where first seen (input 1)", () => {
    const players = realPlayers();
    const pool = buildPool(players, []);
    const line = (p: Player) => `${p.name[0]}. ${p.name.split(" ").slice(1).join(" ")} ${p.team} $${p.price.toLocaleString("en-AU")}`;
    const [a, b, c] = [squad[0], squad[9], squad[25]];
    // Five lines each, so each counts as a squad.
    const first = [b, a, squad[1], squad[2], squad[3]];
    const second = [c, a, squad[4], squad[5], squad[6]];
    const merged = importTeam([first.map(line).join("\n"), second.map(line).join("\n")], { players, pool });
    const origin = (p: Player) => merged.players.find((m) => m.best?.playerId === p.id)!.origin;
    expect(origin(b)).toEqual({ input: 1, fromImage: false, order: 0 });
    expect(origin(a)).toEqual({ input: 1, fromImage: false, order: 1 });
    expect(origin(c)).toEqual({ input: 2, fromImage: false, order: 0 });
  });
});

describe("browser image preparation", () => {
  it("accepts PNG, JPEG and WebP; HEIC and other files get a plain message", () => {
    expect(checkImageFile({ name: "a.png", type: "image/png" })).toBeNull();
    expect(checkImageFile({ name: "a.jpg", type: "image/jpeg" })).toBeNull();
    expect(checkImageFile({ name: "a.webp", type: "image/webp" })).toBeNull();
    expect(checkImageFile({ name: "a.png", type: "" })).toBeNull();
    expect(checkImageFile({ name: "IMG_1.HEIC", type: "image/heic" })).toBe(HEIC_MESSAGE);
    expect(checkImageFile({ name: "IMG_1.heic", type: "" })).toBe(HEIC_MESSAGE);
    expect(checkImageFile({ name: "team.pdf", type: "application/pdf" })).toBe(UNSUPPORTED_MESSAGE);
  });

  it("phone screenshots are doubled; big images shrink to 3000 first and never pass 4000", () => {
    expect(preparedSize(704, 1568)).toMatchObject({ width: 1408, height: 3136, scale: 2 });
    expect(preparedSize(1170, 2532)).toMatchObject({ height: 4000 });
    const photo = preparedSize(4032, 6000);
    expect(Math.max(photo.width, photo.height)).toBe(4000);
    expect(preparedSize(1000, 800)).toMatchObject({ width: 2000, height: 1600 });
  });

  it("boost: grey, mid-grey bars black, white text white", () => {
    // White, blue bar, dark text, near-white (RGBA).
    const px = Uint8ClampedArray.from([255, 255, 255, 255, 40, 90, 200, 255, 20, 20, 20, 255, 250, 250, 250, 255]);
    boostRgba(px);
    expect([px[0], px[4], px[8], px[12]]).toEqual([255, 0, 0, 240]);
    expect([px[13], px[14], px[15]]).toEqual([240, 240, 255]);
  });
});
