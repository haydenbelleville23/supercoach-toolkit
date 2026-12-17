"use client";

import Image from "next/image";
import {
  Search,
} from "lucide-react";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { getTeamLogo } from "@/lib/teams";
import type { Player } from "@/types/player";

type PlayerSelectorProps = {
  players: Player[];
  selectedPlayerId: number;
  onChange: (playerId: number) => void;
};

export default function PlayerSelector({
  players,
  selectedPlayerId,
  onChange,
}: PlayerSelectorProps) {
  const selectedPlayer =
    players.find(
      (player) =>
        player.id === selectedPlayerId,
    ) ?? players[0];

  const [query, setQuery] = useState(
    selectedPlayer?.name ?? "",
  );

  const [isOpen, setIsOpen] =
    useState(false);

  // When the list closes or the selected player changes, show the selected
  // player's name again (adjusted during render rather than in an effect).
  const syncKey = `${selectedPlayer?.id}|${isOpen}`;
  const [lastSyncKey, setLastSyncKey] = useState(syncKey);

  if (syncKey !== lastSyncKey) {
    setLastSyncKey(syncKey);

    if (!isOpen) {
      setQuery(selectedPlayer?.name ?? "");
    }
  }

  const filteredPlayers = useMemo(() => {
  const cleanedQuery = query.trim().toLowerCase();

  if (!cleanedQuery) {
    return players;
  }

  return players.filter((player) => {
    const searchableText = [
      player.name,
      player.team,
      player.teamName,
      ...player.positions,
    ]
      .join(" ")
      .toLowerCase();

    return searchableText.includes(cleanedQuery);
  });
  }, [players, query]);

  // After a pick: close, then blur once React has applied it (a timer),
  // so a phone's keyboard goes away even if the pick re-renders the box.
  function selectPlayer(player: Player) {
    onChange(player.id);
    setQuery(player.name);
    setIsOpen(false);
    window.setTimeout(() => {
      const focused = document.activeElement;
      if (focused instanceof HTMLElement && focused.id === "player-search") focused.blur();
    }, 0);
  }

  function closeSelector() {
    setIsOpen(false);
    setQuery(selectedPlayer?.name ?? "");
  }

  const containerRef = useRef<HTMLDivElement>(null);

  // A tap outside closes and blurs (iOS keeps focus on a tap that lands
  // on something that can't take focus).
  useEffect(() => {
    if (!isOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (containerRef.current?.contains(event.target as Node)) return;
      setIsOpen(false);
      const focused = document.activeElement;
      if (focused instanceof HTMLElement && focused.id === "player-search") focused.blur();
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [isOpen]);

  return (
    <div ref={containerRef} className="relative">
      <label
        htmlFor="player-search"
        className="block text-sm font-semibold text-slate-300"
      >
        Search player
      </label>

      <div className="relative mt-2">
      <Search
        className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400"
      />
      <input
        id="player-search"
        type="text"
        value={query}
        placeholder="Search player..."
        autoComplete="off"
        onFocus={(event) => {
          setIsOpen(true);
          setQuery("");
          event.currentTarget.select();
        }}
        onChange={(event) => {
          setQuery(event.target.value);
          setIsOpen(true);
        }}
        onBlur={() => {
          window.setTimeout(
            closeSelector,
            150,
          );
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            closeSelector();
            event.currentTarget.blur();
          }

          if (
            event.key === "Enter" &&
            filteredPlayers.length > 0
          ) {
            event.preventDefault();
            selectPlayer(
              filteredPlayers[0],
            );
          }
        }}
        className="mt-2 w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-3 pl-11 text-white outline-none transition focus:border-violet-500 focus:ring-2 focus:ring-violet-500/20"
      />
      </div>

      {isOpen && (
        <div className="absolute z-30 mt-2 max-h-72 w-full overflow-y-auto rounded-lg border border-slate-700 bg-slate-950 shadow-xl">
          {filteredPlayers.length === 0 ? (
            <p className="px-4 py-3 text-sm text-slate-400">
              No players found.
            </p>
          ) : (
            filteredPlayers.map((player) => (
              <button
                key={player.id}
                type="button"
                onMouseDown={(event) => {
                  event.preventDefault();
                }}
                onClick={() =>
                  selectPlayer(player)
                }
                className={`flex w-full items-center gap-3 border-b border-slate-800 px-4 py-3 text-left transition last:border-b-0 ${
                  player.id === selectedPlayerId
                    ? "bg-violet-500/10"
                    : "hover:bg-slate-900"
                }`}
              >
                <Image
                  src={getTeamLogo(
                    player.team,
                  )}
                  alt=""
                  width={28}
                  height={28}
                  className="h-7 w-7 shrink-0 object-contain"
                />

                <span className="min-w-0">
                  <span className="block truncate font-medium">
                    {player.name}
                  </span>

                  <span className="block text-xs text-slate-400">
                    {player.teamName}
                    {" • "}
                    {player.positions.join(" / ")}
                  </span>
                </span>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}