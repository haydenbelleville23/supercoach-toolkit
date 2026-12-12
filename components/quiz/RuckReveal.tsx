"use client";

import Image from "next/image";
import { useEffect, useRef, useState, type Ref } from "react";

import RuckCard from "@/components/quiz/RuckCard";
import { RUCK_COLOURS } from "@/lib/quiz/ruckColours";
import { ruckCardSrc } from "@/lib/quiz/ruckQuiz";
import { MAX_MS, phaseAt, READING_MS, reelIndexAt, revealDuration } from "@/lib/quiz/revealTiming";
import type { QuizOutcome } from "@/lib/quiz/types";

/** How often the reveal's clock ticks. */
const TICK_MS = 40;

type RuckRevealProps = {
  outcomes: readonly QuizOutcome[];
  winner: QuizOutcome;
  reducedMotion: boolean;
  headingRef?: Ref<HTMLHeadingElement>;
  /** The reel starts (start the drum roll). */
  onReelStart?: () => void;
  /** The reel lands on the winner (start the confetti). */
  onLand?: () => void;
  /** The reveal is over: `skipped` when the user skipped it. */
  onDone: (skipped: boolean) => void;
};

/**
 * The suspense between the last answer and the result: "Reading your
 * answers…", then a reel of ruck silhouettes that slows down and lands on
 * the result, which flips over (lib/quiz/revealTiming.ts). Reduced
 * motion: the reading line, then the result after 300 ms.
 *
 * The clock only runs while the page is visible, and stops at MAX_MS of
 * visible time whatever happens. A tap or click anywhere, Escape, or the
 * Skip button ends it at once.
 */
export default function RuckReveal({
  outcomes,
  winner,
  reducedMotion,
  headingRef,
  onReelStart,
  onLand,
  onDone,
}: RuckRevealProps) {
  const [elapsed, setElapsed] = useState(0);
  const finished = useRef(false);
  const callbacks = useRef({ onReelStart, onLand, onDone });

  useEffect(() => {
    callbacks.current = { onReelStart, onLand, onDone };
  });

  const finish = (skipped: boolean) => {
    if (finished.current) return;
    finished.current = true;
    callbacks.current.onDone(skipped);
  };
  const finishRef = useRef(finish);
  useEffect(() => {
    finishRef.current = finish;
  });

  // The clock: visible time only, each tick capped, and a hard stop.
  useEffect(() => {
    const total = revealDuration(reducedMotion);
    let shown = 0;
    let wall = 0;
    let last = performance.now();

    const tick = () => {
      const now = performance.now();
      const dt = now - last;
      last = now;
      if (document.visibilityState === "hidden") return;
      wall += dt;
      shown = Math.min(total, shown + dt);
      setElapsed(shown);
      if (shown >= total || wall >= MAX_MS) finishRef.current(false);
    };
    const onVisibility = () => {
      // Time spent hidden doesn't count.
      last = performance.now();
    };

    const timer = window.setInterval(tick, TICK_MS);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [reducedMotion]);

  // Skip: a tap or click anywhere (except the sound toggle), or Escape.
  useEffect(() => {
    const onPointer = (event: PointerEvent) => {
      if ((event.target as Element | null)?.closest?.("[data-reveal-keep]")) return;
      finishRef.current(true);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") finishRef.current(true);
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, []);

  const phase = phaseAt(elapsed, reducedMotion);

  // Tell the parent when the reel starts and when it lands (once each).
  const announced = useRef<{ reel: boolean; land: boolean }>({ reel: false, land: false });
  useEffect(() => {
    if (reducedMotion) return;
    if ((phase === "reel" || phase === "flip") && !announced.current.reel) {
      announced.current.reel = true;
      callbacks.current.onReelStart?.();
    }
    if (phase === "flip" && !announced.current.land) {
      announced.current.land = true;
      callbacks.current.onLand?.();
    }
  }, [phase, reducedMotion]);

  const winnerIndex = Math.max(
    0,
    outcomes.findIndex((o) => o.id === winner.id),
  );
  const shownIndex = phase === "reel" ? reelIndexAt(elapsed - READING_MS, winnerIndex, outcomes.length) : winnerIndex;
  const shown = outcomes[shownIndex];
  const glow = RUCK_COLOURS[shown.id]?.[0] ?? "#a78bfa";

  return (
    <div className="text-center">
      <div role="status" aria-live="polite">
        <h1
          ref={headingRef}
          tabIndex={-1}
          className="text-2xl font-bold tracking-tight focus:outline-none sm:text-3xl"
        >
          Reading your answers…
        </h1>
      </div>

      {!reducedMotion && (
        <div className="mx-auto mt-6 w-full max-w-[16rem]" aria-hidden="true">
          <div className="relative aspect-[896/1200]">
            {phase === "reading" && (
              <div className="absolute inset-0 flex items-center justify-center rounded-2xl border border-violet-500/40 bg-gradient-to-b from-violet-500/25 via-slate-900 to-slate-950 motion-safe:animate-pulse">
                <span className="text-6xl font-extrabold text-violet-300">?</span>
              </div>
            )}

            {/* Every ruck's card, loaded up front so the reel never waits for one. */}
            <div className="invisible absolute inset-0">
              {outcomes.map((outcome) => (
                <Image
                  key={outcome.id}
                  src={ruckCardSrc(outcome.id)}
                  alt=""
                  width={896}
                  height={1200}
                  sizes="16rem"
                  loading="eager"
                  className="absolute inset-0 h-full w-full"
                />
              ))}
            </div>

            {/* The reel: one silhouette at a time, each sliding in. */}
            {phase === "reel" && (
              <div
                key={shownIndex}
                data-reel-current={shown.id}
                className="absolute inset-0 animate-[quiz-reel-tick_120ms_ease-out] rounded-2xl"
                style={{ boxShadow: `0 0 28px 2px ${glow}` }}
              >
                <Image
                  src={ruckCardSrc(shown.id)}
                  alt=""
                  width={896}
                  height={1200}
                  sizes="16rem"
                  loading="eager"
                  className="h-full w-full rounded-2xl object-cover"
                  // A shadowy hint of the card: the art is opaque, so a pure
                  // black silhouette would be a black rectangle.
                  style={{ filter: "grayscale(1) brightness(0.3) contrast(1.6) blur(1.5px)" }}
                />
              </div>
            )}

            {phase === "flip" && (
              <div className="absolute inset-0 animate-[quiz-flip_400ms_ease-out]" data-reel-landed={winner.id}>
                <RuckCard outcome={winner} />
              </div>
            )}
          </div>
        </div>
      )}

      <button
        type="button"
        onClick={() => finish(true)}
        className="mt-6 rounded-lg border border-slate-700 px-4 py-2 text-sm font-semibold text-slate-200 hover:border-violet-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-400"
      >
        Skip
      </button>
    </div>
  );
}

