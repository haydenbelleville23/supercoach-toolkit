"use client";

import { projectorHref } from "@/lib/players/playerLink";
import { Search, SlidersHorizontal, X } from "lucide-react";
import { useDeferredValue, useMemo, useState } from "react";

import LastSeasonTag from "@/components/ui/LastSeasonTag";
import { priorSeasonLabel } from "@/lib/planner/projectScore";
import { PAGE_NAME_VARIANT } from "@/lib/players/shortName";
import RiseValue from "@/components/cashcows/RiseValue";
import PriceRangeControl from "@/components/cashcows/PriceRangeControl";
import SamplePlayersLabel from "@/components/season/SamplePlayersLabel";
import PreseasonPage, { SeasonCompletePage } from "@/components/season/PreseasonNotice";
import Header from "@/components/layout/Header";
import LiveIndicator from "@/components/layout/LiveIndicator";
import PageHeader from "@/components/layout/PageHeader";
import AvailabilityBadge from "@/components/ui/AvailabilityBadge";
import AvailabilitySampleNotice from "@/components/ui/AvailabilitySampleNotice";
import DataTable, { type DataTableColumn } from "@/components/ui/DataTable";
import InfoPopover from "@/components/ui/InfoPopover";
import MatchupSwitch from "@/components/ui/MatchupSwitch";
import PlayerCell from "@/components/ui/PlayerCell";
import PlayerListFilterControl, {
  EmptyWatchlistMessage,
  type PlayerListFilter,
} from "@/components/ui/PlayerListFilter";
import WatchlistStar from "@/components/ui/WatchlistStar";
import { CURRENT_COMPLETED_ROUND, FINAL_ROUND, IS_SEASON_COMPLETE, PLAYERS_STATE, SEASON_YEAR } from "@/data/season";
import { availabilityFor, availabilitySnapshot, selectionDataLoaded } from "@/lib/availability";
import { matchesAvailabilityFilter, type AvailabilityFilter } from "@/lib/availability/filter";
import {
  calculateCashCowRows,
  cashCowHiddenReason,
  hasBreakeven,
  HIDDEN_REASON_LABELS,
  type CashCowHiddenReason,
} from "@/lib/cashcows";
import type { CashCowRise, CashCowRow, CashCowScoreOverrides } from "@/lib/cashcows";
import { countHidden, countLineText, hiddenGroupLines, hiddenTotal, NO_HIDDEN } from "@/lib/cashcows/countLine";
import { CASH_COW_COLUMNS } from "@/lib/cashcows/columnLabels";
import {
  NO_PRICE_RANGE,
  isPriceRangeActive,
  matchesPriceRange,
  priceRangeLabel,
  priceSliderBounds,
  type PriceRange,
} from "@/lib/cashcows/priceRange";
import { useIncludeLastSeason } from "@/lib/fixtureDifficulty/useIncludeLastSeason";
import { useMatchupSetting } from "@/lib/fixtureDifficulty/useMatchupSetting";
import { formatChangeCompact, formatMoneyCompact } from "@/lib/format";
import { isListedRound } from "@/lib/fixtures";
import { useLiveRoundContext } from "@/lib/liveMatch/useLiveRoundContext";
import { isPlaceholderId, placeholderToPlayer } from "@/lib/planner/placeholders";
import { useMyTeam } from "@/lib/planner/useMyTeam";
import type { ProjectionMode } from "@/lib/projector";
import { normaliseSearchText } from "@/lib/players/playerSearch";
import { parseProjectionMode } from "@/lib/projector/projectionModes";
import { playerRepository } from "@/lib/repository/PlayerRepository";
import { sortRows, type SortState, type SortValue } from "@/lib/table/sortRows";
import { SM_UP, useMediaQuery } from "@/lib/ui/useMediaQuery";
import { useWatchlist } from "@/lib/watchlist/useWatchlist";
import type { Player } from "@/types/player";

type SortMode =
  | "peak-gain"
  | "rise-1"
  | "rise-3"
  | "rise-5"
  | "price-high"
  | "price-low"
  | "breakeven-low"
  | "breakeven-high";

type PositionFilter = "ALL" | "DEF" | "MID" | "RUC" | "FWD";

/** How many future round columns to show. "none" is phones only (their default). */
type RoundsShown = "none" | "3" | "6" | "all";

const players = playerRepository.getAll();
const PLAYERS_BY_ID = new Map(players.map((player) => [player.id, player]));
const PLAYER_IDS: ReadonlySet<number> = new Set(players.map((player) => player.id));
const PRICE_BOUNDS = priceSliderBounds(players.map((player) => player.price));

// Search keys, as the player pickers use them: accents, punctuation and
// masked tokens don't matter ("alex *** condon" finds Alex Condon).
const searchKeys = new WeakMap<Player, string>();
function searchKey(player: Player): string {
  let key = searchKeys.get(player);
  if (key === undefined) {
    key = normaliseSearchText(player.name);
    searchKeys.set(player, key);
  }
  return key;
}

const clubs = Array.from(new Set(players.map((player) => player.team))).sort((a, b) => a.localeCompare(b));

