export type PlayerHistoryRow = {
  round: number;
  score: number | null;
  price: number | null;
  priceChange: number | null;
  games: number;
  opponent: string | null;
  homeAway: "H" | "A" | null;
};

export type Player = {
  id: number;
  championDataId: string | null;
  name: string;

  team: string;
  teamName: string;

  positions: string[];

  price: number;
  games: number;

  average: number;
  average3: number;
  average5: number;

  recentScores: number[];
  history: PlayerHistoryRow[];

  /**
   * Our scaled engine's breakeven for the next round (0 if none). Null for a
   * player built from the season's list alone (no details yet): shown as a
   * dash.
   */
  breakeven: number | null;

  /**
   * Percentage of teams that own the player. No public source is wired in
   * yet, so this is null for every player and the UI hides it.
   */
  ownership: number | null;

  /**
   * Games played in the previous season (public per-player record).
   * 0 for a debutant, which projectScore uses for the pre-debut 50 rule.
   */
  previousGames: number;

  /**
   * Average in the previous season (public per-player record), 0 if he
   * didn't play. projectScore uses it before he plays this season.
   */
  previousAverage: number;

  active: boolean;
  availability: string | null;
};