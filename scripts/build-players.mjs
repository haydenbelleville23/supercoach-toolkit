/**
 * npm run build:players [-- --season 2027] [--from-list] [--accept-detail-mismatch]
 *
 * Runs both player builders with the same arguments (npm would otherwise
 * pass them to the last command only): buildPlayersDataset.mjs, then
 * build-players-normalised.ts. Local files only; no network requests.
 */
import { spawnSync } from "node:child_process";
import process from "node:process";

const args = process.argv.slice(2);

for (const step of [
  ["scripts/buildPlayersDataset.mjs"],
  ["--no-warnings", "scripts/build-players-normalised.ts"],
]) {
  const result = spawnSync(process.execPath, [...step, ...args], { stdio: "inherit" });
  if (result.status !== 0) process.exit(result.status ?? 1);
}