// Round columns: only rounds with fixtures (no Round 0 without an Opening Round).
const futureRounds = Array.from(
  { length: FINAL_ROUND - CURRENT_COMPLETED_ROUND },
  (_, index) => CURRENT_COMPLETED_ROUND + index + 1,
).filter(isListedRound);

// Compact from seven digits ("$241.5M"), so a value never overlaps the next cell.
const formatGain = formatChangeCompact;

function getGainColour(value: number | null): string {
  if (value === null) return "text-slate-400";
  if (value < 0) return "text-red-400";
  if (value < 10_000) return "text-slate-300";
  if (value < 20_000) return "text-blue-400";
  if (value < 30_000) return "text-amber-400";
  return "text-emerald-400";
}

/**
 * A table row: the player, and his projection when he has one. Without
 * one (a "Rookie (TBC)" placeholder, or a player Cash Cows doesn't list,
 * `hidden` saying why) the row has dashes: in My team and Watchlist for
 * the user's own players, and in All players when a search matches him.
 */
type TableRow = {
  player: Player;
  data: CashCowRow | null;
  placeholder: boolean;
  hidden?: CashCowHiddenReason;
};

type RiseKey = "rise1" | "rise3" | "rise5";

/**
 * The BE column: his published breakeven once he has two scores. Before
 * Round 1 (preseason), a player without two scores shows the breakeven
 * for his third game, the first round his price can change, with his
 * earlier games at their projected scores. In season he keeps the dash
 * until two scores, as before. Null (a dash) at the search limits or when
 * the price can't change.
 */
function shownBreakeven(row: TableRow): number | null {
  if (!row.data) return null;
  if (hasBreakeven(row.player) && row.player.breakeven !== null) return row.player.breakeven;
  if (PLAYERS_STATE !== "beforeRound1") return null;
  const breakEven = row.data.firstChangeBreakEven;
  return breakEven === null ? null : Math.ceil(breakEven);
}

/** What each sortable column sorts by (missing values sort last). */
const SORT_VALUES: Record<string, (row: TableRow) => SortValue> = {
  player: (row) => row.player.name,
  price: (row) => row.player.price,
  breakeven: (row) => shownBreakeven(row),
  projectedAverage: (row) => row.data?.projectedAverage ?? null,
  toppedOutGain: (row) => row.data?.toppedOutGain ?? null,
  toppedOutRound: (row) => row.data?.toppedOutRound ?? null,
  rise1: (row) => row.data?.rise1 ?? null,
  rise3: (row) => row.data?.rise3 ?? null,
  rise5: (row) => row.data?.rise5 ?? null,
};

/** The sort dropdown's modes, each a column and direction. */
const SORT_MODES: Record<SortMode, SortState> = {
  "peak-gain": { columnId: "toppedOutGain", direction: "desc" },
  "rise-1": { columnId: "rise1", direction: "desc" },
  "rise-3": { columnId: "rise3", direction: "desc" },
  "rise-5": { columnId: "rise5", direction: "desc" },
  "price-high": { columnId: "price", direction: "desc" },
  "price-low": { columnId: "price", direction: "asc" },
  "breakeven-low": { columnId: "breakeven", direction: "asc" },
  "breakeven-high": { columnId: "breakeven", direction: "desc" },
};

const SORT_LABELS: Record<SortMode, string> = {
  "peak-gain": CASH_COW_COLUMNS.peakGain.sortLabel!,
  "rise-1": CASH_COW_COLUMNS.rise1.sortLabel!,
  "rise-3": CASH_COW_COLUMNS.rise3.sortLabel!,
  "rise-5": CASH_COW_COLUMNS.rise5.sortLabel!,
  "price-high": "Price: High to Low",
  "price-low": "Price: Low to High",
  "breakeven-low": "Breakeven: Low to High",
  "breakeven-high": "Breakeven: High to Low",
};

const DEFAULT_SORT = SORT_MODES["peak-gain"];

/** The dropdown mode for a sort, or null if only a header click gives it. */
function sortModeFor(sort: SortState): SortMode | null {
  const match = Object.entries(SORT_MODES).find(
    ([, mode]) => mode.columnId === sort.columnId && mode.direction === sort.direction,
  );
  return match ? (match[0] as SortMode) : null;
}

const COLUMN_NAMES: Record<string, string> = {
  player: "Player",
  projectedAverage: CASH_COW_COLUMNS.projectedAverage.header,
  toppedOutRound: CASH_COW_COLUMNS.peakRound.header,
  toppedOutGain: CASH_COW_COLUMNS.peakGain.header,
  rise1: CASH_COW_COLUMNS.rise1.sortLabel!,
  rise3: CASH_COW_COLUMNS.rise3.sortLabel!,
  rise5: CASH_COW_COLUMNS.rise5.sortLabel!,
  price: CASH_COW_COLUMNS.price.header,
  breakeven: "Breakeven",
};

const AVAILABILITY_LABELS: Record<AvailabilityFilter, string> = {
  all: "All",
  available: "Available",
  selected: "Selected",
};

