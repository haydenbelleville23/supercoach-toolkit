"use client";

import { Volume2, VolumeX } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import Confetti from "@/components/quiz/Confetti";
import RuckCard from "@/components/quiz/RuckCard";
import RuckReveal from "@/components/quiz/RuckReveal";
import { REEL_MS } from "@/lib/quiz/revealTiming";
import { confettiColours } from "@/lib/quiz/ruckColours";
import { ruckQuiz } from "@/lib/quiz/ruckQuiz";
import { scoreQuiz } from "@/lib/quiz/scoreQuiz";
import {
  buildShareMessage,
  hasResultParams,
  WHICH_RUCK_PATH,
} from "@/lib/quiz/share";
import type { QuizAnswers, QuizOutcome } from "@/lib/quiz/types";
import { useQuizSound } from "@/lib/quiz/useQuizSound";
import { SITE_NAME } from "@/lib/site";
import { useMediaQuery } from "@/lib/ui/useMediaQuery";

type Screen =
  | { kind: "start" }
  | { kind: "question"; index: number }
  // The suspense before the result (components/quiz/RuckReveal.tsx). The
  // screen moves on to "result" once, so a re-render never replays it.
  | { kind: "reveal"; winner: QuizOutcome }
  | { kind: "result"; winner: QuizOutcome };

const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";

const buttonBase =
  "rounded-lg px-5 py-3 font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-400 motion-safe:transition";
const primaryButton = `${buttonBase} bg-violet-500 text-slate-950 hover:bg-violet-400`;
const secondaryButton = `${buttonBase} border border-slate-700 bg-slate-900 text-white hover:border-violet-500 hover:bg-violet-500/10`;

/**
 * The quiz always opens on its start screen and never puts a result in the
 * address bar: a shared ?r= link is only for its link preview. Refreshing on
 * a result therefore returns to the start screen.
 */
