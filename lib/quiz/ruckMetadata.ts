import type { Metadata } from "next";

import { ruckQuiz, ruckShareSrc } from "@/lib/quiz/ruckQuiz";
import { findOutcome } from "@/lib/quiz/scoreQuiz";
import { buildShareUrl, WHICH_RUCK_PATH } from "@/lib/quiz/share";
import { absoluteUrl, BRAND, SITE_NAME } from "@/lib/site";

const DEFAULT_TITLE = "Which ruck are you?";
const DEFAULT_DESCRIPTION = `${ruckQuiz.questions.length} quick questions to find the AFL ruck who matches your style. A ${SITE_NAME} quiz.`;

/**
 * Link-preview metadata for /which-ruck. A valid ?r= previews that result
 * (card art, name, archetype); anything else gives the generic quiz preview.
 *
 * For a result, og:url stays on the ?r= address and there is no canonical:
 * some apps re-fetch og:url (or the canonical) and would otherwise show the
 * generic preview. Visitors still land on the quiz start (see RuckQuiz).
 */
export function whichRuckMetadata(r: unknown): Metadata {
  const outcome = findOutcome(ruckQuiz, r);

  if (!outcome) {
    const images = [
      {
        url: absoluteUrl(BRAND.shareImage),
        ...BRAND.socialShareSize,
        alt: `${DEFAULT_TITLE} | ${SITE_NAME}`,
      },
    ];

    return {
      title: DEFAULT_TITLE,
      description: DEFAULT_DESCRIPTION,
      alternates: { canonical: WHICH_RUCK_PATH },
      openGraph: {
        type: "website",
        siteName: SITE_NAME,
        url: absoluteUrl(WHICH_RUCK_PATH),
        title: `${DEFAULT_TITLE} | ${SITE_NAME}`,
        description: DEFAULT_DESCRIPTION,
        images,
      },
      twitter: {
        card: "summary_large_image",
        title: `${DEFAULT_TITLE} | ${SITE_NAME}`,
        description: DEFAULT_DESCRIPTION,
        images: images.map((image) => image.url),
      },
    };
  }

  const title = `I'm ${outcome.name}: ${outcome.archetype}`;
  const description = `${outcome.description} Which ruck are you?`;
  const image = {
    url: absoluteUrl(ruckShareSrc(outcome.id)),
    width: 1200,
    height: 630,
    alt: `${outcome.name}, ${outcome.archetype}`,
  };

  return {
    title,
    description,
    openGraph: {
      type: "website",
      siteName: SITE_NAME,
      url: buildShareUrl(outcome.id),
      title: `${title} | ${SITE_NAME}`,
      description,
      images: [image],
    },
    twitter: {
      card: "summary_large_image",
      title: `${title} | ${SITE_NAME}`,
      description,
      images: [image.url],
    },
  };
}
