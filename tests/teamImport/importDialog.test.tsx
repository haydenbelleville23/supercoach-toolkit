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

import { result, tile, validSquad } from "./helpers";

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

const rowStatuses = () =>
  within(screen.getByRole("list", { name: "Players found" }))
    .getAllByRole("listitem")
    .map((li) => li.getAttribute("data-status"));

describe("Import team dialog", () => {
  it("opens from My Team with both tabs and the privacy line", async () => {
    render(<MyTeamTool />);
    fireEvent.click(screen.getByRole("button", { name: "Import from screenshot" }));
    expect(await screen.findByRole("dialog", { name: "Import team" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Screenshots" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tab", { name: "Paste text" })).toBeInTheDocument();
    expect(screen.getByText(PRIVACY_LINE)).toBeInTheDocument();
    // The existing file import stays.
    expect(screen.getByRole("button", { name: "Import team" })).toBeInTheDocument();
  });

  it("lists Check and Doubtful (and not-on-the-list) players first", async () => {
    const goods = squad.slice(0, 28).map((p) => tile(p, "high"));
    await showResult(
      result({
        players: [...goods.slice(0, 10), tile(squad[28], "check", [squad[29]]), ...goods.slice(10), tile(squad[29], "high", [], true)],
        doubtful: [tile(squad[30], "check")],
      }),
    );
    const statuses = rowStatuses();
    expect(statuses.slice(0, 3)).toEqual(["notInList", "doubtful", "check"]);
    expect(statuses.slice(3).every((s) => s === "good")).toBe(true);
    expect(statuses).toHaveLength(31);
    // Full names, club, position and price on every row.
    expect(screen.getAllByText(squad[0].name)[0]).toBeInTheDocument();
    expect(screen.getByText("Found 30 of 31")).toBeInTheDocument();
  });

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
    fireEvent.change(screen.getAllByRole("combobox", { name: `Change player for ${squad[29].name}` })[0], {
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
    const onClose = await showResult(result({ players: squad.map((p) => tile(p, "high")) }));
    fireEvent.keyDown(screen.getByRole("combobox", { name: "Add a player" }), { key: "Escape" });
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
