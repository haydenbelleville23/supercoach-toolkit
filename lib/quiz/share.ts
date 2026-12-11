import type { QuizOutcome } from "@/lib/quiz/types";
import { absoluteUrl } from "@/lib/site";

/** The quiz's address. Shared links open its start screen. */
export const WHICH_RUCK_PATH = "/which-ruck";

/** Query keys a result has ever been carried in (?r=, and the old ?ru=). */
export const RESULT_PARAMS = ["r", "ru"] as const;

/**
 * The link a result is shared with: {site}/which-ruck?r={outcome id}.
 * Only the link preview reads r; opening it shows the quiz start.
 */
export function buildShareUrl(outcomeId: string): string {
  return absoluteUrl(`${WHICH_RUCK_PATH}?r=${encodeURIComponent(outcomeId)}`);
}

export type ShareMessage = {
  /** Sent as the Web Share API's text (the link goes in url). */
  text: string;
  url: string;
  /** What is copied when the Web Share API is not available. */
  clipboardText: string;
};

export function buildShareMessage(outcome: QuizOutcome): ShareMessage {
  const text = `I'm ${outcome.name}, ${outcome.archetype}. Which ruck are you?`;
  const url = buildShareUrl(outcome.id);

  return { text, url, clipboardText: `${text} ${url}` };
}

/** True when a query string carries a result (?r= or ?ru=). */
export function hasResultParams(search: string): boolean {
  const params = new URLSearchParams(search);
  return RESULT_PARAMS.some((key) => params.has(key));
}
