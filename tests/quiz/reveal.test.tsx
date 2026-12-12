// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import Confetti from "@/components/quiz/Confetti";
import RuckQuiz from "@/components/quiz/RuckQuiz";
import { burst, CONFETTI_MS, MAX_PARTICLES, particleCount } from "@/lib/quiz/confetti";
import {
  FLIP_MS,
  FULL_MS,
  MAX_MS,
  phaseAt,
  READING_MS,
  REDUCED_MS,
  REEL_MS,
  REEL_STEPS,
  reelIndexAt,
} from "@/lib/quiz/revealTiming";
import { drumRollTimes } from "@/lib/quiz/revealSound";
import { BRAND_GREEN, confettiColours, RUCK_COLOURS } from "@/lib/quiz/ruckColours";
import { ruckQuiz } from "@/lib/quiz/ruckQuiz";
import { scoreQuiz } from "@/lib/quiz/scoreQuiz";
import { SOUND_KEY } from "@/lib/quiz/useQuizSound";

// ---- Browser stand-ins ---------------------------------------------------

/** A 2D context that records nothing but lets the confetti draw. */
const fakeContext = () =>
  new Proxy({} as Record<string, unknown>, {
    get: (target, key) => (key in target ? target[key as string] : () => {}),
    set: (target, key, value) => {
      target[key as string] = value;
      return true;
    },
  });

/** A minimal AudioContext: counts constructions and nodes made. */
class FakeAudioContext {
  static instances: FakeAudioContext[] = [];
  state = "running";
  currentTime = 0;
  sampleRate = 8000;
  destination = {};
  oscillators = 0;
  sources = 0;
  constructor() {
    FakeAudioContext.instances.push(this);
  }
  resume() {
    return Promise.resolve();
  }
  private param() {
    return { value: 0, setValueAtTime() {}, exponentialRampToValueAtTime() {}, cancelScheduledValues() {} };
  }
  private node(extra: object = {}) {
    const node = { connect: () => node, disconnect() {}, start() {}, stop() {}, ...extra };
    return node;
  }
  createGain() {
    return this.node({ gain: this.param() });
  }
  createBiquadFilter() {
    return this.node({ type: "", frequency: this.param(), Q: this.param() });
  }
  createOscillator() {
    this.oscillators += 1;
    return this.node({ type: "", frequency: this.param() });
  }
  createBufferSource() {
    this.sources += 1;
    return this.node({ buffer: null });
  }
  createBuffer(_channels: number, length: number) {
    const data = new Float32Array(length);
    return { getChannelData: () => data };
  }
}

function setReducedMotion(reduce: boolean) {
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    writable: true,
    value: (query: string) => ({
      matches: reduce && query.includes("prefers-reduced-motion"),
      media: query,
      addEventListener() {},
      removeEventListener() {},
    }),
  });
}

function setHidden(hidden: boolean) {
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => (hidden ? "hidden" : "visible") });
  document.dispatchEvent(new Event("visibilitychange"));
}

// ---- Helpers ---------------------------------------------------------------

/** Answers every question with its first option (stopping at the reveal). */
function answerAll() {
  fireEvent.click(screen.getByRole("button", { name: "Start the quiz" }));
  for (let i = 0; i < ruckQuiz.questions.length; i += 1) {
    const options = screen.getAllByRole("button").filter((b) => b.getAttribute("aria-pressed") === "false");
    fireEvent.click(options[0]);
  }
}

const expectedWinner = () =>
  scoreQuiz(
    ruckQuiz,
    Object.fromEntries(ruckQuiz.questions.map((q) => [q.id, q.options[0].id])),
  ).winner;

const advance = (ms: number) =>
  act(() => {
    vi.advanceTimersByTime(ms);
  });

const reading = () => screen.queryByRole("heading", { name: "Reading your answers…" });
const resultHeading = () => screen.queryByRole("heading", { level: 1, name: expectedWinner().name });

