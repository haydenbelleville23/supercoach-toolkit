// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import PlayerSelector from "@/components/projector/PlayerSelector";
import PlayerSelect from "@/components/ui/PlayerSelect";
import type { Player } from "@/types/player";

/**
 * Picking a player closes the list and blurs the box (so a phone's
 * keyboard goes away), after React has applied the pick. Typing keeps
 * focus; a later tap reopens the search.
 */
const player = (id: number, name: string, team: string): Player => ({
  id,
  championDataId: null,
  name,
  team,
  teamName: team,
  positions: ["MID"],
  price: id * 100_000,
  games: 5,
  average: 80,
  average3: 80,
  average5: 80,
  recentScores: [],
  history: [],
  breakeven: 70,
  ownership: null,
  previousGames: 20,
  previousAverage: 80,
  active: true,
  availability: null,
});

const players = [player(1, "Max Gawn", "MEL"), player(3, "Nick Daicos", "COL"), player(4, "Josh Daicos", "COL")];

afterEach(cleanup);

/** Focuses the box for real (document.activeElement), then types. */
function focusAndType(query = "") {
  const input = screen.getByRole("combobox");
  act(() => input.focus());
  if (query) fireEvent.change(input, { target: { value: query } });
  return input;
}

/** The picker as a page uses it: the pick is saved in state and shown. */
function Picked({ remountOnPick = false }: { remountOnPick?: boolean }) {
  const [value, setValue] = useState<Player | null>(null);
  // remountOnPick: a pick changes the key, so React replaces the picker.
  return (
    <div>
      <PlayerSelect
        key={remountOnPick ? (value?.id ?? 0) : "same"}
        idPrefix="pick"
        label="Pick"
        players={players}
        value={value}
        onSelect={setValue}
      />
      <p>Outside</p>
    </div>
  );
}

describe("PlayerSelect focus", () => {
  it("after a tap on a player: list closed, box not focused, the name shown", async () => {
    render(<Picked />);
    const input = focusAndType("gawn");
    expect(input).toHaveFocus();
    fireEvent.click(screen.getByRole("option", { name: /Max Gawn/ }));

    expect(screen.queryByRole("listbox")).toBeNull();
    await waitFor(() => expect(document.activeElement).not.toBe(input));
    expect(screen.getByText("Max Gawn")).toBeInTheDocument();
  });

  it("after Enter picks a player, the box is blurred", async () => {
    render(<Picked />);
    const input = focusAndType("daicos");
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(document.activeElement).not.toBe(input));
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("still blurs when the pick remounts the picker", async () => {
    render(<Picked remountOnPick />);
    focusAndType("gawn");
    fireEvent.click(screen.getByRole("option", { name: /Max Gawn/ }));
    await waitFor(() => expect(document.activeElement).toBe(document.body));
    expect(screen.getByRole("combobox")).not.toHaveFocus();
  });

  it("Escape closes and blurs", () => {
    render(<Picked />);
    const input = focusAndType("gawn");
    fireEvent.keyDown(input, { key: "Escape" });
    expect(input).not.toHaveFocus();
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("a tap outside closes and blurs", () => {
    render(<Picked />);
    const input = focusAndType("gawn");
    fireEvent.pointerDown(screen.getByText("Outside"));
    expect(input).not.toHaveFocus();
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("typing keeps focus (never blurs mid-search)", async () => {
    vi.useFakeTimers();
    try {
      render(<Picked />);
      const input = focusAndType("d");
      fireEvent.change(input, { target: { value: "da" } });
      fireEvent.change(input, { target: { value: "dai" } });
      act(() => vi.advanceTimersByTime(500));
      expect(input).toHaveFocus();
      expect(screen.getByRole("listbox")).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("a second tap on the box reopens the search and focuses normally", async () => {
    render(<Picked />);
    const input = focusAndType("gawn");
    fireEvent.click(screen.getByRole("option", { name: /Max Gawn/ }));
    await waitFor(() => expect(document.activeElement).not.toBe(input));

    focusAndType();
    expect(input).toHaveFocus();
    expect(screen.getByRole("listbox")).toBeInTheDocument();
    expect(screen.getAllByRole("option")).toHaveLength(3);
  });

  it("a tap on the box reopens it while it still has focus (closed, not yet blurred)", () => {
    vi.useFakeTimers();
    try {
      render(<Picked />);
      const input = focusAndType("gawn");
      fireEvent.click(screen.getByRole("option", { name: /Max Gawn/ }));
      // The blur waits for React's update; before it runs the box is closed but focused.
      expect(screen.queryByRole("listbox")).toBeNull();
      expect(input).toHaveFocus();
      fireEvent.pointerDown(input);
      expect(screen.getByRole("listbox")).toBeInTheDocument();
      // The pending blur then leaves the reopened search alone.
      act(() => vi.advanceTimersByTime(10));
      expect(input).toHaveFocus();
      expect(screen.getByRole("listbox")).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("the /engine picker (PlayerSelector)", () => {
  function Engine() {
    const [id, setId] = useState(1);
    return <PlayerSelector players={players} selectedPlayerId={id} onChange={setId} />;
  }

  it("blurs after a pick and after Enter", async () => {
    render(<Engine />);
    const input = screen.getByLabelText("Search player");
    act(() => input.focus());
    fireEvent.change(input, { target: { value: "nick" } });
    fireEvent.click(screen.getByText("Nick Daicos"));
    await waitFor(() => expect(document.activeElement).not.toBe(input));
    expect(input).toHaveValue("Nick Daicos");

    act(() => input.focus());
    fireEvent.change(input, { target: { value: "gawn" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(document.activeElement).not.toBe(input));
  });

  it("a tap outside blurs", () => {
    render(
      <div>
        <Engine />
        <p>Outside</p>
      </div>,
    );
    const input = screen.getByLabelText("Search player");
    act(() => input.focus());
    fireEvent.pointerDown(screen.getByText("Outside"));
    expect(input).not.toHaveFocus();
  });
});
