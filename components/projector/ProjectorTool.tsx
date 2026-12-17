"use client";

import { useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";

import LiveIndicator from "@/components/layout/LiveIndicator";
import PlayerSearchBar from "@/components/projector/PlayerSearchBar";
import PlayerStatChips from "@/components/projector/PlayerStatChips";
import WatchlistStar from "@/components/ui/WatchlistStar";
import { useWatchlist } from "@/lib/watchlist/useWatchlist";
import ProjectionModeControl from "@/components/projector/ProjectionModeControl";
import ComparisonTable from "@/components/projector/ComparisonTable";
import ProjectorViewToggle from "@/components/projector/ProjectorViewToggle";
import SeasonProjectionTable, { FUTURE_PRICES_INFO } from "@/components/projector/SeasonProjectionTable";
import InfoPopover from "@/components/ui/InfoPopover";
import {
  comparisonStorageKey,
  DEFAULT_COMPARISON_SCORES,
  formatComparisonParam,
  parseComparisonParam,
  parseProjectorView,
  projectorViewQuery,
  type ProjectorView,
} from "@/lib/projector/comparison";
import MatchupSwitch from "@/components/ui/MatchupSwitch";
import { useIncludeLastSeason } from "@/lib/fixtureDifficulty/useIncludeLastSeason";
import { useMatchupSetting } from "@/lib/fixtureDifficulty/useMatchupSetting";
import { useLiveRoundContext } from "@/lib/liveMatch/useLiveRoundContext";
import { buildPlayerRows, type ScoreEdits } from "@/lib/projector/buildPlayerRows";
import { calculateScaledProjectionRows as calculateProjectionRows } from "@/lib/projector/calculateScaledProjectionRows";
import { playerRepository } from "@/lib/repository/PlayerRepository";

import type { ProjectionMode } from "@/lib/projector/projectionModes";
import type { SeasonProjectionRow } from "@/types/projection";
import { resolvePlayerParam } from "@/lib/players/playerLink";
import { SEASON_YEAR } from "@/data/season";
import { priorSeasonLabel } from "@/lib/planner/projectScore";

const players = playerRepository.getAll();

export const COMPARISON_INFO =
  "Score and Price are your projection: your score for each round, or the projection, following the settings above (prefill and Matchup). Edit any round as in Season projection. The three columns on the right are flat scores: his price after each round if he scores that number every round from now on, whatever the settings. Estimates until confirmed by actual weekly price movements.";

/**
 * Opens the player named in ?p=<feed_id> (links from Cash Cows, Live,
 * Results and the Watchlist; stable across seasons), or a legacy
 * ?player=<id> while the season shown is 2026 (lib/players/playerLink.ts).
 * Anything else falls back to the first player, with no error. Keyed on
 * the id so following a link to another player starts fresh.
 */
export default function ProjectorToolFromUrl() {
  const params = useSearchParams();
  const requested = resolvePlayerParam(params, players, SEASON_YEAR);

  const initialPlayerId = requested?.id ?? players[0].id;

  return (
    <ProjectorTool
      key={initialPlayerId}
      initialPlayerId={initialPlayerId}
      initialView={parseProjectorView(params.get("view"))}
      initialScores={parseComparisonParam(params.get("c"))}
    />
  );
}

/** The last comparison scores used in this browser, or the defaults. */
function storedComparisonScores(): string[] {
  try {
    const stored = parseComparisonParam(window.localStorage.getItem(comparisonStorageKey(SEASON_YEAR)));
    if (stored) return stored;
  } catch {
    // Storage blocked: the defaults.
  }
  return [...DEFAULT_COMPARISON_SCORES];
}

function ProjectorTool({
  initialPlayerId,
  initialView,
  initialScores,
}: {
  initialPlayerId: number;
  initialView: ProjectorView;
  /** From ?c= (a shared link wins over this browser's last scores). */
  initialScores: string[] | null;
}) {
  // Season projection or Comparison, kept in the URL with the scores.
  const [view, setView] = useState<ProjectorView>(initialView);
  const [comparisonTexts, setComparisonTexts] = useState<string[]>(
    () => initialScores ?? storedComparisonScores(),
  );

  function syncUrl(nextView: ProjectorView, texts: readonly string[]) {
    const query = projectorViewQuery(new URLSearchParams(window.location.search), nextView, texts);
    window.history.replaceState(window.history.state, "", `${window.location.pathname}${query}${window.location.hash}`);
  }

  function changeView(nextView: ProjectorView) {
    setView(nextView);
    syncUrl(nextView, comparisonTexts);
  }

  function changeComparisonText(index: number, text: string) {
    const next = comparisonTexts.map((t, i) => (i === index ? text : t));
    setComparisonTexts(next);
    syncUrl("comparison", next);
    try {
      window.localStorage.setItem(comparisonStorageKey(SEASON_YEAR), formatComparisonParam(next));
    } catch {
      // Storage blocked: the scores still work for this page view.
    }
  }

  const watchlist = useWatchlist();
  const [selectedPlayerId, setSelectedPlayerId] =
    useState(initialPlayerId);

  const [projectionMode, setProjectionMode] =
    useState<ProjectionMode>("projected");

  const selectedPlayer =
    playerRepository.getById(selectedPlayerId) ??
    players[0];

  // "Matchup adjustment" (on by default, remembered in this browser).
  const [matchupOn, setMatchupOn] = useMatchupSetting();
  const [includeLastSeason] = useIncludeLastSeason();

  // Scores typed in (round -> score). They win in every mode, are marked
  // as edited, and are cleared by picking a mode or another player.
  const [edits, setEdits] = useState<ScoreEdits>({});

  const [seasonRows, setSeasonRows] = useState<
    SeasonProjectionRow[]
  >(() =>
    calculateProjectionRows(
      buildPlayerRows(selectedPlayer, "projected", {}, { matchup: matchupOn, includeLastSeason }),
      selectedPlayer,
    ),
  );

  // Rebuild when either setting changes (including the saved values
  // loading); edits are kept.
  const settings = `${matchupOn}:${includeLastSeason}`;
  const [rowsSettings, setRowsSettings] = useState(settings);
  if (rowsSettings !== settings) {
    setRowsSettings(settings);
    setSeasonRows(
      calculateProjectionRows(
        buildPlayerRows(selectedPlayer, projectionMode, edits, { matchup: matchupOn, includeLastSeason }),
        selectedPlayer,
      ),
    );
  }

  // Next round's k updates from live scores as games finish; recalculate
  // the displayed prices whenever it changes.
  const { contexts, isLive } = useLiveRoundContext();

  const displayedRows = useMemo(
    () =>
      calculateProjectionRows(
        seasonRows,
        selectedPlayer,
        contexts,
      ),
    [seasonRows, selectedPlayer, contexts],
  );

  function handlePlayerChange(playerId: number) {
    const player =
      playerRepository.getById(playerId) ??
      players[0];

    const newRows = buildPlayerRows(
      player,
      projectionMode,
      {},
      { matchup: matchupOn, includeLastSeason },
    );

    setEdits({});
    setSelectedPlayerId(player.id);
    setSeasonRows(
      calculateProjectionRows(newRows, player),
    );
  }

  function handleProjectionModeChange(
    mode: ProjectionMode,
  ) {
    setProjectionMode(mode);
    // As before Custom was removed: a new mode refills every future round.
    setEdits({});

    setSeasonRows(
      calculateProjectionRows(
        buildPlayerRows(selectedPlayer, mode, {}, { matchup: matchupOn, includeLastSeason }),
        selectedPlayer,
      ),
    );
  }

  function updateSeasonScore(
    round: number,
    score: number | null,
  ) {
    // The mode stays as it is; the round is marked as edited.
    const nextEdits = { ...edits, [round]: score };
    setEdits(nextEdits);

    setSeasonRows(
      calculateProjectionRows(
        buildPlayerRows(selectedPlayer, projectionMode, nextEdits, { matchup: matchupOn, includeLastSeason }),
        selectedPlayer,
      ),
    );
  }

  const viewHeading = (
    <div className="flex items-center gap-1">
      <h2 className="sr-only">{view === "season" ? "Season projection" : "Comparison"}</h2>
      <ProjectorViewToggle value={view} onChange={changeView} />
      {view === "season" ? (
        <InfoPopover label="About future prices" widthRem={16}>
          {FUTURE_PRICES_INFO}
        </InfoPopover>
      ) : (
        <InfoPopover label="About the comparison" widthRem={16}>
          {COMPARISON_INFO}
        </InfoPopover>
      )}
    </div>
  );

  return (
    <>
      {/*
        The toolbar: each control once. Phones: the search on its own full
        row, then the mode and the Matchup switch (wrapping if needed).
        From sm up: one row, the search taking the spare width.
      */}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <div className="w-full min-w-0 sm:w-auto sm:flex-1">
          <PlayerSearchBar
            players={players}
            selectedPlayer={selectedPlayer}
            onChange={handlePlayerChange}
          />
        </div>

        {/* Shared by both views; in Comparison they drive Score and Price only. */}
        <ProjectionModeControl
          value={projectionMode}
          onChange={handleProjectionModeChange}
        />

        <MatchupSwitch on={matchupOn} onChange={setMatchupOn} />
      </div>

      <div className="mt-2 flex items-start gap-2">
        <WatchlistStar
          playerId={selectedPlayer.id}
          playerName={selectedPlayer.name}
          watchlist={watchlist}
          size="md"
        />
        <div className="min-w-0 flex-1">
          <PlayerStatChips player={selectedPlayer} />
        </div>
      </div>

      <div className="mt-3">
        {isLive && (
          <LiveIndicator className="mb-2" />
        )}

        {view === "season" ? (
          <SeasonProjectionTable
            rows={displayedRows}
            startingPrice={selectedPlayer.price}
            onScoreChange={updateSeasonScore}
            lastSeasonLabel={priorSeasonLabel(selectedPlayer)}
            heading={viewHeading}
          />
        ) : (
          <ComparisonTable
            player={selectedPlayer}
            contexts={contexts}
            rows={displayedRows}
            onScoreChange={updateSeasonScore}
            lastSeasonLabel={priorSeasonLabel(selectedPlayer)}
            texts={comparisonTexts}
            onTextChange={changeComparisonText}
            heading={viewHeading}
          />
        )}
      </div>
    </>
  );
}
