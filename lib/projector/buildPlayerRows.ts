import { CURRENT_COMPLETED_ROUND } from "@/data/season";
import { getFixtures, getTeamFixture, roundHasFixtures } from "@/lib/fixtures";
import { createSeasonRows } from "@/lib/priceEngine/createSeasonRows";
import { currentMatchup } from "@/lib/fixtureDifficulty/current";
import { isPreDebutRookie, projectionBasis, usesLastSeason } from "@/lib/planner/projectScore";
import { getProjectedScore } from "@/lib/projector/getProjectedScore";
import type { ProjectionMode } from "@/lib/projector/projectionModes";
import type { Player } from "@/types/player";
import type { SeasonProjectionRow } from "@/types/projection";

/** Scores typed in for future rounds: round -> score (null clears the round). */
export type ScoreEdits = Readonly<Record<number, number | null>>;

export function buildPlayerRows(
  player: Player,
  mode: ProjectionMode = "projected",
  edits: ScoreEdits = {},
  {
    matchup = false,
    includeLastSeason = true,
  }: {
    matchup?: boolean;
    /** Fixture Difficulty's "Include last season" setting (useIncludeLastSeason). */
    includeLastSeason?: boolean;
  } = {},
): SeasonProjectionRow[] {
  // Only rounds with fixtures: a round no team plays (e.g. no Opening
  // Round) isn't shown, so "BYE" only marks a club without a game in a
  // round others play. A round he actually played in always stays. With no
  // fixtures loaded at all, every round stays (and is marked, not a bye).
  const anyFixtures = getFixtures().length > 0;
  const rows = createSeasonRows().filter(
    (row) =>
      !anyFixtures ||
      roundHasFixtures(row.round) ||
      player.history.some((item) => item.round === row.round && item.games > 0),
  );
  // Shown only where it was added: Projected mode, switch on, not a debutant.
  const showMatchup =
    matchup && mode === "projected" && !isPreDebutRookie(player, CURRENT_COMPLETED_ROUND);
  // Projected mode, or any mode before he has played (it falls back to
  // Projected), when the projection leans on last season.
  const fromLastSeason =
    (mode === "projected" || player.games === 0) &&
    usesLastSeason(projectionBasis(player, CURRENT_COMPLETED_ROUND));

  return rows.map((row) => {
    const teamFixture = getTeamFixture(
      player.team,
      row.round,
    );

    const historicalRow = player.history.find(
      (item) => item.round === row.round,
    );

    if (row.round <= CURRENT_COMPLETED_ROUND) {
      if (!historicalRow) {
        return {
          ...row,
          opponent: teamFixture?.opponent ?? null,
          homeAway: teamFixture?.homeAway ?? null,
        };
      }

      return {
        ...row,
        played: historicalRow.games > 0,
        isActual: true,
        score: historicalRow.score,

        price:
          row.round === CURRENT_COMPLETED_ROUND
            ? player.price
            : historicalRow.price,

        priceChange:
          row.round === CURRENT_COMPLETED_ROUND
            ? null
            : historicalRow.priceChange,

        breakEven:
          row.round === CURRENT_COMPLETED_ROUND
            ? player.breakeven
            : null,

        opponent:
          teamFixture?.opponent ??
          historicalRow.opponent,

        homeAway:
          teamFixture?.homeAway ??
          historicalRow.homeAway,
      };
    }

    // Bye: no game, so no score and the price holds.
    if (!teamFixture) {
      return {
        ...row,
        played: false,
        isActual: false,
        score: null,
        opponent: null,
        homeAway: null,
        ...(anyFixtures ? {} : { noFixtures: true }),
      };
    }

        // An edited score wins in every mode.
        const edited = Object.prototype.hasOwnProperty.call(edits, row.round);

        const suggestedScore = edited
          ? edits[row.round]
          : getProjectedScore({
              player,
              round: row.round,
              completedRound: CURRENT_COMPLETED_ROUND,
              mode,
              matchup,
              includeLastSeason,
            });
    
        return {
          ...row,
          played: true,
          isActual: false,
          score: suggestedScore,
          opponent: teamFixture?.opponent ?? null,
          homeAway: teamFixture?.homeAway ?? null,
          matchupAdjustment: showMatchup && !edited
            ? (currentMatchup(player, row.round, includeLastSeason)?.value ?? null)
            : null,
          ...(edited ? { edited: true } : {}),
          ...(!edited && fromLastSeason && suggestedScore !== null ? { lastSeason: true } : {}),
        };
      });
    }
    