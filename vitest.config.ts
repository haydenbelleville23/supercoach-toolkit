import path from "node:path";
import { defineConfig } from "vitest/config";

// Resolves the "@/..." alias from tsconfig.json so tests can import lib/.
export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(__dirname),
      // Tests never load the real availability file or the debug sample
      // through the app's import; they pass data in explicitly.
      "availability-snapshot": path.resolve(__dirname, "lib/availability/no-data.json"),
      // Likewise the Live page's sample feed: tests pass feeds in explicitly.
      "live-sample-feed": path.resolve(__dirname, "lib/liveMatch/no-live-sample.json"),
      // Last season's players (Fixture Difficulty in a preseason with this
      // season's players in): tests that need it mock it.
      "previous-season-players": path.resolve(__dirname, "lib/season/no-previous-players.json"),
    },
  },
  test: {
    // Tests that lock DEBUG_AS_OF_ROUND with vi.stubEnv never leak it.
    unstubEnvs: true,
    // The season tests see is pinned to their data's (2026), whatever
    // ACTIVE_SEASON says (see tests/setup/pinSeason.ts).
    setupFiles: ["tests/setup/pinSeason.ts"],
  },
});