export default function RuckQuiz() {
  const questions = ruckQuiz.questions;

  const [screen, setScreen] = useState<Screen>({ kind: "start" });
  const [answers, setAnswers] = useState<QuizAnswers>({});
  const [shareStatus, setShareStatus] = useState<string | null>(null);
  const [fallbackText, setFallbackText] = useState<string | null>(null);
  const reducedMotion = useMediaQuery(REDUCED_MOTION, false);
  const sound = useQuizSound();
  // The confetti burst when the reel lands (never with reduced motion).
  const [confetti, setConfetti] = useState<{ key: string; colours: string[] } | null>(null);

  // Move focus to each new screen's heading so keyboard and screen reader
  // users land on the new question (skipped on first render).
  const headingRef = useRef<HTMLHeadingElement>(null);
  const firstRender = useRef(true);
  const screenKey =
    screen.kind === "question" ? `q${screen.index}` : screen.kind;

  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }

    headingRef.current?.focus();
  }, [screenKey]);

  // Keep the tab title in step with the screen.
  const resultTitle =
    screen.kind === "result"
      ? `I'm ${screen.winner.name}: ${screen.winner.archetype}`
      : "Which ruck are you?";

  // A shared ?r= link's server title names the sender's result (for link
  // previews) and can be applied after this effect, so re-assert the
  // screen's own title whenever the head's title changes.
  useEffect(() => {
    const wanted = `${resultTitle} | ${SITE_NAME}`;
    const apply = () => {
      if (document.title !== wanted) {
        document.title = wanted;
      }
    };

    apply();

    const observer = new MutationObserver(apply);
    observer.observe(document.head, {
      childList: true,
      subtree: true,
      characterData: true,
    });

    return () => observer.disconnect();
  }, [resultTitle]);

  // A shared link (?r=, or an old ?r=&ru=) opens the start screen. Tidy the
  // address to /which-ruck without a navigation or a new history entry.
  useEffect(() => {
    if (hasResultParams(window.location.search)) {
      window.history.replaceState(
        null,
        "",
        `${WHICH_RUCK_PATH}${window.location.hash}`,
      );
    }
  }, []);

  function clearShare() {
    setShareStatus(null);
    setFallbackText(null);
  }

  function start() {
    // A tap: the one moment audio may be unlocked, if the sound is on.
    if (sound.enabled) sound.unlock();
    setAnswers({});
    clearShare();
    setScreen({ kind: "question", index: 0 });
  }

  function playAgain() {
    sound.stop();
    setConfetti(null);
    setAnswers({});
    clearShare();
    setScreen({ kind: "start" });
  }

  function revealDone(winner: QuizOutcome, skipped: boolean) {
    if (skipped) {
      sound.stop();
      setConfetti(null);
    }
    setScreen((current) =>
      current.kind === "reveal" && current.winner.id === winner.id ? { kind: "result", winner } : current,
    );
  }

  function choose(questionIndex: number, optionId: string) {
    const question = questions[questionIndex];
    const next = { ...answers, [question.id]: optionId };

    setAnswers(next);

    if (questionIndex < questions.length - 1) {
      setScreen({ kind: "question", index: questionIndex + 1 });
      return;
    }

    const { winner } = scoreQuiz(ruckQuiz, next);

    setScreen({ kind: "reveal", winner });
  }

  function back(questionIndex: number) {
    setScreen(
      questionIndex === 0
        ? { kind: "start" }
        : { kind: "question", index: questionIndex - 1 },
    );
  }

  async function share(winner: QuizOutcome) {
    const { text, url, clipboardText } = buildShareMessage(winner);

    clearShare();

    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ title: "Which ruck are you?", text, url });
        return;
      } catch (error) {
        // Closing the share sheet is not an error worth reporting.
        if (error instanceof DOMException && error.name === "AbortError") {
          return;
        }
      }
    }

    try {
      if (!navigator.clipboard?.writeText) {
        throw new Error("Clipboard not available");
      }

      await navigator.clipboard.writeText(clipboardText);
      setShareStatus("Copied");
    } catch {
      setShareStatus("Copy this to share your result:");
      setFallbackText(clipboardText);
    }
  }

  const soundToggle = (
    <button
      type="button"
      data-reveal-keep
      onClick={sound.toggle}
      aria-pressed={sound.enabled}
      className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-semibold text-slate-300 hover:text-white focus-visible:outline-2 focus-visible:outline-violet-400"
    >
      {sound.enabled ? (
        <Volume2 aria-hidden="true" className="h-4 w-4" />
      ) : (
        <VolumeX aria-hidden="true" className="h-4 w-4" />
      )}
      Sound {sound.enabled ? "on" : "off"}
    </button>
  );

  let body: React.ReactNode;

  if (screen.kind === "start") {
    body = (
      <div className="text-center">
        <p className="text-sm font-semibold uppercase tracking-widest text-violet-400">
          Just for fun
        </p>
        <h1
          ref={headingRef}
          tabIndex={-1}
          className="mt-3 text-4xl font-extrabold tracking-tight focus:outline-none sm:text-5xl"
        >
          Which ruck are you?
        </h1>
        <p className="mt-5 text-lg leading-8 text-slate-300">
          {questions.length} quick questions to find the AFL ruck who matches
          your style.
        </p>
        <button type="button" onClick={start} className={`mt-8 ${primaryButton}`}>
          Start the quiz
        </button>
        <div className="mt-4">{soundToggle}</div>
        <p className="mt-4 text-xs text-slate-400">
          Your answers aren&apos;t saved or sent anywhere. They stay on this device.
        </p>
      </div>
    );
  } else if (screen.kind === "question") {
    const { index } = screen;
    const question = questions[index];
    const selected = answers[question.id];
    const progress = ((index + 1) / questions.length) * 100;

    body = (
      <div>
        <div className="flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={() => back(index)}
            className="rounded-lg px-2 py-1 text-sm font-semibold text-violet-300 hover:text-violet-200 focus-visible:outline-2 focus-visible:outline-violet-400"
            aria-label={
              index === 0 ? "Back to the start" : "Back to the previous question"
            }
          >
            ← Back
          </button>
          <p className="text-sm font-semibold tabular-nums text-slate-400">
            <span className="sr-only">Question </span>
            {index + 1} / {questions.length}
          </p>
        </div>

        <div
          role="progressbar"
          aria-label="Quiz progress"
          aria-valuemin={1}
          aria-valuemax={questions.length}
          aria-valuenow={index + 1}
          aria-valuetext={`Question ${index + 1} of ${questions.length}`}
          className="mt-3 h-2 overflow-hidden rounded-full bg-slate-800"
        >
          <div
            className="h-full rounded-full bg-violet-500 motion-safe:transition-[width] motion-safe:duration-300"
            style={{ width: `${progress}%` }}
          />
        </div>

        <h1
          ref={headingRef}
          tabIndex={-1}
          className="mt-8 text-2xl font-bold tracking-tight focus:outline-none sm:text-3xl"
        >
          {question.prompt}
        </h1>

        <ul className="mt-6 space-y-3">
          {question.options.map((option) => {
            const isSelected = option.id === selected;

            return (
              <li key={option.id}>
                <button
                  type="button"
                  onClick={() => choose(index, option.id)}
                  aria-pressed={isSelected}
                  className={`flex w-full items-start gap-3 rounded-xl border p-4 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-400 motion-safe:transition ${
                    isSelected
                      ? "border-violet-500 bg-violet-500/15"
                      : "border-slate-800 bg-slate-900 hover:border-violet-500 hover:bg-violet-500/5"
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm font-bold ${
                      isSelected
                        ? "bg-violet-500 text-slate-950"
                        : "bg-slate-800 text-slate-300"
                    }`}
                  >
                    {option.id}
                  </span>
                  <span className="pt-0.5 text-slate-100">{option.text}</span>
                </button>
              </li>
            );
          })}
        </ul>

        {selected && (
          <p className="mt-4 text-sm text-slate-400">
            Your earlier answer is highlighted. Pick it again or choose another
            to carry on.
          </p>
        )}
      </div>
    );
  } else if (screen.kind === "reveal") {
    const { winner } = screen;

    body = (
      <>
        <div className="mb-2 flex justify-end">{soundToggle}</div>
        <RuckReveal
          key={winner.id}
          outcomes={ruckQuiz.outcomes}
          winner={winner}
          reducedMotion={reducedMotion}
          headingRef={headingRef}
          onReelStart={() => sound.play(REEL_MS / 1000)}
          onLand={() => setConfetti({ key: winner.id, colours: confettiColours(winner.id) })}
          onDone={(skipped) => revealDone(winner, skipped)}
        />
      </>
    );
  } else {
    const { winner } = screen;

    body = (
      <div className="animate-[quiz-fade-in_300ms_ease-out]">
        {/* Announced once the result is in (the reveal announced "Reading your answers…"). */}
        <p role="status" className="sr-only">
          Your ruck is {winner.name}, {winner.archetype}.
        </p>
        <p
          aria-hidden="true"
          className="text-center text-sm font-semibold uppercase tracking-widest text-violet-400"
        >
          Your ruck is
        </p>
        <h1
          ref={headingRef}
          tabIndex={-1}
          className="mt-2 text-center text-4xl font-extrabold tracking-tight focus:outline-none sm:text-5xl"
        >
          {winner.name}
        </h1>
        <p className="mt-2 text-center text-xl font-semibold text-violet-200">
          {winner.archetype}
        </p>
        <p className="mt-1 text-center text-sm text-slate-400">{winner.club}</p>

        <div className="mx-auto mt-6 max-w-md">
          <RuckCard key={winner.id} outcome={winner} />
        </div>

        <p className="mt-6 leading-7 text-slate-300">{winner.description}</p>

        <div className="mt-8 flex flex-wrap gap-3">
          <button type="button" onClick={playAgain} className={primaryButton}>
            Play again
          </button>
          <button
            type="button"
            onClick={() => share(winner)}
            className={secondaryButton}
          >
            Share result
          </button>
        </div>

        <div aria-live="polite" className="mt-4 text-sm text-slate-300">
          {shareStatus && <p>{shareStatus}</p>}
          {fallbackText && (
            <textarea
              readOnly
              rows={3}
              value={fallbackText}
              aria-label="Message and link to share your result"
              onFocus={(event) => event.currentTarget.select()}
              className="mt-2 w-full resize-none rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-slate-100"
            />
          )}
        </div>
      </div>
    );
  }

  return (
    <>
      {body}
      {/* Outside the screens, so it keeps falling as the result appears. */}
      {confetti && !reducedMotion && (
        <Confetti key={confetti.key} colours={confetti.colours} onDone={() => setConfetti(null)} />
      )}
    </>
  );
}
