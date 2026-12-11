import { closeSync, existsSync, openSync, readSync } from "node:fs";
import path from "node:path";

/**
 * data/2026/players-complete.json (103 MB) is stored with Git LFS. CI checks
 * the repository out without LFS (no LFS download), which leaves a small
 * pointer file instead; tests that need the real file skip there.
 */
export const PLAYERS_COMPLETE_FILE = path.resolve("data/2026/players-complete.json");

function isRealFile(file: string): boolean {
  if (!existsSync(file)) return false;
  const fd = openSync(file, "r");
  try {
    const head = Buffer.alloc(64);
    const read = readSync(fd, head, 0, head.length, 0);
    return !head.subarray(0, read).toString("utf8").startsWith("version https://git-lfs");
  } finally {
    closeSync(fd);
  }
}

/** True when the real players-complete.json is here (not missing, not an LFS pointer). */
export const PLAYERS_COMPLETE_AVAILABLE = isRealFile(PLAYERS_COMPLETE_FILE);
