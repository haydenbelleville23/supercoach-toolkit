/**
 * npm run test:season2027: the whole test suite with ACTIVE_SEASON simulated
 * as 2027 (SIMULATE_ACTIVE_SEASON, read by tests/setup/pinSeason.ts), to
 * check that the season switch changes no test result. Extra arguments go
 * to vitest, e.g. npm run test:season2027 -- tests/season.
 */
import { spawnSync } from "node:child_process";
import process from "node:process";

const result = spawnSync("npx", ["vitest", "run", ...process.argv.slice(2)], {
  stdio: "inherit",
  shell: process.platform === "win32",
  env: { ...process.env, SIMULATE_ACTIVE_SEASON: "2027" },
});

process.exit(result.status ?? 1);
