import { describe, expect, it } from "vitest";

import {
  boostRgba,
  checkImageFile,
  HEIC_MESSAGE,
  preparedSize,
  UNSUPPORTED_MESSAGE,
} from "@/lib/teamImport/browserImage";
import { acceptRow, addRow, buildReview, changeRow, noSquadFound, removeRow, reviewState } from "@/lib/teamImport/review";

import { result, tile, validSquad } from "./helpers";

const squad = validSquad();

describe("review rows", () => {
  it("statuses: high is Good, check is Check, beyond 31 is Doubtful, last season only is Not in the list", () => {
    const rows = buildReview(
      result({
        players: [tile(squad[0], "high"), tile(squad[1], "check", [squad[2]]), tile(squad[3], "high", [squad[4]], true)],
        doubtful: [tile(squad[5], "check")],
      }),
    );
    expect(rows.map((r) => [r.status, r.playerId, r.resolved])).toEqual([
      ["notInList", null, false],
      ["doubtful", squad[5].id, false],
      ["check", squad[1].id, false],
      ["good", squad[0].id, true],
    ]);
    expect(rows[0].previous).toEqual({ name: squad[3].name, team: squad[3].team });
    expect(rows[0].alternatives).toEqual([squad[4].id]);
    expect(rows[2].alternatives).toEqual([squad[2].id]);
  });

  it("can save only with every row resolved, 31 players and valid starting values", () => {
    let rows = buildReview(result({ players: [...squad.slice(0, 30).map((p) => tile(p, "high")), tile(squad[30], "check")] }));
    expect(reviewState(rows, true)).toMatchObject({ count: 31, unresolved: 1, canSave: false });
    rows = acceptRow(rows, rows[0].rowId);
    expect(reviewState(rows, true).canSave).toBe(true);
    expect(reviewState(rows, false).canSave).toBe(false);
    const removed = rows[1].playerId!;
    rows = removeRow(rows, rows[1].rowId);
    expect(reviewState(rows, true)).toMatchObject({ count: 30, canSave: false });
    rows = addRow(rows, removed);
    expect(reviewState(rows, true)).toMatchObject({ count: 31, canSave: true });
  });

  it("a not-in-list row can't be accepted, only changed or removed", () => {
    let rows = buildReview(result({ players: [tile(squad[0], "high", [], true)] }));
    rows = acceptRow(rows, rows[0].rowId);
    expect(rows[0].resolved).toBe(false);
    rows = changeRow(rows, rows[0].rowId, squad[1].id);
    expect(rows[0]).toMatchObject({ playerId: squad[1].id, resolved: true });
  });

  it("duplicates are counted once and reported", () => {
    const rows = buildReview(result({ players: [tile(squad[0], "high"), tile(squad[0], "high")] }));
    expect(reviewState(rows, true)).toMatchObject({ count: 1, duplicates: [squad[0].id] });
  });

  it("no squad found only when no input looked like a squad", () => {
    expect(noSquadFound(result({ players: [], looksLikeSquad: false }))).toBe(true);
    expect(noSquadFound(result({ players: [] }))).toBe(false);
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
