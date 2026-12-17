// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";

import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Import team's dialog with the matcher mocked: review order, when Save
 * is allowed, replacing a team, players not on this season's list, and
 * that nothing is saved before Save (Cancel changes nothing).
 */
vi.mock("next/navigation", () => ({
  usePathname: () => "/my-team",
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), prefetch: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/lib/teamImport/runImport", () => ({
  importFromText: vi.fn(),
  createImageImport: vi.fn(),
}));

vi.mock("@/lib/planner/useMyTeam", async (original) => {
  const actual = await original<typeof import("@/lib/planner/useMyTeam")>();
  return { ...actual, saveMyTeam: vi.fn(actual.saveMyTeam) };
});

import ImportTeamDialog, { LOADING_LABEL, PRIVACY_LINE, REPLACE_QUESTION } from "@/components/planner/teamImport/ImportTeamDialog";
import MyTeamTool from "@/components/planner/MyTeamTool";
import { PLANNER_COMPLETED_ROUND } from "@/components/planner/plannerData";
import { createEmptyTeam, createPlan } from "@/lib/planner/teamFile";
import type { MyTeam } from "@/lib/planner/types";
import { saveMyTeam } from "@/lib/planner/useMyTeam";
import { createImageImport, importFromText } from "@/lib/teamImport/runImport";
import type { ImportResult } from "@/lib/teamImport/types";

import { at, realPlayers, result, tile, validSquad } from "./helpers";

const squad = validSquad();

beforeEach(() => {
  window.localStorage.clear();
  vi.mocked(saveMyTeam).mockClear();
  vi.mocked(importFromText).mockReset();
  vi.mocked(createImageImport).mockReset();
});
afterEach(cleanup);

/** Opens the dialog, pastes text, and shows the mocked result. */
async function showResult(res: ImportResult, team: MyTeam | null = null, onClose = vi.fn()) {
  vi.mocked(importFromText).mockResolvedValue(res);
  render(<ImportTeamDialog team={team} onClose={onClose} />);
  fireEvent.click(screen.getByRole("tab", { name: "Paste text" }));
  fireEvent.change(screen.getByRole("textbox", { name: /Paste the squad text/ }), { target: { value: "squad text" } });
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Read text" })));
  return onClose;
}

const saveButton = () => screen.getByRole("button", { name: "Save team" });

function setValues(cash = "100000", trades = "30", boosts = "3") {
  fireEvent.change(screen.getByLabelText(/Cash in bank/), { target: { value: cash } });
  fireEvent.change(screen.getByLabelText(/Trades remaining/), { target: { value: trades } });
  fireEvent.change(screen.getByLabelText(/Boosts remaining/), { target: { value: boosts } });
}

const group = (title: string) => within(screen.getByRole("list", { name: title }));
const namesIn = (title: string) =>
  group(title)
    .queryAllByRole("listitem")
    .map((li) => li.querySelector("p span")?.textContent);
const ofLine = (line: string) => squad.filter((p) => p.positions[0] === line);