const control =
  "h-11 rounded-lg border border-slate-700 bg-slate-950 px-3 text-sm text-white outline-none focus:border-violet-500 focus:ring-2 focus:ring-violet-500/20";

export default function CashCowsPage() {
  // No players or prices before the season's AFL SuperCoach launch.
  if (PLAYERS_STATE === "none") {
    return (
      <PreseasonPage
        title="Cash Cows"
        description="Compare projected cash generation, breakevens and price rises across every AFL SuperCoach player."
      />
    );
  }

  // Every round played: nothing left to project.
  if (IS_SEASON_COMPLETE) {
    return (
      <SeasonCompletePage
        title="Cash Cows"
        description="Compare projected cash generation, breakevens and price rises across every AFL SuperCoach player."
      />
    );
  }

  return <CashCows />;
}

function CashCows() {
  const [projectionMode, setProjectionMode] = useState<ProjectionMode>("projected");
  const [searchQuery, setSearchQuery] = useState("");

  // Shared by the sort dropdown and the sortable column headers.
  const [sort, setSort] = useState<SortState>(DEFAULT_SORT);
  const sortMode = sortModeFor(sort);

  const [positionFilter, setPositionFilter] = useState<PositionFilter>("ALL");
  const [priceRange, setPriceRange] = useState<PriceRange>(NO_PRICE_RANGE);
  const [clubFilter, setClubFilter] = useState("ALL");
  // Status filter (All / Available / Selected) for the next round.
  const [availabilityFilter, setAvailabilityFilter] = useState<AvailabilityFilter>("all");
  const [visibleCount, setVisibleCount] = useState(50);

  // Phones: position, price, club and status sit behind "Filters".
  const [filtersOpen, setFiltersOpen] = useState(false);

  // Round columns: Next 6 on desktop; hidden on phones until chosen.
  const smUp = useMediaQuery(SM_UP, true);
  const [roundsChoice, setRoundsChoice] = useState<RoundsShown | null>(null);
  const roundsShown: RoundsShown =
    roundsChoice === "none" && smUp ? "6" : (roundsChoice ?? (smUp ? "6" : "none"));
  const shownRounds =
    roundsShown === "none"
      ? []
      : roundsShown === "all"
        ? futureRounds
        : futureRounds.slice(0, Number(roundsShown));

  // "Matchup adjustment": one setting shared with the Projector and planner.
  const [matchupOn, setMatchupOn] = useMatchupSetting();
  const [includeLastSeason] = useIncludeLastSeason();

  const [scoreOverrides, setScoreOverrides] = useState<CashCowScoreOverrides>({});

  // Next round's k updates from live scores as games finish.
  const { contexts, isLive } = useLiveRoundContext();

  // All players | My team | Watchlist.
  const myTeam = useMyTeam();
  const watchlist = useWatchlist(PLAYER_IDS);
  const [listFilter, setListFilter] = useState<PlayerListFilter>("all");

  // The user's squad as players: real players found in the data, plus
  // "Rookie (TBC)" placeholders. Ids the data doesn't know are left out,
  // so the My team count and the list always agree.
  const myTeamPlayers = useMemo(() => {
    const placeholders = new Map((myTeam?.placeholders ?? []).map((p) => [p.id, placeholderToPlayer(p)]));
    return (myTeam?.players ?? [])
      .map((entry) => (isPlaceholderId(entry.id) ? placeholders.get(entry.id) : PLAYERS_BY_ID.get(entry.id)))
      .filter((player): player is Player => player !== undefined);
  }, [myTeam]);
  const myTeamIds = useMemo(() => new Set(myTeamPlayers.map((p) => p.id)), [myTeamPlayers]);

  // Filters inside the phone "Filters" panel.
  const panelFilterCount = [
    positionFilter !== "ALL",
    isPriceRangeActive(priceRange),
    clubFilter !== "ALL",
    availabilityFilter !== "all",
  ].filter(Boolean).length;

  function clearFilters() {
    setSearchQuery("");
    setPositionFilter("ALL");
    setPriceRange(NO_PRICE_RANGE);
    setClubFilter("ALL");
    setAvailabilityFilter("all");
    setListFilter("all");
  }

  function resetFilters() {
    clearFilters();
    setProjectionMode("projected");
    setSort(DEFAULT_SORT);
  }

  // Every player's projection. Kept apart from the filters so typing in
  // the search box or changing a filter doesn't project everyone again.
  const allRows = useMemo(
    () =>
      calculateCashCowRows(players, projectionMode, scoreOverrides, contexts, { matchup: matchupOn, includeLastSeason }).map(
        (data): TableRow => ({ player: data.player, data, placeholder: false }),
      ),
    [contexts, projectionMode, matchupOn, includeLastSeason, scoreOverrides],
  );

  // Players All players doesn't list (lib/cashcows/eligibility.ts), with
  // the reason: counted in the count line, and listed when searched for.
  const hiddenRows = useMemo(() => {
    const listed = new Set(allRows.map((row) => row.player.id));
    return players
      .filter((player) => !listed.has(player.id))
      .map((player): TableRow => ({ player, data: null, placeholder: false, hidden: cashCowHiddenReason(player) }));
  }, [allRows]);

  // The players a scope lists. All players: everyone with a projection.
  // My team and Watchlist: every one of the user's players, projected or not.
  const scopeRows = useMemo(() => {
    if (listFilter === "all") return allRows;

    const projected = new Map(allRows.map((row) => [row.player.id, row]));
    const scopePlayers =
      listFilter === "my-team"
        ? myTeamPlayers
        : [...watchlist.ids].map((id) => PLAYERS_BY_ID.get(id)).filter((p): p is Player => p !== undefined);

    return scopePlayers.map((player): TableRow => {
      const row = projected.get(player.id);
      if (row) return row;
      return isPlaceholderId(player.id)
        ? { player, data: null, placeholder: true }
        : { player, data: null, placeholder: false, hidden: cashCowHiddenReason(player) };
    });
  }, [allRows, listFilter, myTeamPlayers, watchlist.ids]);

  // Typing stays responsive: the table catches up with the search text a
  // moment later instead of on every keystroke.
  const deferredSearch = useDeferredValue(searchQuery);

  // Filtering and sorting only: the projections above are reused. In All
  // players, hidden players the search matches go at the end, whatever the
  // sort. `counts` always describes this list.
  const { filteredRows, counts } = useMemo(() => {
    const normalisedSearch = normaliseSearchText(deferredSearch);

    const matches = (row: TableRow) =>
      (normalisedSearch === "" || searchKey(row.player).includes(normalisedSearch)) &&
      (positionFilter === "ALL" || row.player.positions.includes(positionFilter)) &&
      (clubFilter === "ALL" || row.player.team === clubFilter) &&
      // The current price (after the as-of round).
      matchesPriceRange(row.player.price, priceRange) &&
      matchesAvailabilityFilter(row.player, availabilityFilter, CURRENT_COMPLETED_ROUND + 1, availabilitySnapshot);

    // The whole list is sorted here, before paging, so the table only
    // shows the sort (manualSorting).
    const listed = sortRows(scopeRows.filter(matches), SORT_VALUES[sort.columnId], sort.direction);

    if (listFilter !== "all") {
      return {
        filteredRows: listed,
        counts: {
          total: listed.length,
          hiddenShown: 0,
          hidden: NO_HIDDEN,
          placeholders: listed.filter((row) => row.placeholder).length,
          noProjection: countHidden(listed),
        },
      };
    }

    const hiddenMatches = hiddenRows.filter(matches);
    const hiddenShown = normalisedSearch === "" ? [] : sortRows(hiddenMatches, SORT_VALUES.player, "asc");

    return {
      filteredRows: [...listed, ...hiddenShown],
      counts: {
        total: listed.length + hiddenMatches.length,
        hiddenShown: hiddenShown.length,
        hidden: countHidden(hiddenMatches),
        placeholders: 0,
        noProjection: NO_HIDDEN,
      },
    };
  }, [
    scopeRows,
    hiddenRows,
    listFilter,
    availabilityFilter,
    deferredSearch,
    sort,
    positionFilter,
    priceRange,
    clubFilter,
  ]);

  const visibleRows = useMemo(() => filteredRows.slice(0, visibleCount), [filteredRows, visibleCount]);

  function updateProjectedScore(playerId: number, round: number, value: string) {
    const trimmedValue = value.trim();

    setScoreOverrides((current) => {
      const playerOverrides = { ...(current[playerId] ?? {}) };

      if (trimmedValue === "") {
        delete playerOverrides[round];

        if (Object.keys(playerOverrides).length === 0) {
          const updated = { ...current };
          delete updated[playerId];
          return updated;
        }

        return { ...current, [playerId]: playerOverrides };
      }

      const parsedScore = Number(trimmedValue);

      if (!Number.isFinite(parsedScore) || parsedScore < 0) {
        return current;
      }

      return { ...current, [playerId]: { ...playerOverrides, [round]: Math.round(parsedScore) } };
    });
  }

  // Show the first 50 rows again whenever a filter or sort changes
  // (adjusted during render rather than in an effect).
  const filterKey = [
    searchQuery,
    projectionMode,
    matchupOn,
    positionFilter,
    priceRange.min,
    priceRange.max,
    clubFilter,
    availabilityFilter,
    sort.columnId,
    sort.direction,
    listFilter,
  ].join("|");

  const [visibleCountKey, setVisibleCountKey] = useState(filterKey);

  if (visibleCountKey !== filterKey) {
    setVisibleCountKey(filterKey);
    setVisibleCount(50);
  }

  function loadMoreRows() {
    setVisibleCount((current) => Math.min(current + 50, filteredRows.length));
  }

  const dash = <span className="text-slate-400">-</span>;

  const riseColumn = (id: RiseKey): DataTableColumn<TableRow> => ({
    id,
    header: CASH_COW_COLUMNS[id].header,
    info: CASH_COW_COLUMNS[id].info,
    width: 84,
    align: "right",
    sortValue: SORT_VALUES[id],
    cell: (row) => <RiseValue rise={row.data?.riseWindows[id] ?? (null as CashCowRise | null)} />,
    cellClassName: (row) => `font-semibold ${getGainColour(row.data?.[id] ?? null)}`,
  });

  const columns: DataTableColumn<TableRow>[] = [
    {
      id: "player",
      header: "Player",
      // Two lines of name, plus the 24px watchlist star.
      width: { base: 174, sm: 200 },
      sortValue: SORT_VALUES.player,
      firstSortDirection: "asc",
      cell: (row) =>
        row.placeholder ? (
          <PlayerCell
            name={row.player.name}
            team={row.player.team}
            positions={row.player.positions}
            nameVariant={PAGE_NAME_VARIANT.cashCows}
            badge="TBC"
            leading={<span aria-hidden="true" className="inline-block w-6 shrink-0" />}
          />
        ) : (
          <PlayerCell
            name={row.player.name}
            team={row.player.team}
            positions={row.player.positions}
            nameVariant={PAGE_NAME_VARIANT.cashCows}
            href={projectorHref(row.player) ?? undefined}
            leading={<WatchlistStar playerId={row.player.id} playerName={row.player.name} watchlist={watchlist} />}
            trailing={
              <>
                <AvailabilityBadge info={availabilityFor(row.player, CURRENT_COMPLETED_ROUND + 1)} />
                {row.hidden && (
                  <span data-hidden-reason={row.hidden} className="font-semibold text-amber-300">
                    {listFilter === "all" ? "Hidden" : "No projection"}: {HIDDEN_REASON_LABELS[row.hidden]}
                  </span>
                )}
              </>
            }
          />
        ),
    },
    {
      id: "price",
      header: CASH_COW_COLUMNS.price.header,
      info: CASH_COW_COLUMNS.price.info,
      width: 92,
      align: "right",
      // Pinned next to the player from the sm breakpoint up.
      pinFrom: "sm",
      sortValue: SORT_VALUES.price,
      cell: (row) => formatMoneyCompact(row.player.price),
    },
    {
      id: "breakeven",
      header: CASH_COW_COLUMNS.breakeven.header,
      info: CASH_COW_COLUMNS.breakeven.info,
      width: 64,
      align: "right",
      sortValue: SORT_VALUES.breakeven,
      firstSortDirection: "asc",
      // Under two scores: the breakeven for his third game (see shownBreakeven).
      cell: (row) => shownBreakeven(row) ?? dash,
      cellClassName: () => "text-slate-300",
    },
    {
      id: "projectedAverage",
      header: CASH_COW_COLUMNS.projectedAverage.header,
      info: CASH_COW_COLUMNS.projectedAverage.info,
      width: 72,
      align: "right",
      sortValue: SORT_VALUES.projectedAverage,
      cell: (row) =>
        row.data ? (
          <>
            {row.data.projectedAverage}
            {/* Screen readers only: the PROJ tooltip says the same. */}
            {row.data.lastSeason && <LastSeasonTag label={priorSeasonLabel(row.data.player)} />}
          </>
        ) : (
          dash
        ),
      cellClassName: () => "text-slate-300",
    },
    {
      id: "toppedOutGain",
      header: CASH_COW_COLUMNS.peakGain.header,
      info: CASH_COW_COLUMNS.peakGain.info,
      width: 104,
      align: "right",
      sortValue: SORT_VALUES.toppedOutGain,
      cell: (row) => (row.data ? formatGain(row.data.toppedOutGain) : dash),
      cellClassName: (row) => `font-semibold ${getGainColour(row.data?.toppedOutGain ?? null)}`,
    },
    {
      id: "toppedOutRound",
      header: CASH_COW_COLUMNS.peakRound.header,
      info: CASH_COW_COLUMNS.peakRound.info,
      width: 96,
      align: "right",
      sortValue: SORT_VALUES.toppedOutRound,
      firstSortDirection: "asc",
      cell: (row) => (row.data?.toppedOutRound == null ? "-" : `R${row.data.toppedOutRound}`),
      cellClassName: () => "text-slate-300",
    },
    riseColumn("rise1"),
    riseColumn("rise3"),
    riseColumn("rise5"),
    ...shownRounds.map(
      (round): DataTableColumn<TableRow> => ({
        id: `round-${round}`,
        header: `R${round}`,
        width: 80,
        align: "right",
        cell: (row) => {
          const projectedRound = row.data?.projectedRounds.find((item) => item.round === round);

          if (!projectedRound) {
            return dash;
          }

          const overriddenScore = scoreOverrides[row.player.id]?.[round];

          // The matchup adjustment is in the score (switch on), not shown here.
          return (
            <div>
              <div className={`text-xs font-semibold ${getGainColour(projectedRound.price - row.player.price)}`}>
                {formatMoneyCompact(projectedRound.price)}
              </div>

              <input
                type="text"
                inputMode="numeric"
                aria-label={`${row.player.name} round ${round} score`}
                value={overriddenScore ?? projectedRound.score}
                onChange={(event) => updateProjectedScore(row.player.id, round, event.target.value)}
                onFocus={(event) => event.currentTarget.select()}
                className={`mt-0.5 w-10 rounded border px-1.5 py-0.5 text-right text-xs tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-brand-green ${
                  overriddenScore !== undefined
                    ? "border-emerald-500 bg-emerald-500/10 text-emerald-300"
                    : "border-slate-700 bg-slate-950 text-slate-400"
                }`}
              />
            </div>
          );
        },
      }),
    ),
  ];

  // Removable chips for every active filter.
  const chips: { key: string; label: string; clear: () => void }[] = [
    searchQuery.trim() && { key: "search", label: `"${searchQuery.trim()}"`, clear: () => setSearchQuery("") },
    // (All players / My team / Watchlist shows its own choice: no chip.)
    positionFilter !== "ALL" && { key: "position", label: positionFilter, clear: () => setPositionFilter("ALL") },
    isPriceRangeActive(priceRange) && {
      key: "price",
      label: priceRangeLabel(priceRange),
      clear: () => setPriceRange(NO_PRICE_RANGE),
    },
    clubFilter !== "ALL" && { key: "club", label: clubFilter, clear: () => setClubFilter("ALL") },
    availabilityFilter !== "all" && {
      key: "availability",
      label: AVAILABILITY_LABELS[availabilityFilter],
      clear: () => setAvailabilityFilter("all"),
    },
  ].filter((chip): chip is { key: string; label: string; clear: () => void } => !!chip);

  // Position, price, club and status: behind "Filters" on every width.
  const panelFilters = (
    <>
      <label className="block">
        <span className="mb-1 block text-xs font-semibold text-slate-400">Position</span>
        <select
          aria-label="Position"
          value={positionFilter}
          onChange={(event) => setPositionFilter(event.target.value as PositionFilter)}
          className={`${control} w-full sm:w-auto`}
        >
          <option value="ALL">All positions</option>
          <option value="DEF">DEF</option>
          <option value="MID">MID</option>
          <option value="RUC">RUC</option>
          <option value="FWD">FWD</option>
        </select>
      </label>

      <div>
        <span className="mb-1 block text-xs font-semibold text-slate-400">Price</span>
        <PriceRangeControl value={priceRange} onChange={setPriceRange} bounds={PRICE_BOUNDS} className="sm:w-28" />
      </div>

      <label className="block">
        <span className="mb-1 block text-xs font-semibold text-slate-400">Club</span>
        <select
          aria-label="Club"
          value={clubFilter}
          onChange={(event) => setClubFilter(event.target.value)}
          className={`${control} w-full sm:w-auto`}
        >
          <option value="ALL">All clubs</option>
          {clubs.map((club) => (
            <option key={club} value={club}>
              {club}
            </option>
          ))}
        </select>
      </label>

      <div className="col-span-2 sm:col-span-1">
        <span className="mb-1 block text-xs font-semibold text-slate-400">
          Status for Round {CURRENT_COMPLETED_ROUND + 1}
        </span>
        <div
          role="group"
          aria-label={`Status for Round ${CURRENT_COMPLETED_ROUND + 1}`}
          className="inline-flex h-11 items-center rounded-lg border border-slate-700 p-0.5"
        >
          {(["all", "available", "selected"] as const).map((option) => {
            const disabled = option === "selected" && !selectionDataLoaded;
            return (
              <button
                key={option}
                type="button"
                aria-pressed={availabilityFilter === option}
                disabled={disabled}
                title={disabled ? "No team selections loaded yet" : undefined}
                onClick={() => setAvailabilityFilter(option)}
                className={`h-full rounded-md px-2.5 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-40 ${
                  availabilityFilter === option ? "bg-violet-500/25 text-violet-100" : "text-slate-300 hover:text-white"
                }`}
              >
                {AVAILABILITY_LABELS[option]}
              </button>
            );
          })}
        </div>
        {!selectionDataLoaded && <p className="mt-1 text-xs text-slate-400">No team selections loaded yet.</p>}
      </div>
    </>
  );

  // Rows without a projection in the list (placeholders, and players
  // Cash Cows doesn't project: the user's own, or search hits).
  const placeholderCount = counts.placeholders;
  const noProjectionCount = listFilter === "all" ? counts.hiddenShown : hiddenTotal(counts.noProjection);
  const hiddenCount = hiddenTotal(counts.hidden);
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

  const countLine = countLineText({ shown: filteredRows.length, total: counts.total, hiddenShown: counts.hiddenShown });
  // Phones: the same numbers, short enough to sit beside the scope buttons.
  const shortCountLine =
    filteredRows.length < counts.total
      ? `${filteredRows.length} of ${counts.total}`
      : counts.hiddenShown > 0
        ? `${filteredRows.length} (${counts.hiddenShown} hidden)`
        : `${filteredRows.length} ${filteredRows.length === 1 ? "player" : "players"}`;

  // What the count line's popover says: who isn't listed, and why.
  const countDetails =
    listFilter === "all" ? (
      <>
        {hiddenCount > 0 ? (
          <>
            <p className="font-semibold text-white">
              {counts.hiddenShown > 0
                ? `${plural(counts.hiddenShown, "hidden player matches", "hidden players match")} your search, listed at the end:`
                : `${plural(hiddenCount, "player is", "players are")} hidden:`}
            </p>
            <ul className="mt-1 list-disc space-y-0.5 pl-4">
              {hiddenGroupLines(counts.hidden).map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </>
        ) : (
          <p className="font-semibold text-white">No players are hidden.</p>
        )}
        <p className="mt-2">
          Cash Cows lists players once they&apos;ve played a game this season (before Round 1, everyone). Search by
          name to find a hidden player.
        </p>
      </>
    ) : (
      <>
        <p className="font-semibold text-white">Every one of your players is listed.</p>
        {placeholderCount + noProjectionCount > 0 ? (
          <ul className="mt-1 list-disc space-y-0.5 pl-4">
            {placeholderCount > 0 && <li>{plural(placeholderCount, "is a Rookie (TBC) placeholder", "are Rookie (TBC) placeholders")}, with no scores yet</li>}
            {hiddenGroupLines(counts.noProjection).map((line) => (
              <li key={line}>{line}, so no projection</li>
            ))}
          </ul>
        ) : (
          <p className="mt-1">All of them have a projection.</p>
        )}
      </>
    );

  return (
    <main className="min-h-screen bg-slate-950 text-white">
      <Header />
      <section className="mx-auto max-w-7xl px-4 pb-8 pt-3 sm:px-6 sm:pb-10 sm:pt-4">
        <PageHeader
          compact
          title="Cash Cows"
          description="Compare projected cash generation, breakevens and price rises across every AFL SuperCoach player."
        />

        <SamplePlayersLabel className="mb-2" />

        {/* Primary row: search, which players, Filters (position, price, club, status). */}
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <label className="relative min-w-40 flex-1 basis-40 sm:min-w-0 sm:max-w-64 sm:flex-none sm:basis-auto">
            <span className="sr-only">Search players</span>
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder="Search player..."
              className={`${control} w-full pl-9`}
            />
          </label>

          <button
            type="button"
            aria-expanded={filtersOpen}
            aria-controls="cash-cow-filters"
            onClick={() => setFiltersOpen((current) => !current)}
            className={`inline-flex h-11 items-center gap-1.5 rounded-lg border bg-slate-950 px-3 text-sm font-semibold text-white sm:order-last ${
              filtersOpen ? "border-violet-500" : "border-slate-700"
            }`}
          >
            <SlidersHorizontal aria-hidden="true" className="h-4 w-4" />
            Filters
            {panelFilterCount > 0 && (
              <span className="rounded-full bg-violet-500/25 px-1.5 text-xs text-violet-200">{panelFilterCount}</span>
            )}
          </button>

          <PlayerListFilterControl
            value={listFilter}
            onChange={setListFilter}
            myTeamCount={myTeamPlayers.length}
            watchlistCount={watchlist.count}
          />

          {/* The count line: "Showing N of M players" (short on phones), with
              who isn't listed, and why, in the popover. */}
          <span className="flex items-center gap-1">
            <p role="status" className="text-xs font-semibold text-slate-300">
              <span aria-hidden="true" className="sm:hidden">
                {shortCountLine}
              </span>
              <span data-testid="cash-cow-count" className="sr-only sm:not-sr-only">
                {countLine}
              </span>
            </p>
            <InfoPopover label="About who is listed" widthRem={18}>
              {countDetails}
            </InfoPopover>
          </span>

          {myTeamIds.size > 0 && (
            <span className="flex items-center gap-1.5 text-xs text-slate-400">
              <span aria-hidden="true" className="inline-block h-3.5 w-[3px] rounded-sm bg-brand-green" />
              Your players
            </span>
          )}

          <div
            id="cash-cow-filters"
            className={`${
              filtersOpen ? "grid sm:flex" : "hidden"
            } w-full grid-cols-2 gap-3 rounded-xl border border-slate-800 bg-slate-900 p-3 sm:order-last sm:flex-wrap sm:items-end`}
          >
            {panelFilters}
          </div>
        </div>

        {/* Secondary row: projection, sort, matchup adjustment, rounds shown. */}
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <label>
            <span className="sr-only">Projection</span>
            <select
              aria-label="Projection"
              value={projectionMode}
              onChange={(event) => setProjectionMode(parseProjectionMode(event.target.value))}
              className={control}
            >
              <option value="projected">Projected</option>
              <option value="season-average">Season Avg</option>
              <option value="three-round-average">3RA</option>
              <option value="five-round-average">5RA</option>
            </select>
          </label>

          <label>
            <span className="sr-only">Sort</span>
            <select
              aria-label="Sort"
              value={sortMode ?? "column"}
              onChange={(event) => {
                const mode = event.target.value as SortMode | "column";
                if (mode !== "column") setSort(SORT_MODES[mode]);
              }}
              className={control}
            >
              {(Object.keys(SORT_LABELS) as SortMode[]).map((mode) => (
                <option key={mode} value={mode}>
                  {SORT_LABELS[mode]}
                </option>
              ))}

              {/* Shown when a column header sort has no matching mode. */}
              {sortMode === null && (
                <option value="column" disabled>
                  {COLUMN_NAMES[sort.columnId] ?? "Column"}: {sort.direction === "asc" ? "Low to High" : "High to Low"}
                </option>
              )}
            </select>
          </label>

          <MatchupSwitch on={matchupOn} onChange={setMatchupOn} shortOnPhones />

          <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-400">
            Rounds
            <select
              aria-label="Rounds shown"
              value={roundsShown}
              onChange={(event) => setRoundsChoice(event.target.value as RoundsShown)}
              className={control}
            >
              {!smUp && <option value="none">Hidden</option>}
              <option value="3">Next 3</option>
              <option value="6">Next 6</option>
              <option value="all">All</option>
            </select>
          </label>

          <InfoPopover label="Price Rise Guide" widthRem={15}>
            <span className="block font-semibold">Price Rise Guide</span>
            <span className="mt-1 block">
              <span className="text-red-400">●</span> Loss
            </span>
            <span className="block">
              <span className="text-slate-300">●</span> $0–$9.9k
            </span>
            <span className="block">
              <span className="text-blue-400">●</span> $10k–$19.9k
            </span>
            <span className="block">
              <span className="text-amber-400">●</span> $20k–$29.9k
            </span>
            <span className="block">
              <span className="text-emerald-400">●</span> $30k+
            </span>
            <span className="mt-1 block">
              <span className="text-sky-300">●</span> Beside +1R/+3R/+5R: a bye in the window
            </span>
          </InfoPopover>
        </div>

        {/* Removable filter chips and the live tag, when there are any. */}
        {(chips.length > 0 || isLive) && (
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
            {chips.length > 0 && (
              <ul aria-label="Active filters" className="flex flex-wrap items-center gap-1.5">
                {chips.map((chip) => (
                  <li key={chip.key}>
                    <button
                      type="button"
                      onClick={chip.clear}
                      aria-label={`Remove filter: ${chip.label}`}
                      className="inline-flex min-h-7 items-center gap-1 rounded-full border border-violet-500/50 bg-violet-500/10 pl-2.5 pr-1.5 font-semibold text-violet-100 hover:border-violet-400"
                    >
                      {chip.label}
                      <X aria-hidden="true" className="h-3.5 w-3.5" />
                    </button>
                  </li>
                ))}
                <li>
                  <button
                    type="button"
                    onClick={clearFilters}
                    className="min-h-7 rounded-md px-1.5 font-semibold text-slate-300 underline-offset-2 hover:text-white hover:underline"
                  >
                    Clear all
                  </button>
                </li>
              </ul>
            )}

            {isLive && <LiveIndicator />}
          </div>
        )}

        <DataTable
          className="mt-2"
          caption="Cash cows: projected price rises by player"
          rows={visibleRows}
          columns={columns}
          rowKey={(row) => row.player.id}
          sort={sort}
          onSortChange={setSort}
          manualSorting
          singleLineHeaders
          highlightRow={(row) => myTeamIds.has(row.player.id)}
          onNearEnd={loadMoreRows}
          empty={
            listFilter === "watchlist" && watchlist.count === 0 ? (
              <EmptyWatchlistMessage />
            ) : allRows.length === 0 && listFilter === "all" ? (
              // Nothing to list at all: not a filter problem.
              <div role="status" className="max-w-xl">
                <p className="font-semibold text-white">{SEASON_YEAR} players aren&apos;t loaded yet.</p>
                <p className="mt-1 text-sm text-slate-400">There&apos;s no one to project. Check back soon.</p>
              </div>
            ) : (
              <div role="status" className="flex max-w-xl flex-col items-start gap-3">
                <p className="font-semibold text-white">No players match these filters.</p>

                <p className="text-sm text-slate-400">
                  Players who haven&apos;t played this season aren&apos;t listed unless you search for them by name.
                </p>

                <button
                  type="button"
                  onClick={resetFilters}
                  className="rounded-lg border border-violet-500/40 bg-violet-500/10 px-3 py-2 text-xs font-semibold text-violet-300 transition hover:bg-violet-500/20"
                >
                  Clear filters
                </button>
              </div>
            )
          }
          footer={
            filteredRows.length > 0 ? (
              <div className="flex flex-col items-center gap-1.5">
                {placeholderCount + noProjectionCount > 0 && (
                  <p data-testid="unprojected-note">
                    {placeholderCount > 0 &&
                      `${plural(placeholderCount, "Rookie (TBC) placeholder has", "Rookie (TBC) placeholders have")} no scores, so no projection. `}
                    {noProjectionCount > 0 &&
                      `${plural(noProjectionCount, "player hasn't", "players haven't")} played this season, so no projection.`}
                  </p>
                )}
                <p>
                  {visibleRows.length} of {filteredRows.length} rows loaded
                </p>
                <AvailabilitySampleNotice />
                {visibleRows.length < filteredRows.length && (
                  <button
                    type="button"
                    onClick={loadMoreRows}
                    className="min-h-9 rounded-lg border border-slate-700 px-3 font-semibold text-slate-200 hover:border-slate-500 hover:text-white"
                  >
                    Show more
                  </button>
                )}
              </div>
            ) : null
          }
        />
      </section>
    </main>
  );
}
