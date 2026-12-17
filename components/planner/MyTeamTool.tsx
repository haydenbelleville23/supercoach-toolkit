"use client";

import Link from "next/link";
import { lazy, Suspense, useMemo, useState } from "react";

import AvailabilityBadge from "@/components/ui/AvailabilityBadge";
import AvailabilitySampleNotice from "@/components/ui/AvailabilitySampleNotice";
import PlayerSelect from "@/components/ui/PlayerSelect";
import { PAGE_NAME_VARIANT } from "@/lib/players/shortName";
import { availabilityFor } from "@/lib/availability";
import TeamChip from "@/components/ui/TeamChip";
import { formatMoney } from "@/lib/format";
import { createAddPlayerReason } from "@/lib/planner/addPlayerReason";
import { toMatchPlayer } from "@/lib/planner/evaluatePlan";
import {
  checkSquadPositions,
  type Slot,
  type SlotArea,
  type SlotPosition,
} from "@/lib/planner/positionMatching";
import { addPlaceholder, isPlaceholderId } from "@/lib/planner/placeholders";
import { sortSquadPlayers } from "@/lib/planner/squadOrder";
import {
  missingStartingValues,
  parseBoosts,
  parseCash,
  parseWhole,
  STARTING_VALUES_REASON,
} from "@/lib/planner/startingValues";
import { nextPendingRound } from "@/lib/planner/rollForward";
import { createEmptyTeam } from "@/lib/planner/teamFile";
import type { MyTeam, SquadEntry } from "@/lib/planner/types";
import { saveMyTeam, useMyTeam } from "@/lib/planner/useMyTeam";
import {
  getEligiblePositions,
  POSITIONS,
  ROOKIE_PLACEHOLDER,
  SQUAD_RULES,
  TRADE_RULES,
  type Position,
} from "@/lib/rules/squadRules";

import type { Player } from "@/types/player";

import RollForwardBanner from "./RollForwardBanner";
import StartingValueField from "./StartingValueField";
import TeamFileControls from "./TeamFileControls";
import type { ImportTab } from "./teamImport/ImportTeamDialog";
import {
  PLANNER_COMPLETED_ROUND,
  PLANNER_SEASON,
  plannerPlayers,
  plannerTeams,
  teamPlayersById,
} from "./plannerData";

// Import from screenshot or text: its code (and the OCR reader it loads
// later) is fetched only when the dialog is opened. React's lazy, not
// next/dynamic, so no loader is added to the chunks every page shares.
const ImportTeamDialog = lazy(() => import("./teamImport/ImportTeamDialog"));

const SLOT_ORDER: SlotPosition[] = ["DEF", "MID", "RUC", "FWD", "FLEX"];

function pinValue(pin: SquadEntry["pin"]): string {
  return pin ? `${pin.area}:${pin.position}` : "auto";
}

function parsePin(value: string): SquadEntry["pin"] {
  if (value === "auto") {
    return null;
  }

  const [area, position] = value.split(":");
  return { area: area as SlotArea, position: position as SlotPosition };
}