describe("My Team: import first", () => {
  it("no team: 'Start here' card at the top with both buttons; file Export, Import and Clear stay at the bottom", async () => {
    const { container } = render(<MyTeamTool />);
    const card = screen.getByRole("region", { name: "Start here: import your team" });
    expect(within(card).getByRole("button", { name: "From screenshots" })).toBeInTheDocument();
    expect(within(card).getByText(PRIVACY_LINE)).toBeInTheDocument();
    // First thing on the page.
    expect(container.querySelector("section")).toBe(card);
    expect(container.innerHTML).not.toMatch(/bg-(blue|sky)-/);
    expect(screen.getByRole("button", { name: "Import team" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Export team" })).toBeInTheDocument();

    fireEvent.click(within(card).getByRole("button", { name: "Paste text" }));
    expect(await screen.findByRole("dialog", { name: "Import your team" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Paste text" })).toHaveAttribute("aria-selected", "true");
  });

  it("a saved squad of 31: a slim 'Re-import your team' row that opens the same dialog", async () => {
    saveMyTeam({ ...createEmptyTeam(2026, PLANNER_COMPLETED_ROUND), players: squad.map((p) => ({ id: p.id, pin: null })) });
    vi.mocked(saveMyTeam).mockClear();
    const { container } = render(<MyTeamTool />);
    expect(screen.queryByRole("heading", { name: "Start here: import your team" })).not.toBeInTheDocument();
    const row = screen.getByRole("region", { name: "Re-import your team" });
    expect(container.querySelector("section")).toBe(row);
    fireEvent.click(within(row).getByRole("button", { name: "Re-import your team" }));
    expect(await screen.findByRole("dialog", { name: "Import your team" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Screenshots" })).toHaveAttribute("aria-selected", "true");
    // The bottom controls are still there, including Clear team for a saved team.
    expect(screen.getByRole("button", { name: "Clear team" })).toBeInTheDocument();
  });
});

describe("Import team dialog: team order", () => {
  it("groups by line with counts, the flex in its own line, in reading order across images; status doesn't reorder", async () => {
    const def = ofLine("DEF");
    // Defenders read out of list order: image 2 first in the list, then image 1 by position.
    const players = [
      tile(def[0], "high", [], false, at(2, 0)),
      tile(def[1], "check", [def[2]], false, at(1, 9)),
      tile(def[2], "high", [], false, at(1, 3)),
      ...def.slice(3).map((p, i) => tile(p, "high", [], false, at(1, 20 + i))),
      ...squad.filter((p) => p.positions[0] !== "DEF").map((p, i) => tile(p, "high", [], false, at(1, 40 + i))),
    ];
    await showResult(result({ players }));
    expect(screen.getByRole("heading", { name: /^Defenders 8 of 8/ })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /^Midfielders 12 of 12/ })).toHaveTextContent("includes the flex");
    expect(screen.getByRole("heading", { name: /^Rucks 3 of 3/ })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /^Forwards 8 of 8/ })).toBeInTheDocument();
    expect(namesIn("Defenders")).toEqual([def[2], def[1], ...def.slice(3), def[0]].map((p) => p.name));
    // The source image is on each row.
    const firstDef = group("Defenders").getAllByRole("listitem")[0];
    expect(firstDef).toHaveTextContent("Image 1");
    expect(group("Defenders").getAllByRole("listitem")[7]).toHaveTextContent("Image 2");
  });

  it("a short line turns amber with a note and a picker for that position; a full line has none", async () => {
    const fwd = ofLine("FWD");
    await showResult(result({ players: squad.filter((p) => p !== fwd[0]).map((p) => tile(p, "high")) }));
    const heading = screen.getByRole("heading", { name: /^Forwards 7 of 8/ });
    expect(heading).toHaveTextContent("1 missing");
    expect(heading).toHaveClass("text-amber-300");
    expect(screen.getByRole("combobox", { name: "Add a player to Forwards" })).toBeInTheDocument();
    expect(screen.queryByRole("combobox", { name: "Add a player to Defenders" })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /^Defenders 8 of 8/ })).not.toHaveClass("text-amber-300");
  });

  it("a dual-position player carries a MID/FWD-style tag", async () => {
    const dpp = realPlayers().find((p) => p.positions.length === 2 && p.positions[0] === "FWD" && p.positions[1] === "MID")!;
    await showResult(result({ players: [...squad.slice(0, 30).map((p) => tile(p, "high")), tile(dpp, "high")] }));
    const row = group("Forwards").getByText(dpp.name).closest("li")!;
    expect(within(row).getByText("FWD/MID")).toBeInTheDocument();
    expect(namesIn("Midfielders")).not.toContain(dpp.name);
  });

  it("dual-position players count where the squad fits them: three MID/FWD fill the forward line", async () => {
    const midFwd = realPlayers().filter((p) => p.positions.join("/") === "MID/FWD").slice(0, 3);
    const players = [...ofLine("DEF"), ...ofLine("MID").slice(0, 12), ...ofLine("RUC"), ...ofLine("FWD").slice(0, 5), ...midFwd];
    await showResult(result({ players: players.map((p) => tile(p, "high")) }));
    expect(screen.getByRole("heading", { name: /^Midfielders 12 of 12/ })).not.toHaveClass("text-amber-300");
    const forwards = screen.getByRole("heading", { name: /^Forwards 8 of 8/ });
    expect(forwards).not.toHaveClass("text-amber-300");
    for (const p of midFwd) {
      const row = group("Forwards").getByText(p.name).closest("li")!;
      expect(within(row).getByText("MID/FWD")).toBeInTheDocument();
    }
  });

  it("a row not in this season's list still holds its spot when placing dual-position players", async () => {
    const midFwd = realPlayers().filter((p) => p.positions.join("/") === "MID/FWD").slice(0, 3);
    const [lastSeasonFwd, ...fwds] = ofLine("FWD").slice(0, 5);
    const tiles = [
      ...[...ofLine("DEF"), ...ofLine("MID").slice(0, 12), ...ofLine("RUC"), ...fwds, ...midFwd].map((p) => tile(p, "high")),
      tile(lastSeasonFwd, "high", [], true),
    ];
    await showResult(result({ players: tiles }));
    expect(screen.getByRole("heading", { name: /^Midfielders 12 of 12/ })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /^Forwards 8 of 8/ })).not.toHaveClass("text-amber-300");
    expect(group("Forwards").getByText(lastSeasonFwd.name).closest("li")).toHaveAttribute("data-status", "notInList");
  });

  it("'Read as' shows on rows that aren't Good, and only there", async () => {
    const checked = squad[3];
    await showResult(result({ players: squad.map((p) => tile(p, p === checked ? "check" : "high")) }));
    const readAs = screen.getAllByText(/^Read as/);
    expect(readAs).toHaveLength(1);
    expect(readAs[0].closest("li")).toHaveAttribute("data-status", "check");
    expect(readAs[0]).toHaveTextContent(`Read as “${tile(checked, "check").read.raw}”`);
  });

  it("'N to check' jumps to the first row to check, in the order shown", async () => {
    const [fwdCheck, defCheck] = [ofLine("FWD")[2], ofLine("DEF")[5]];
    await showResult(
      result({ players: squad.map((p) => tile(p, p === fwdCheck || p === defCheck ? "check" : "high")) }),
    );
    expect(screen.getByText("2 to check")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Go to first" }));
    // Defenders come before Forwards.
    expect(document.activeElement).toBe(group("Defenders").getByText(defCheck.name).closest("li"));
    fireEvent.click(within(document.activeElement as HTMLElement).getByRole("button", { name: "Accept" }));
    expect(screen.getByText("1 to check")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Go to first" }));
    expect(document.activeElement).toBe(group("Forwards").getByText(fwdCheck.name).closest("li"));
  });

  it("'Set aside' holds extras beyond 31 and unmatched lines, each with Add to team / Ignore", async () => {
    const extra = realPlayers().find((p) => p.positions.join("/") === "RUC" && !squad.includes(p))!;
    await showResult(
      result({
        players: squad.slice(0, 30).map((p) => tile(p, "high")),
        doubtful: [tile(extra, "check", [], false, at(2, 4))],
        unmatched: ["Q. Zzyzx $123,400"],
      }),
    );
    const aside = group("Set aside");
    expect(aside.getAllByRole("listitem")).toHaveLength(2);
    expect(aside.getByText(extra.name)).toBeInTheDocument();
    expect(aside.getByText("“Q. Zzyzx $123,400”")).toBeInTheDocument();
    // Not in the team until added.
    expect(namesIn("Rucks")).not.toContain(extra.name);

    fireEvent.click(within(aside.getByText(extra.name).closest("li")!).getByRole("button", { name: "Add to team" }));
    const added = group("Rucks").getByText(extra.name).closest("li")!;
    expect(added).toHaveAttribute("data-status", "doubtful");
    expect(added).toHaveTextContent("Image 2");
    expect(group("Set aside").getAllByRole("listitem")).toHaveLength(1);

    fireEvent.click(screen.getByRole("button", { name: "Ignore" }));
    expect(screen.queryByRole("list", { name: "Set aside" })).not.toBeInTheDocument();
  });
});

describe("Import team dialog", () => {
  it("Save waits for every Check row, exactly 31 players, and valid cash, trades and boosts", async () => {
    await showResult(result({ players: [...squad.slice(0, 30).map((p) => tile(p, "high")), tile(squad[30], "check", [squad[0]])] }));
    expect(saveButton()).toBeDisabled();
    expect(screen.getByText(/To save: 1 player to check, set cash, trades and boosts/)).toBeInTheDocument();

    setValues();
    expect(saveButton()).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: "Accept" }));
    expect(saveButton()).toBeEnabled();

    // An invalid boosts value blocks again.
    fireEvent.change(screen.getByLabelText(/Boosts remaining/), { target: { value: "-1" } });
    expect(saveButton()).toBeDisabled();
    setValues();

    // Removing a player leaves 30: blocked.
    fireEvent.click(screen.getByRole("button", { name: `Remove ${squad[5].name}` }));
    expect(saveButton()).toBeDisabled();
    expect(screen.getByText(/30 of 31 players/)).toBeInTheDocument();
    expect(saveMyTeam).not.toHaveBeenCalled();
  });

  it("a Check row can be changed to an alternative, which resolves it", async () => {
    const alt = squad[30];
    await showResult(result({ players: [...squad.slice(0, 30).map((p) => tile(p, "high")), tile(squad[29], "check", [alt])] }));
    // squad[29] twice: a duplicate warning, not a block on its own.
    expect(screen.getByText(/is listed twice/)).toBeInTheDocument();
    const checkRow = document.querySelector('li[data-status="check"]') as HTMLElement;
    fireEvent.change(within(checkRow).getByRole("combobox", { name: `Change player for ${squad[29].name}` }), {
      target: { value: String(alt.id) },
    });
    setValues();
    expect(screen.queryByText(/is listed twice/)).not.toBeInTheDocument();
    expect(saveButton()).toBeEnabled();
  });

  it("under 31: says how to add the rest, and Save stays off", async () => {
    await showResult(result({ players: squad.slice(0, 28).map((p) => tile(p, "high")) }));
    expect(screen.getByText("Found 28 of 31")).toBeInTheDocument();
    expect(screen.getByText("Add another screenshot, or add the rest on My Team.")).toBeInTheDocument();
    setValues();
    expect(saveButton()).toBeDisabled();
  });

  it("no squad tiles: says it doesn't look like a squad screenshot", async () => {
    await showResult(result({ players: [], looksLikeSquad: false }));
    expect(screen.getByText("That doesn't look like a squad screenshot.")).toBeInTheDocument();
    expect(saveButton()).toBeDisabled();
  });

  it("a player only on last season's list is flagged, can't be accepted, and can be replaced", async () => {
    const gone = squad[30];
    await showResult(result({ players: [...squad.slice(0, 30).map((p) => tile(p, "high")), tile(gone, "high", [], true)] }));
    const row = screen.getByText(gone.name).closest("li")!;
    expect(within(row).getByText("Not in the 2026 list")).toBeInTheDocument();
    expect(within(row).queryByRole("button", { name: "Accept" })).not.toBeInTheDocument();
    setValues();
    expect(saveButton()).toBeDisabled();

    // Replace it with someone else.
    fireEvent.change(within(row).getByRole("combobox", { name: `Change player for ${gone.name}` }), { target: { value: "other" } });
    expect(within(row).getByRole("combobox", { name: `Other player instead of ${gone.name}` })).toBeInTheDocument();
  });

  it("pre-fills cash from Salary Left marked check this; trades and boosts stay empty", async () => {
    await showResult(
      result({
        players: squad.map((p) => tile(p, "high")),
        cash: { value: 123_400, confidence: "high", label: "Salary Left" },
      }),
    );
    expect(screen.getByLabelText(/Cash in bank/)).toHaveValue("$123,400");
    expect(screen.getByText(/check this/)).toBeInTheDocument();
    expect(screen.getByLabelText(/Trades remaining/)).toHaveValue("");
    expect(screen.getByLabelText(/Boosts remaining/)).toHaveValue("");
    expect(saveButton()).toBeDisabled();
  });

  it("a new team is saved as of the current round", async () => {
    const onClose = await showResult(result({ players: squad.map((p) => tile(p, "high")) }));
    setValues();
    fireEvent.click(saveButton());
    expect(saveMyTeam).toHaveBeenCalledTimes(1);
    const saved = vi.mocked(saveMyTeam).mock.calls[0][0]!;
    expect(saved.players).toHaveLength(31);
    expect(new Set(saved.players.map((e) => e.id))).toEqual(new Set(squad.map((p) => p.id)));
    expect(saved).toMatchObject({ cashInBank: 100_000, tradesRemaining: 30, boostsRemaining: 3, asOfRound: PLANNER_COMPLETED_ROUND });
    expect(onClose).toHaveBeenCalled();
  });

  it("replacing a team asks first, keeps the plans and sets the current round", async () => {
    const plan = createPlan("Main");
    const team: MyTeam = {
      ...createEmptyTeam(2026, PLANNER_COMPLETED_ROUND - 3),
      players: [{ id: squad[0].id, pin: null }],
      plans: [plan],
      activePlanId: plan.id,
      cashInBank: 5,
      tradesRemaining: 9,
      boostsRemaining: 1,
    };
    await showResult(result({ players: squad.map((p) => tile(p, "high")) }), team);
    setValues();
    fireEvent.click(saveButton());
    expect(screen.getByText(REPLACE_QUESTION)).toBeInTheDocument();
    expect(saveMyTeam).not.toHaveBeenCalled();

    // Back: nothing saved, the review is still there.
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(saveButton()).toBeEnabled();

    fireEvent.click(saveButton());
    fireEvent.click(screen.getByRole("button", { name: "Replace team" }));
    const saved = vi.mocked(saveMyTeam).mock.calls[0][0]!;
    expect(saved.plans).toEqual([plan]);
    expect(saved.activePlanId).toBe(plan.id);
    expect(saved.players).toHaveLength(31);
    expect(saved.asOfRound).toBe(PLANNER_COMPLETED_ROUND);
    expect(saved).toMatchObject({ cashInBank: 100_000, tradesRemaining: 30, boostsRemaining: 3 });
  });

  it("Cancel at any point changes nothing", async () => {
    window.localStorage.setItem("probe", "unchanged");
    const before = JSON.stringify({ ...window.localStorage });
    const onClose = await showResult(result({ players: squad.map((p) => tile(p, "high")) }));
    setValues();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onClose).toHaveBeenCalled();
    expect(saveMyTeam).not.toHaveBeenCalled();
    expect(JSON.stringify({ ...window.localStorage })).toBe(before);
  });

  it("Escape doesn't throw away a review (only closes before reading, and never from a field)", async () => {
    const onClose = await showResult(result({ players: squad.slice(1).map((p) => tile(p, "high")) }));
    fireEvent.keyDown(screen.getByRole("combobox", { name: "Add a player to Defenders" }), { key: "Escape" });
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Save team" })).toBeInTheDocument();
    cleanup();

    const onClose2 = vi.fn();
    render(<ImportTeamDialog team={null} onClose={onClose2} />);
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(onClose2).toHaveBeenCalled();
  });

  it("screenshots: rejects HEIC and more than 3, shows loading, and Cancel stops the read", async () => {
    const cancel = vi.fn();
    let finish: (r: ImportResult) => void = () => {};
    vi.mocked(createImageImport).mockImplementation((_players, onStage) => ({
      run: () => {
        onStage({ kind: "loading", progress: 0 });
        return new Promise<ImportResult>((resolve) => (finish = resolve));
      },
      cancel,
    }));
    const onClose = vi.fn();
    render(<ImportTeamDialog team={null} onClose={onClose} />);
    const input = screen.getByLabelText("Choose screenshots", { selector: "input" });

    fireEvent.change(input, { target: { files: [new File(["x"], "IMG_1.HEIC", { type: "image/heic" })] } });
    expect(screen.getByRole("alert")).toHaveTextContent(/HEIC/);
    expect(screen.getByRole("button", { name: "Read screenshots" })).toBeDisabled();

    const png = (n: number) => new File(["x"], `s${n}.png`, { type: "image/png" });
    fireEvent.change(input, { target: { files: [png(1), png(2), png(3), png(4)] } });
    expect(screen.getByRole("alert")).toHaveTextContent("Choose up to 3 screenshots.");

    fireEvent.change(input, { target: { files: [png(1), png(2)] } });
    expect(screen.getByText("2 screenshots chosen")).toBeInTheDocument();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Read screenshots" })));
    expect(screen.getByRole("status")).toHaveTextContent(LOADING_LABEL);

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(cancel).toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
    // A result arriving after Cancel is ignored.
    await act(async () => finish(result({ players: squad.map((p) => tile(p, "high")) })));
    expect(saveMyTeam).not.toHaveBeenCalled();
  });

  it("closing the dialog mid-read stops the reader (no worker left running)", async () => {
    const cancel = vi.fn();
    vi.mocked(createImageImport).mockReturnValue({ run: () => new Promise(() => {}), cancel });
    const { unmount } = render(<ImportTeamDialog team={null} onClose={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("Choose screenshots", { selector: "input" }), {
      target: { files: [new File(["x"], "s.png", { type: "image/png" })] },
    });
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Read screenshots" })));
    unmount();
    expect(cancel).toHaveBeenCalled();
  });
});
