import rawRuckQuiz from "../../data/quiz/ruck-quiz.json";

import { parseQuiz } from "./parseQuiz";

/** The "Which ruck are you?" quiz, validated once when first imported. */
export const ruckQuiz = parseQuiz(rawRuckQuiz);

/** The outcome's link-preview image (1200x630 JPEG under 300 KB; scripts/generate-share-images.mjs). */
export function ruckShareSrc(outcomeId: string): string {
  return `/share/rucks/${outcomeId}.jpg`;
}

/** Public path of an outcome's card image. */
export function ruckCardSrc(outcomeId: string): string {
  return `/rucks/${outcomeId}.png`;
}
