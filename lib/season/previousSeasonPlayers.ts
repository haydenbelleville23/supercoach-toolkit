import raw from "previous-season-players";

import { withCleanName } from "@/lib/players/cleanName";
import type { Player } from "@/types/player";

/**
 * Last season's final players, loaded only while the season shown has its
 * own players file but no completed round yet (see
 * previousPlayersSource in dataSource.ts). Fixture Difficulty uses them
 * then, so the preseason still shows "Based on 2026 results" once 2027's
 * players are in. Null otherwise (in production for 2026, and in tests
 * unless a test mocks it).
 */
export const PREVIOUS_SEASON_PLAYERS: Player[] | null = Array.isArray(raw)
  ? (raw as Player[]).map(withCleanName)
  : null;