export default function MyTeamTool() {
  const team = useMyTeam();
  const [rookiePosition, setRookiePosition] = useState<Position>("MID");
  const [rookieTeam, setRookieTeam] = useState("");
  // Which tab Import team opens on; null while closed.
  const [importing, setImporting] = useState<ImportTab | null>(null);

  // First on the page: import is the obvious first step. Once a full
  // squad is saved it shrinks to a slim row.
  const importCard = (
    <>
      <ImportCard fullSquad={(team?.players.length ?? 0) >= SQUAD_RULES.squadSize} onOpen={setImporting} />
      {importing && (
        <Suspense fallback={null}>
          <ImportTeamDialog team={team} initialTab={importing} onClose={() => setImporting(null)} />
        </Suspense>
      )}
    </>
  );

  // Real players plus this team's "Rookie (TBC)" placeholders.
  const playersById = useMemo(() => teamPlayersById(team), [team]);

  const update = (changes: Partial<MyTeam>) => {
    if (team) {
      saveMyTeam({ ...team, ...changes });
    }
  };

  const squadPlayers = useMemo(
    () =>
      (team?.players ?? [])
        .map((entry) => ({ entry, player: playersById.get(entry.id) }))
        .filter((row): row is { entry: SquadEntry; player: Player } => !!row.player),
    [team, playersById],
  );

  // Each group lists its players by current price, highest first (ties by
  // name): a display order, so it follows price changes without saving.
  const displayOrder = useMemo(
    () => new Map(sortSquadPlayers(squadPlayers.map((row) => row.player)).map((p, index) => [p.id, index])),
    [squadPlayers],
  );

  const missing = (team?.players ?? []).filter((e) => !playersById.has(e.id));

  const match = useMemo(
    () =>
      checkSquadPositions(
        squadPlayers.map(({ entry, player }) => toMatchPlayer(player, entry.pin)),
      ),
    [squadPlayers],
  );

  // Why a search row can't be added ("In squad", "Squad full", "No DEF slot").
  const addReason = useMemo(() => {
    const reason = createAddPlayerReason(
      squadPlayers.map(({ entry, player }) => toMatchPlayer(player, entry.pin)),
    );
    return (player: Player) => reason(toMatchPlayer(player));
  }, [squadPlayers]);

  if (!team) {
    return (
      <div className="mt-8 space-y-6">
      {importCard}
      <section className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900 p-6">
        <p className="text-slate-300">
          No team saved in this browser yet. Start one, or import a team file.
        </p>

        <button
          type="button"
          onClick={() => saveMyTeam(createEmptyTeam(PLANNER_SEASON, PLANNER_COMPLETED_ROUND))}
          className="rounded-lg bg-violet-500 px-4 py-2.5 text-sm font-semibold text-white hover:bg-violet-400"
        >
          Start a new team
        </button>

        <TeamFileControls team={null} />
      </section>
      </div>
    );
  }

  const squadValue = squadPlayers.reduce((t, r) => t + r.player.price, 0);
  // Cash, trades and boosts not yet set (or not valid): planning waits.
  const startingMissing = missingStartingValues(team).length > 0;
  const full = team.players.length >= SQUAD_RULES.squadSize;

  const grouped = new Map<string, { player: Player; entry: SquadEntry; slot: Slot | undefined }[]>();

  const ordered = [...squadPlayers].sort(
    (a, b) => displayOrder.get(a.player.id)! - displayOrder.get(b.player.id)!,
  );

  for (const row of ordered) {
    const slot = match.assignment.get(row.player.id);
    const key = slot ? `${slot.area}:${slot.position}` : "unplaced";
    grouped.set(key, [...(grouped.get(key) ?? []), { ...row, slot }]);
  }


  return (
    <div className="mt-8 space-y-6">
      {importCard}

      <RollForwardBanner team={team} page="my-team" />

      {/* While a planned round waits (banner above), its own steps move the team on. */}
      {team.asOfRound !== PLANNER_COMPLETED_ROUND && nextPendingRound(team, PLANNER_COMPLETED_ROUND) === null && (
        <section role="status" className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 text-sm text-amber-100">
          This team was saved as of Round {team.asOfRound}; the site is now at Round{" "}
          {PLANNER_COMPLETED_ROUND}. Prices use Round {PLANNER_COMPLETED_ROUND}. Update the
          cash, trades and boosts below, then{" "}
          <button
            type="button"
            className="font-semibold underline"
            onClick={() => update({ asOfRound: PLANNER_COMPLETED_ROUND })}
          >
            mark it as Round {PLANNER_COMPLETED_ROUND}
          </button>
          .
        </section>
      )}

      {missing.length > 0 && (
        <section role="status" className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 text-sm text-amber-100">
          {missing.length} saved player{missing.length === 1 ? "" : "s"} can&apos;t be found in the
          current data (for example, added after Round {PLANNER_COMPLETED_ROUND}).{" "}
          <button
            type="button"
            className="font-semibold underline"
            onClick={() =>
              update({ players: team.players.filter((e) => playersById.has(e.id)) })
            }
          >
            Remove them
          </button>
        </section>
      )}

      <section
        aria-label="Cash, trades and boosts"
        className="grid gap-4 rounded-2xl border border-slate-800 bg-slate-900 p-5 sm:grid-cols-3"
      >
        <StartingValueField
          label="Cash in bank ($)"
          money
          placeholder="e.g. 450,000"
          parse={parseCash}
          value={team.cashInBank}
          onChange={(cashInBank) => update({ cashInBank })}
        />

        <StartingValueField
          label="Trades remaining (season)"
          placeholder="e.g. 30"
          parse={(text) => parseWhole(text)}
          value={team.tradesRemaining}
          onChange={(tradesRemaining) => update({ tradesRemaining })}
        />

        <StartingValueField
          label="Boosts remaining"
          placeholder={`0 to ${TRADE_RULES.boostsPerSeason}`}
          parse={parseBoosts}
          value={team.boostsRemaining}
          onChange={(boostsRemaining) => update({ boostsRemaining })}
        />
      </section>

      <section
        role="status"
        className={`rounded-2xl border p-4 text-sm ${
          match.valid
            ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-100"
            : "border-amber-500/40 bg-amber-500/10 text-amber-100"
        }`}
      >
        <p className="font-semibold">
          {team.players.length}/{SQUAD_RULES.squadSize} players ·{" "}
          {match.valid ? "Valid squad" : "Not a valid squad yet"}
        </p>

        {match.problems.length > 0 && (
          <ul className="mt-2 list-disc space-y-1 pl-5">
            {match.problems.map((problem) => (
              <li key={problem}>{problem}</li>
            ))}
          </ul>
        )}

        <p className="mt-2 text-xs opacity-80">
          Squad value {formatMoney(squadValue)} ·{" "}
          {team.cashInBank === null ? (
            "Cash not set"
          ) : (
            <>
              Cash {formatMoney(team.cashInBank)} · Total {formatMoney(squadValue + team.cashInBank)}
            </>
          )}{" "}
          (Round {PLANNER_COMPLETED_ROUND} prices)
        </p>
      </section>

      <section className="rounded-2xl border border-slate-800 bg-slate-900 p-5">
        <h2
          id="add-players-label"
          className="text-xs font-semibold uppercase tracking-wide text-slate-400"
        >
          Add players
        </h2>

        <div className="mt-1 flex">
          <PlayerSelect
            idPrefix="add-player"
            label="Add players"
            placeholder="Search by name or team (e.g. COL)"
            players={plannerPlayers}
            value={null}
            disabledReasons={addReason}
            priceFor={(player) => player.price}
            keepOpenAfterSelect
            nameVariant={PAGE_NAME_VARIANT.myTeam}
            onSelect={(player) =>
              update({ players: [...team.players, { id: player.id, pin: null }] })
            }
          />
        </div>

        <div className="mt-4 flex flex-wrap items-end gap-2 border-t border-slate-800 pt-4">
          <p className="w-full text-xs text-slate-400">
            Don&apos;t know the player yet? Add a{" "}
            <strong className="text-violet-200">Rookie (TBC)</strong> placeholder at{" "}
            {formatMoney(ROOKIE_PLACEHOLDER.price)}. With no team it plays every round.
          </p>

          <label className="text-xs text-slate-400">
            Position
            <select
              value={rookiePosition}
              onChange={(e) => setRookiePosition(e.target.value as Position)}
              className="mt-1 block rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-sm text-white"
            >
              {POSITIONS.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </label>

          <label className="text-xs text-slate-400">
            Team (optional)
            <select
              value={rookieTeam}
              onChange={(e) => setRookieTeam(e.target.value)}
              className="mt-1 block rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-sm text-white"
            >
              <option value="">None (no bye)</option>
              {plannerTeams.map((code) => (
                <option key={code} value={code}>
                  {code}
                </option>
              ))}
            </select>
          </label>

          <button
            type="button"
            disabled={full}
            onClick={() => {
              const created = addPlaceholder(team, rookiePosition, rookieTeam || null);
              saveMyTeam({
                ...created.team,
                players: [...team.players, { id: created.id, pin: null }],
              });
            }}
            className="rounded-lg border border-violet-500/50 px-3 py-2 text-xs font-semibold text-violet-200 disabled:opacity-40"
          >
            {full ? "Squad full" : "Add rookie (TBC)"}
          </button>
        </div>
      </section>

      <section className="space-y-4">
        {(["field", "bench"] as const).map((area) => (
          <div key={area} className="rounded-2xl border border-slate-800 bg-slate-900 p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-semibold">
                {area === "field" ? "On field (23)" : "Bench (8)"}
              </h2>
              {area === "field" && <AvailabilitySampleNotice />}
            </div>

            {SLOT_ORDER.filter((pos) => !(area === "bench" && pos === "FLEX")).map((position) => {
              const rows = grouped.get(`${area}:${position}`) ?? [];
              const capacity =
                position === "FLEX"
                  ? SQUAD_RULES.onFieldFlex
                  : area === "field"
                    ? SQUAD_RULES.onField[position]
                    : SQUAD_RULES.bench[position];

              return (
                <div key={position} className="mt-4">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-400">
                    {position} {rows.length}/{capacity}
                  </h3>

                  <ul className="mt-1 divide-y divide-slate-800">
                    {rows.map(({ player, entry }) => (
                      <SquadRow
                        key={player.id}
                        player={player}
                        entry={entry}
                        onPin={(pin) =>
                          update({
                            players: team.players.map((e) => (e.id === player.id ? { ...e, pin } : e)),
                          })
                        }
                        onRemove={() =>
                          update({ players: team.players.filter((e) => e.id !== player.id) })
                        }
                      />
                    ))}
                  </ul>
                </div>
              );
            })}
          </div>
        ))}

        {(grouped.get("unplaced") ?? []).length > 0 && (
          <div className="rounded-2xl border border-amber-500/40 bg-slate-900 p-5">
            <h2 className="text-lg font-semibold text-amber-200">Can&apos;t be placed</h2>
            <ul className="mt-1 divide-y divide-slate-800">
              {(grouped.get("unplaced") ?? []).map(({ player, entry }) => (
                <SquadRow
                  key={player.id}
                  player={player}
                  entry={entry}
                  onPin={(pin) =>
                    update({
                      players: team.players.map((e) => (e.id === player.id ? { ...e, pin } : e)),
                    })
                  }
                  onRemove={() =>
                    update({ players: team.players.filter((e) => e.id !== player.id) })
                  }
                />
              ))}
            </ul>
          </div>
        )}
      </section>

      <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-900 p-5">
        <TeamFileControls team={team} />

        {startingMissing ? (
          // Blocked until cash, trades and boosts are set: no link, and the reason beside it.
          <span className="flex flex-wrap items-center gap-2">
            <span id="plan-trades-reason" className="text-sm font-semibold text-red-300">
              {STARTING_VALUES_REASON}
            </span>
            <button
              type="button"
              disabled
              aria-describedby="plan-trades-reason"
              className="cursor-not-allowed rounded-lg bg-violet-500 px-4 py-2 text-sm font-semibold text-white opacity-40"
            >
              Plan trades →
            </button>
          </span>
        ) : (
          <Link
            href="/trade-planner"
            className="rounded-lg bg-violet-500 px-4 py-2 text-sm font-semibold text-white hover:bg-violet-400"
          >
            Plan trades →
          </Link>
        )}
      </section>
    </div>
  );
}

function SquadRow({
  player,
  entry,
  onPin,
  onRemove,
}: {
  player: Player;
  entry: SquadEntry;
  onPin: (pin: SquadEntry["pin"]) => void;
  onRemove: () => void;
}) {
  const eligible = getEligiblePositions(player.positions);

  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
      {/* The name keeps at least 12rem; the controls wrap below it on phones. */}
      <div className="flex min-w-[12rem] flex-1 items-center gap-2.5">
        <TeamChip team={player.team} />

        <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-center gap-1.5">
          <p className="truncate font-semibold">{player.name}</p>
          {isPlaceholderId(player.id) && (
            <span className="shrink-0 rounded bg-violet-500/30 px-1 text-xs font-bold text-violet-100">
              TBC
            </span>
          )}
          <AvailabilityBadge info={availabilityFor(player, PLANNER_COMPLETED_ROUND + 1)} />
        </div>
        <p className="text-xs text-slate-400">
          {player.team || "No team"} · {player.positions.join("/")} · {formatMoney(player.price)}
        </p>
        </div>
      </div>

      <select
        aria-label={`Placement for ${player.name}`}
        value={pinValue(entry.pin)}
        onChange={(e) => onPin(parsePin(e.target.value))}
        className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs"
      >
        <option value="auto">Auto</option>
        {POSITIONS.filter((p) => eligible.includes(p)).map((p) => (
          <option key={`field-${p}`} value={`field:${p}`}>
            Field {p}
          </option>
        ))}
        <option value="field:FLEX">Field FLEX</option>
        {POSITIONS.filter((p) => eligible.includes(p)).map((p) => (
          <option key={`bench-${p}`} value={`bench:${p}`}>
            Bench {p}
          </option>
        ))}
      </select>

      <button
        type="button"
        onClick={onRemove}
        aria-label={`Remove ${player.name}`}
        className="rounded-lg border border-slate-700 px-2.5 py-1.5 text-xs text-slate-300 hover:text-white"
      >
        Remove
      </button>
    </li>
  );
}

