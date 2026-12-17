/**
 * Runs `next dev` with the DEBUG_AS_OF_ROUND lock or DEBUG_SEASON set, or
 * both explicitly cleared. Works the same on Windows PowerShell, macOS and
 * Linux (no cross-env needed).
 *
 *   npm run dev:r10    # node scripts/dev.mjs --round 10
 *   npm run dev:2027   # node scripts/dev.mjs --season 2027
 *   npm run dev:live   # node scripts/dev.mjs --live
 *
 * Roll-forward testing (docs/roll-forward-testing.md): the round lock on
 * the 2026 data, each on its own port so its saved team is separate:
 *
 *   npm run dev:rolltest-r10           # Round 10 on port 3101
 *   npm run dev:rolltest-r11           # Round 11 on port 3102
 *   npm run dev:rolltest-at -- 11      # any round on port 3101 (same saved team)
 *
 * Anything after "--" goes to next dev, e.g. npm run dev:r10 -- -p 3001.
 *
 * Next.js never overrides a variable that is already set (even to ""),
 * so --live beats a DEBUG_AS_OF_ROUND in .env.development.local, and
 * --round beats one set in your shell.
 */

import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import process from "node:process";

const args = process.argv.slice(2);
const separator = args.indexOf("--");
const own = separator === -1 ? args : args.slice(0, separator);
const passThrough = separator === -1 ? [] : args.slice(separator + 1);

const roundIndex = own.indexOf("--round");
const seasonIndex = own.indexOf("--season");
const live = own.includes("--live");

// One of them, or --round with --season 2026 (the round lock on the 2026
// data once a later season is active; the dev server allows only that pair).
const roundWith2026 =
  roundIndex !== -1 && seasonIndex !== -1 && !live && own[seasonIndex + 1] === "2026";
if (!roundWith2026 && [live, roundIndex !== -1, seasonIndex !== -1].filter(Boolean).length !== 1) {
  console.error(
    "Usage: node scripts/dev.mjs --round <0-24> [--season 2026] | --season <year> | --live [-- next dev options]",
  );
  process.exit(1);
}

const round = roundIndex === -1 ? "" : own[roundIndex + 1];
if (roundIndex !== -1 && !/^(?:\d|1\d|2[0-4])$/.test(round ?? "")) {
  console.error(`--round must be a round from 0 (Opening Round) to 24 (got "${round}").`);
  process.exit(1);
}

const season = seasonIndex === -1 ? "" : own[seasonIndex + 1];
if (seasonIndex !== -1 && !/^20\d\d$/.test(season ?? "")) {
  console.error(`--season must be a season year such as 2027 (got "${season}").`);
  process.exit(1);
}

console.log(
  live
    ? "Dev server: live data (DEBUG_AS_OF_ROUND and DEBUG_SEASON cleared)."
    : round && season
      ? `Dev server: viewing the ${season} season as of Round ${round}.`
      : round
        ? `Dev server: viewing as of Round ${round}.`
        : `Dev server: viewing the ${season} season (DEBUG_SEASON).`,
);

// The roll-forward test servers run beside your usual dev server, so each
// port gets its own output folder (next.config.ts reads DEV_DIST_DIR on the
// dev server only).
const ownPort = own.indexOf("--port");
const port = ownPort === -1 ? "" : own[ownPort + 1];
if (roundWith2026 && !/^\d+$/.test(port ?? "")) {
  console.error("--round with --season 2026 needs a port: add --port <port>.");
  process.exit(1);
}
if (port) passThrough.push("-p", port);
const devDistDir = roundWith2026 ? `.next-rolltest-${port}` : "";

const nextBin = createRequire(import.meta.url).resolve("next/dist/bin/next");
const child = spawn(process.execPath, [nextBin, "dev", ...passThrough], {
  stdio: "inherit",
  // The one not chosen is cleared, so a value in .env.development.local
  // can't combine with it.
  env: { ...process.env, DEBUG_AS_OF_ROUND: round, DEBUG_SEASON: season, DEV_DIST_DIR: devDistDir },
});

child.on("exit", (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  process.exit(code ?? 0);
});
