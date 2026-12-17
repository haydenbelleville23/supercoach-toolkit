"use client";

import { useCallback, useSyncExternalStore } from "react";

import { SEASON_YEAR } from "@/lib/season/seasonYear";

import { LAST_SEASON_SWITCH_AVAILABLE } from "./current";

/** Per season, like My Team and the watchlist: a new season starts on again. */
export function includeLastSeasonKey(season: number): string {
  return `footynomics.include-last-season.${season}`;
}

const STORAGE_KEY = includeLastSeasonKey(SEASON_YEAR);
const EVENT = "footynomics:include-last-season";

function read(): boolean {
  try {
    return window.localStorage.getItem(STORAGE_KEY) !== "off";
  } catch {
    return true;
  }
}

function subscribe(onChange: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.key === STORAGE_KEY) onChange();
  };
  window.addEventListener("storage", onStorage);
  window.addEventListener(EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(EVENT, onChange);
  };
}

/**
 * Fixture Difficulty's "Include last season" switch: on by default,
 * remembered per season in this browser. The page shows it; the
 * Projector, Cash Cows, the Trade Planner and the Watchlist read it so
 * their matchup adjustment uses the same cells as the page. Always true
 * when the switch isn't offered (it changes nothing then).
 */
export function useIncludeLastSeason(): [boolean, (on: boolean) => void] {
  const stored = useSyncExternalStore(subscribe, read, () => true);

  const set = useCallback((next: boolean) => {
    try {
      window.localStorage.setItem(STORAGE_KEY, next ? "on" : "off");
    } catch {
      // Storage blocked: the switch still works for this page view.
    }
    window.dispatchEvent(new Event(EVENT));
  }, []);

  return [LAST_SEASON_SWITCH_AVAILABLE ? stored : true, set];
}
