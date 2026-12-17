import cells2026 from "@/data/2026/fixture-difficulty-cells.json";
import cells2027 from "@/data/2027/fixture-difficulty-cells.json";

import type { SeasonCellsFile } from "./seasonCells";

/**
 * Every season's Fixture Difficulty sums (npm run fixture-cells), by
 * season. A few KB each, so all are bundled. A new season: generate its
 * file, then add it here (docs/new-season.md; a test checks that every
 * season with a players file is listed).
 */
export const SEASON_CELLS_FILES: Readonly<Record<number, SeasonCellsFile>> = {
  2026: cells2026 as SeasonCellsFile,
  2027: cells2027 as SeasonCellsFile,
};
