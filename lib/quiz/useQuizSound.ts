"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { playDrumRoll, type Playback } from "./revealSound";

/** Whether the reveal's sound is on (off by default). */
export const SOUND_KEY = "footynomics.quiz-sound.v1";

function readSetting(): boolean {
  try {
    return window.localStorage.getItem(SOUND_KEY) === "on";
  } catch {
    return false;
  }
}

function saveSetting(on: boolean) {
  try {
    window.localStorage.setItem(SOUND_KEY, on ? "on" : "off");
  } catch {
    // Private mode or storage full: the setting just isn't remembered.
  }
}

type AudioContextClass = typeof AudioContext;

function audioContextClass(): AudioContextClass | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { AudioContext?: AudioContextClass; webkitAudioContext?: AudioContextClass };
  return w.AudioContext ?? w.webkitAudioContext ?? null;
}

/**
 * The reveal's sound toggle. The AudioContext is only created inside a tap
 * (`toggle`, or `unlock` from the quiz's Start button), never on load, so
 * nothing plays before a gesture.
 */
export function useQuizSound() {
  const [enabled, setEnabled] = useState(false);
  const ctxRef = useRef<AudioContext | null>(null);
  const playbackRef = useRef<Playback | null>(null);

  // The saved setting, after hydration (the server renders "off").
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reading localStorage once after mount
    setEnabled(readSetting());
  }, []);

  /** Creates or resumes the context. Call only from a tap. */
  const unlock = useCallback(() => {
    const Ctx = audioContextClass();
    if (!Ctx) return;
    try {
      ctxRef.current ??= new Ctx();
      if (ctxRef.current.state === "suspended") void ctxRef.current.resume();
    } catch {
      ctxRef.current = null;
    }
  }, []);

  const toggle = useCallback(() => {
    const next = !enabled;
    setEnabled(next);
    saveSetting(next);
    if (next) unlock();
    else playbackRef.current?.stop();
  }, [enabled, unlock]);

  const stop = useCallback(() => {
    playbackRef.current?.stop();
    playbackRef.current = null;
  }, []);

  /** Plays the roll and closing hit, if the sound is on and a tap has unlocked it. */
  const play = useCallback(
    (rollSeconds: number) => {
      stop();
      const ctx = ctxRef.current;
      if (!enabled || !ctx) return;
      try {
        playbackRef.current = playDrumRoll(ctx, rollSeconds);
      } catch {
        playbackRef.current = null;
      }
    },
    [enabled, stop],
  );

  useEffect(() => stop, [stop]);

  return { enabled, toggle, unlock, play, stop };
}