/**
 * "Start here: import your team" at the top of My Team; a slim
 * "Re-import your team" row once a full squad is saved. Both open the
 * same dialog.
 */
function ImportCard({ fullSquad, onOpen }: { fullSquad: boolean; onOpen: (tab: ImportTab) => void }) {
  const privacy = <p className="text-xs text-slate-400">Read on your device. Nothing is uploaded.</p>;
  if (fullSquad) {
    return (
      <section aria-label="Re-import your team" className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-slate-800 bg-slate-900 px-4 py-2.5">
        <button type="button" onClick={() => onOpen("screenshots")} className="text-sm font-semibold text-violet-200 hover:text-white">
          Re-import your team
        </button>
        {privacy}
      </section>
    );
  }
  const button = "rounded-lg px-4 py-2.5 text-sm font-semibold";
  return (
    <section aria-labelledby="import-card-title" className="space-y-3 rounded-2xl border border-violet-500/40 bg-slate-900 p-5">
      <h2 id="import-card-title" className="text-lg font-semibold">
        Start here: import your team
      </h2>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => onOpen("screenshots")} className={`${button} bg-violet-500 text-white hover:bg-violet-400`}>
          From screenshots
        </button>
        <button type="button" onClick={() => onOpen("text")} className={`${button} border border-violet-500/50 text-violet-200 hover:text-white`}>
          Paste text
        </button>
      </div>
      {privacy}
    </section>
  );
}
