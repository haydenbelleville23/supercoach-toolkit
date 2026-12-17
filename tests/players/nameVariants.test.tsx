// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";

import { readFileSync } from "node:fs";

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import PlayerCell from "@/components/ui/PlayerCell";
import PlayerSelect from "@/components/ui/PlayerSelect";
import { formatPlayerName, PAGE_NAME_VARIANT, shortPlayerName } from "@/lib/players/shortName";
import type { Player } from "@/types/player";

afterEach(cleanup);

const cadman = {
  id: 1,
  championDataId: null,
  name: "Aaron Cadman",
  team: "GWS",
  teamName: "GWS Giants",
  positions: ["FWD"],
  price: 374_900,
} as Player;

describe("the shared name formatter", () => {
  it("has a full and a compact variant", () => {
    expect(formatPlayerName("Aaron Cadman", "full")).toBe("Aaron Cadman");
    expect(formatPlayerName("  Aaron Cadman ", "full")).toBe("Aaron Cadman");
    expect(formatPlayerName("Aaron Cadman", "compact")).toBe("A. Cadman");
    expect(formatPlayerName("Jordan De Goey", "compact")).toBe(shortPlayerName("Jordan De Goey"));
  });

  it("each page's variant", () => {
    expect(PAGE_NAME_VARIANT).toEqual({
      projector: "full",
      tradePlanner: "full",
      cashCows: "compact",
      myTeam: "full",
      watchlist: "compact",
      live: "compact",
    });
  });
});

describe("the components show each variant", () => {
  it("PlayerSelect: full by default (no initial on phones); compact on request", () => {
    render(<PlayerSelect label="Pick" players={[cadman]} value={cadman} onSelect={vi.fn()} />);
    expect(screen.getByText("Aaron Cadman")).toBeInTheDocument();
    expect(screen.queryByText("A. Cadman")).toBeNull();
    cleanup();

    render(<PlayerSelect label="Pick" players={[cadman]} value={cadman} onSelect={vi.fn()} nameVariant="compact" />);
    expect(screen.getByText("A. Cadman").className).toContain("sm:hidden");
  });

  it("PlayerCell: compact by default (as Cash Cows, Watchlist, Live); full wraps, never an initial", () => {
    render(<PlayerCell name="Aaron Cadman" team="GWS" positions={["FWD"]} />);
    expect(screen.getByText("A. Cadman").className).toContain("sm:hidden");
    cleanup();

    render(<PlayerCell name="Aaron Cadman" team="GWS" positions={["FWD"]} nameVariant="full" />);
    expect(screen.getByText("Aaron Cadman")).toHaveClass("whitespace-normal");
    expect(screen.queryByText("A. Cadman")).toBeNull();
  });
});

describe("each page uses its listed variant", () => {
  const source = (file: string) => readFileSync(file, "utf8");

  it("Projector: the picker", () => {
    expect(source("components/projector/PlayerSearchBar.tsx")).toContain("nameVariant={PAGE_NAME_VARIANT.projector}");
  });

  it("Trade Planner: in/out pickers, the Scores grid and the field diagram", () => {
    expect(source("components/planner/RoundCard.tsx")).toContain("nameVariant={PAGE_NAME_VARIANT.tradePlanner}");
    expect(source("components/planner/PriceGrid.tsx")).toContain("nameVariant={PAGE_NAME_VARIANT.tradePlanner}");
    expect(source("components/planner/FieldDiagram.tsx")).toContain("formatPlayerName(name, PAGE_NAME_VARIANT.tradePlanner)");
  });

  it("Cash Cows: both player cells compact", () => {
    expect(source("app/cash-cows/page.tsx").match(/nameVariant=\{PAGE_NAME_VARIANT\.cashCows\}/g)).toHaveLength(2);
  });

  it("My Team's add box; Watchlist and Live keep PlayerCell's compact default", () => {
    expect(source("components/planner/MyTeamTool.tsx")).toContain("nameVariant={PAGE_NAME_VARIANT.myTeam}");
    for (const file of ["components/watchlist/WatchlistTable.tsx", "components/live/GameTeamTable.tsx", "app/live/page.tsx"]) {
      expect(source(file)).not.toContain("nameVariant");
    }
  });
});
