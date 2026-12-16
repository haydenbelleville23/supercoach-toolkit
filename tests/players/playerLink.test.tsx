// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";

import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import GameTeamTable from "@/components/live/GameTeamTable";
import type { GamePlayer } from "@/lib/games/types";
import { readRoundGames } from "@/lib/games/read";
import { feedIdOf, projectorHref, resolvePlayerParam } from "@/lib/players/playerLink";
import { playerRepository } from "@/lib/repository/PlayerRepository";

afterEach(cleanup);

const params = (query: string) => new URLSearchParams(query);

// The same player in two seasons: different ids, the same feed_id.
const p2026 = [
  { id: 163, championDataId: "CD_I1022607", name: "A" },
  { id: 500, championDataId: "CD_I1000001", name: "B" },
];
const p2027 = [
  { id: 1771, championDataId: "CD_I1022607", name: "A" },
  // 2027 reuses 2026's id 163 for someone else.
  { id: 163, championDataId: "CD_I1099999", name: "C" },
];

describe("stable player links (?p=<feed_id>)", () => {
  it("builds links from the feed_id, never the season's id", () => {
    expect(projectorHref({ championDataId: "CD_I1022607" })).toBe("/projector?p=1022607");
    expect(projectorHref({ feedId: "1022607" })).toBe("/projector?p=1022607");
    expect(projectorHref({ championDataId: null })).toBeNull();
    expect(feedIdOf("CD_I12")).toBe("12");
    expect(feedIdOf("abc")).toBeNull();
  });

  it("resolves ?p= to the same player in either season", () => {
    expect(resolvePlayerParam(params("p=1022607"), p2026, 2026)?.id).toBe(163);
    expect(resolvePlayerParam(params("p=1022607"), p2027, 2027)?.id).toBe(1771);
  });

  it("keeps legacy ?player=<id> links in 2026 only", () => {
    expect(resolvePlayerParam(params("player=163"), p2026, 2026)?.name).toBe("A");
    // In 2027 the old id now belongs to someone else: ignored, no selection.
    expect(resolvePlayerParam(params("player=163"), p2027, 2027)).toBeNull();
  });

  it("ignores an unknown or malformed ?p= (no selection, no error)", () => {
    expect(resolvePlayerParam(params("p=424242"), p2027, 2027)).toBeNull();
    expect(resolvePlayerParam(params("p=CD_Ix"), p2027, 2027)).toBeNull();
    expect(resolvePlayerParam(params("p=../x"), p2026, 2026)).toBeNull();
    expect(resolvePlayerParam(params(""), p2026, 2026)).toBeNull();
  });

  it("works on this season's data: every player with a feed_id resolves back to himself", () => {
    const players = playerRepository.getAll();
    for (const player of players.slice(0, 100)) {
      const href = projectorHref(player)!;
      expect(resolvePlayerParam(new URL(href, "https://x").searchParams, players, 2026)?.id).toBe(player.id);
    }
  });

  it("is what the Results tables link to (the 2026 files carry feed ids)", () => {
    const round = readRoundGames(2026, 1)!;
    const team = round.games[0].players.home as GamePlayer[];
    expect(team.every((p) => /^\d+$/.test(p.feedId ?? ""))).toBe(true);
    render(<GameTeamTable teamName="Carlton" team="CAR" players={team} showTog={false} />);
    const links = within(screen.getByRole("table")).getAllByRole("link");
    expect(links.length).toBe(team.length);
    for (const link of links) expect(link.getAttribute("href")).toMatch(/^\/projector\?p=\d+$/);
  });

  it("no link the site generates uses ?player= any more", () => {
    const files = (dir: string): string[] =>
      readdirSync(dir).flatMap((name) => {
        const full = path.join(dir, name);
        return statSync(full).isDirectory() ? files(full) : /\.tsx?$/.test(name) ? [full] : [];
      });
    const offenders = [...files("app"), ...files("components")].filter((file) =>
      /projector\?player=/.test(readFileSync(file, "utf8")),
    );
    expect(offenders).toEqual([]);
  });
});