beforeEach(() => {
  vi.useFakeTimers({
    toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "performance", "requestAnimationFrame", "cancelAnimationFrame", "Date"],
  });
  window.localStorage.clear();
  setReducedMotion(false);
  setHidden(false);
  HTMLCanvasElement.prototype.getContext = vi.fn(() => fakeContext()) as never;
  FakeAudioContext.instances = [];
  vi.stubGlobal("AudioContext", FakeAudioContext);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// ---- Timing ----------------------------------------------------------------

describe("reveal timing (lib/quiz/revealTiming.ts)", () => {
  it("runs reading, reel, flip, then done, in about 2.5 seconds", () => {
    expect(FULL_MS).toBeGreaterThanOrEqual(2400);
    expect(FULL_MS).toBeLessThanOrEqual(2700);
    expect(MAX_MS).toBeGreaterThan(FULL_MS);
    expect(phaseAt(0, false)).toBe("reading");
    expect(phaseAt(READING_MS, false)).toBe("reel");
    expect(phaseAt(READING_MS + REEL_MS, false)).toBe("flip");
    expect(phaseAt(FULL_MS, false)).toBe("done");
    expect(phaseAt(0, true)).toBe("reading");
    expect(phaseAt(REDUCED_MS, true)).toBe("done");
  });

  it("slows the reel down and lands on the winner", () => {
    const winner = 4;
    const count = 12;
    expect(reelIndexAt(REEL_MS, winner, count)).toBe(winner);
    // Count the changes in each half: most happen early (it decelerates).
    const changesIn = (from: number, to: number) => {
      let changes = 0;
      for (let t = from; t < to; t += 5) if (reelIndexAt(t, winner, count) !== reelIndexAt(t + 5, winner, count)) changes++;
      return changes;
    };
    const first = changesIn(0, REEL_MS / 2);
    const second = changesIn(REEL_MS / 2, REEL_MS);
    expect(first + second).toBe(REEL_STEPS);
    expect(first).toBeGreaterThan(second * 3);
  });
});

// ---- The sequence ------------------------------------------------------------

describe("the reveal", () => {
  it("reads, reels, lands, flips and then shows the result, announced", () => {
    render(<RuckQuiz />);
    answerAll();

    expect(reading()).toBeInTheDocument();
    expect(reading()!.closest("[role=status]")).toHaveAttribute("aria-live", "polite");
    expect(resultHeading()).toBeNull();
    expect(document.querySelector("[data-reel-current]")).toBeNull();

    advance(READING_MS + 100);
    expect(document.querySelector("[data-reel-current]")).not.toBeNull();

    advance(REEL_MS);
    expect(document.querySelector(`[data-reel-landed="${expectedWinner().id}"]`)).not.toBeNull();
    expect(screen.getByTestId("confetti")).toBeInTheDocument();

    advance(FLIP_MS + 100);
    expect(resultHeading()).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(
      `Your ruck is ${expectedWinner().name}, ${expectedWinner().archetype}.`,
    );
    expect(screen.queryByText(/Runner-up/i)).toBeNull();

    // The confetti falls for about 1.5 s, then removes itself.
    advance(CONFETTI_MS + 200);
    expect(screen.queryByTestId("confetti")).toBeNull();
  });

  it("skips straight to the result with the Skip button, clearing the confetti", () => {
    render(<RuckQuiz />);
    answerAll();
    advance(READING_MS + REEL_MS + 50);
    expect(screen.getByTestId("confetti")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Skip" }));
    expect(resultHeading()).toBeInTheDocument();
    expect(screen.queryByTestId("confetti")).toBeNull();
  });

  it("skips with a tap anywhere, or Escape", () => {
    render(<RuckQuiz />);
    answerAll();
    fireEvent.pointerDown(document.body);
    expect(resultHeading()).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Play again" }));
    answerAll();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(resultHeading()).toBeInTheDocument();
  });

  it("doesn't replay once the result is showing", () => {
    const { rerender } = render(<RuckQuiz />);
    answerAll();
    advance(FULL_MS + 100);
    expect(resultHeading()).toBeInTheDocument();

    rerender(<RuckQuiz />);
    advance(FULL_MS);
    expect(reading()).toBeNull();
    expect(resultHeading()).toBeInTheDocument();
  });

  it("pauses while the tab is hidden", () => {
    render(<RuckQuiz />);
    answerAll();
    advance(300);
    setHidden(true);
    advance(10_000);
    expect(reading()).toBeInTheDocument();

    setHidden(false);
    advance(FULL_MS);
    expect(resultHeading()).toBeInTheDocument();
  });

  it("with reduced motion: no reel or confetti, the result after 300 ms, same announcements", () => {
    setReducedMotion(true);
    render(<RuckQuiz />);
    answerAll();

    expect(reading()!.closest("[role=status]")).toHaveAttribute("aria-live", "polite");
    advance(REDUCED_MS - 60);
    expect(resultHeading()).toBeNull();
    advance(120);
    expect(resultHeading()).toBeInTheDocument();
    expect(document.querySelector("[data-reel-current], [data-reel-landed]")).toBeNull();
    expect(screen.queryByTestId("confetti")).toBeNull();
    expect(screen.getByRole("status")).toHaveTextContent(`Your ruck is ${expectedWinner().name}`);
  });
});

// ---- Sound -------------------------------------------------------------------

describe("the sound toggle", () => {
  it("is off by default and plays nothing", () => {
    render(<RuckQuiz />);
    expect(screen.getByRole("button", { name: "Sound off" })).toHaveAttribute("aria-pressed", "false");
    answerAll();
    advance(FULL_MS + 100);
    expect(FakeAudioContext.instances).toHaveLength(0);
  });

  it("creates no AudioContext before a tap, even when remembered as on", () => {
    window.localStorage.setItem(SOUND_KEY, "on");
    render(<RuckQuiz />);
    expect(screen.getByRole("button", { name: "Sound on" })).toHaveAttribute("aria-pressed", "true");
    expect(FakeAudioContext.instances).toHaveLength(0);

    // Starting the quiz is the tap that unlocks it; the roll plays in the reel.
    answerAll();
    expect(FakeAudioContext.instances).toHaveLength(1);
    advance(READING_MS + 100);
    const ctx = FakeAudioContext.instances[0];
    expect(ctx.sources).toBeGreaterThan(10);
    expect(ctx.oscillators).toBe(1);
  });

  it("turns on with a tap, remembers it, and doesn't skip the reveal", () => {
    render(<RuckQuiz />);
    fireEvent.click(screen.getByRole("button", { name: "Sound off" }));
    expect(FakeAudioContext.instances).toHaveLength(1);
    expect(window.localStorage.getItem(SOUND_KEY)).toBe("on");

    answerAll();
    const toggle = screen.getByRole("button", { name: "Sound on" });
    fireEvent.pointerDown(toggle);
    fireEvent.click(toggle);
    expect(reading()).toBeInTheDocument();
    expect(window.localStorage.getItem(SOUND_KEY)).toBe("off");
  });

  it("still works when storage is blocked", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    render(<RuckQuiz />);
    fireEvent.click(screen.getByRole("button", { name: "Sound off" }));
    expect(screen.getByRole("button", { name: "Sound on" })).toBeInTheDocument();
  });

  it("speeds the roll up", () => {
    const times = drumRollTimes(REEL_MS / 1000);
    const gaps = times.slice(1).map((t, i) => t - times[i]);
    expect(gaps[0]).toBeGreaterThan(gaps[gaps.length - 1]);
  });
});

// ---- Confetti --------------------------------------------------------------

describe("confetti", () => {
  it("caps the particles: 80, fewer on narrow or low-power screens", () => {
    expect(particleCount({ width: 1280, cores: 8, memoryGb: 8 })).toBe(80);
    expect(particleCount({ width: 375, cores: 8 })).toBeLessThan(80);
    expect(particleCount({ width: 1280, cores: 2 })).toBeLessThan(80);
    expect(particleCount({ width: 1280, memoryGb: 1 })).toBeLessThan(80);
    expect(burst(500, 0, 0, ["#fff"])).toHaveLength(MAX_PARTICLES);
  });

  it("is a non-interactive full-screen canvas that cleans up on unmount", () => {
    const cancel = vi.spyOn(window, "cancelAnimationFrame");
    const { unmount } = render(<Confetti colours={["#fff"]} />);
    const canvas = screen.getByTestId("confetti");
    expect(canvas).toHaveClass("pointer-events-none", "fixed", "inset-0");
    expect(canvas).toHaveAttribute("aria-hidden", "true");
    advance(100);
    unmount();
    expect(cancel).toHaveBeenCalled();
  });

  it("caps the canvas resolution at 2x", () => {
    Object.defineProperty(window, "devicePixelRatio", { configurable: true, value: 3 });
    render(<Confetti colours={["#fff"]} />);
    const canvas = screen.getByTestId("confetti") as HTMLCanvasElement;
    expect(canvas.width).toBe(window.innerWidth * 2);
  });

  it("calls onDone after about 1.5 seconds", () => {
    const onDone = vi.fn();
    render(<Confetti colours={["#fff"]} onDone={onDone} />);
    advance(CONFETTI_MS - 200);
    expect(onDone).not.toHaveBeenCalled();
    advance(400);
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("uses each ruck's club colours plus the brand green", () => {
    for (const outcome of ruckQuiz.outcomes) {
      const pair = RUCK_COLOURS[outcome.id];
      expect(pair, outcome.id).toBeDefined();
      for (const colour of pair) expect(colour).toMatch(/^#[0-9a-f]{6}$/);
      expect(confettiColours(outcome.id)).toEqual([...pair, BRAND_GREEN]);
    }
  });
});
