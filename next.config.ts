import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";

import type { NextConfig } from "next";

import { parseAsOfRound } from "./lib/asOf/parseAsOfRound";
import {
  AVAILABILITY_FILE,
  AVAILABILITY_FIXTURE_FILE,
  AVAILABILITY_SPECIFIER,
  availabilitySource,
} from "./lib/availability/alias";
import {
  LIVE_SAMPLE_FIXTURE_FILE,
  LIVE_SAMPLE_SPECIFIER,
  liveSampleSource,
} from "./lib/liveMatch/sampleAlias";
import {
  BASE_DATA_SEASON,
  fixturesFile,
  fixturesSource,
  playersFile,
  playersSource,
  PREVIOUS_PLAYERS_SPECIFIER,
  previousPlayersSource,
} from "./lib/season/dataSource";
import { checkDebugSettings } from "./lib/season/buildGuards";
import { securityHeaders } from "./lib/securityHeaders";
import { DEBUG_SEASON, SEASON_YEAR } from "./lib/season/seasonYear";
import { latestSnapshotAnchor } from "./lib/newSeason/anchorFile";

/**
 * DEBUG_AS_OF_ROUND=N shows the site as it was straight after Round N.
 * Unset (the default, and on Vercel) changes nothing.
 *
 * When set, the trimmed data is written to .debug-data/round-N and the
 * app's two data imports are pointed at it, so later rounds are never
 * bundled for the browser or the server. Turbopack only (the Next 16
 * default for dev and build).
 */
const asOfRound = parseAsOfRound(process.env.DEBUG_AS_OF_ROUND);

const resolveAlias: Record<string, string> = {};

// `next dev` (Next sets NODE_ENV to "development" before loading this
// file; `next build` sets "production").
const devServer = process.env.NODE_ENV === "development";

// Debug settings that would build the wrong thing stop the build on purpose
// (see lib/season/buildGuards.ts and docs/new-season.md). Only the dev
// server may combine the round lock with the 2026 season.
const guards = checkDebugSettings({
  asOfRound,
  debugSeason: DEBUG_SEASON,
  seasonYear: SEASON_YEAR,
  vercelEnv: process.env.VERCEL_ENV,
  showInternalPages: process.env.SHOW_INTERNAL_PAGES,
  devServer,
});
for (const warning of guards.warnings) console.warn(`\n⚠ ${warning}\n`);
if (guards.errors.length > 0) {
  throw new Error(`Build stopped by the debug settings:\n- ${guards.errors.join("\n- ")}`);
}

// Roll-forward test servers (scripts/dev.mjs, docs/roll-forward-testing.md)
// run beside your usual dev server, so each gets its own output folder and
// a tsconfig that extends the main one (Next leaves those alone). Dev only.
const devDistDir =
  devServer && /^\.next-rolltest-\d+$/.test(process.env.DEV_DIST_DIR ?? "") ? process.env.DEV_DIST_DIR : undefined;

/**
 * Season data (see lib/season/dataSource.ts). For the committed season
 * (2026) nothing is aliased, so production reads exactly what it did.
 * For another season (ACTIVE_SEASON changed, or DEBUG_SEASON locally) the
 * two data imports point at that season's files.
 */
const players =
  playersSource({ season: SEASON_YEAR, debugSeason: DEBUG_SEASON, exists: existsSync }) ??
  { file: playersFile(BASE_DATA_SEASON), season: BASE_DATA_SEASON, sample: false };
const playersDataSeason = players.season;

if (SEASON_YEAR !== BASE_DATA_SEASON) {
  resolveAlias[`@/${fixturesFile(BASE_DATA_SEASON)}`] = `./${fixturesSource({
    season: SEASON_YEAR,
    debugSeason: DEBUG_SEASON,
    exists: existsSync,
  })}`;
}

if (players.file !== playersFile(BASE_DATA_SEASON)) {
  resolveAlias[`@/${playersFile(BASE_DATA_SEASON)}`] = `./${players.file}`;
}

// Last season's players for Fixture Difficulty's preseason values, only
// when the shown season has its own players file (a no-data stub otherwise).
resolveAlias[PREVIOUS_PLAYERS_SPECIFIER] = `./${previousPlayersSource({
  season: SEASON_YEAR,
  playersSeason: playersDataSeason,
  exists: existsSync,
})}`;

if (asOfRound !== null) {
  execFileSync(
    process.execPath,
    // The script is an ES module in a package without "type": "module";
    // Node detects that itself, so its one-line notice is only noise.
    ["--disable-warning=MODULE_TYPELESS_PACKAGE_JSON", "scripts/build-as-of-data.ts", String(asOfRound)],
    { stdio: "inherit" },
  );

  const dir = `./.debug-data/round-${asOfRound}`;

  resolveAlias["@/data/2026/players-normalised.json"] =
    `${dir}/players-normalised.json`;
  resolveAlias["@/data/2026/fixtures-raw.json"] = `${dir}/fixtures-raw.json`;
}

// Availability: the weekly file, the invented sample (debug lock only) or
// a no-data stub. See lib/availability/alias.ts.
resolveAlias[AVAILABILITY_SPECIFIER] = `./${availabilitySource({
  asOfRound,
  fileExists: existsSync(AVAILABILITY_FILE),
  fixtureExists: existsSync(AVAILABILITY_FIXTURE_FILE),
})}`;

// Live page sample feed: the invented sample (debug lock only) or a
// no-data stub. See lib/liveMatch/sampleAlias.ts.
resolveAlias[LIVE_SAMPLE_SPECIFIER] = `./${liveSampleSource({
  asOfRound,
  fixtureExists: existsSync(LIVE_SAMPLE_FIXTURE_FILE),
})}`;

// The latest snapshot's pool total for the season shown (the first
// projected round's anchor; see lib/newSeason/anchor.ts), or "" when none.
const snapshotAnchor = latestSnapshotAnchor(`data/${SEASON_YEAR}/snapshots`);
const seasonSnapshotAnchor = snapshotAnchor ? JSON.stringify(snapshotAnchor) : "";

const nextConfig: NextConfig = {
  ...(devDistDir ? { distDir: devDistDir, typescript: { tsconfigPath: "tsconfig.rolltest.json" } } : {}),
  // No "X-Powered-By: Next.js".
  poweredByHeader: false,
  // Security headers on every response (lib/securityHeaders.ts); the
  // Content-Security-Policy is report-only for now.
  async headers() {
    return [
      {
        source: "/:path*",
        headers: securityHeaders({ production: process.env.NODE_ENV === "production" }),
      },
    ];
  },
  // The results archive reads one round file per request with fs, which
  // the tracer can't see, so ship every season's games/ files with the
  // Live routes (all small JSON).
  outputFileTracingIncludes: {
    "/live/**": ["./data/*/games/*.json"],
  },
  // Inlined into server and browser code so both see the same round.
  env: {
    DEBUG_AS_OF_ROUND: asOfRound === null ? "" : String(asOfRound),
    DEBUG_SEASON: DEBUG_SEASON === null ? "" : String(DEBUG_SEASON),
    PLAYERS_DATA_SEASON: String(playersDataSeason),
    // The invented sample (DEBUG_SEASON only; see lib/season/dataSource.ts).
    PLAYERS_ARE_SAMPLE: players.sample ? "true" : "",
    SEASON_SNAPSHOT_ANCHOR: seasonSnapshotAnchor,
  },
  turbopack: {
    resolveAlias,
  },
};

export default nextConfig;
