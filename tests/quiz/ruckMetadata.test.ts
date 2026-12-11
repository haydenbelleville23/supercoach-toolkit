import type { Metadata } from "next";
import { afterEach, describe, expect, it, vi } from "vitest";

const SITE = "https://footynomics.example";

async function loadMetadata() {
  vi.resetModules();
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", SITE);
  const [{ whichRuckMetadata }, page, { ruckQuiz }] = await Promise.all([
    import("@/lib/quiz/ruckMetadata"),
    import("@/app/which-ruck/page"),
    import("@/lib/quiz/ruckQuiz"),
  ]);
  return { whichRuckMetadata, generateMetadata: page.generateMetadata, ruckQuiz };
}

function generic(metadata: Metadata) {
  expect(metadata.title).toBe("Which ruck are you?");
  expect(metadata.alternates?.canonical).toBe("/which-ruck");
  expect(metadata.openGraph?.url).toBe(`${SITE}/which-ruck`);
  expect(metadata.openGraph?.images).toEqual([
    expect.objectContaining({
      url: `${SITE}/brand/footynomics-social-share-1200x630.png`,
    }),
  ]);
  expect(metadata.twitter?.images).toEqual([
    `${SITE}/brand/footynomics-social-share-1200x630.png`,
  ]);
}

describe("which-ruck link preview metadata", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("previews a valid ?r= result with absolute card art", async () => {
    const { generateMetadata, ruckQuiz } = await loadMetadata();
    const heathen = ruckQuiz.outcomes.find((o) => o.id === "heathen")!;
    const metadata = await generateMetadata({
      searchParams: Promise.resolve({ r: "heathen" }),
    });

    const title = `I'm ${heathen.name}: ${heathen.archetype}`;
    const description = `${heathen.description} Which ruck are you?`;

    expect(metadata.title).toBe(title);
    expect(metadata.description).toBe(description);
    expect(metadata.openGraph?.title).toBe(`${title} | Footynomics`);
    expect(metadata.openGraph?.description).toBe(description);
    expect(metadata.openGraph?.images).toEqual([
      {
        url: `${SITE}/rucks/heathen.png`,
        width: 896,
        height: 1200,
        alt: `${heathen.name}, ${heathen.archetype}`,
      },
    ]);
    expect(metadata.twitter).toMatchObject({
      card: "summary_large_image",
      title: `${title} | Footynomics`,
      description,
      images: [`${SITE}/rucks/heathen.png`],
    });
  });

  it("keeps og:url on the same ?r= address and sets no clean canonical", async () => {
    const { generateMetadata } = await loadMetadata();
    const metadata = await generateMetadata({
      searchParams: Promise.resolve({ r: "heathen", ru: "gawn" }),
    });

    expect(metadata.openGraph?.url).toBe(`${SITE}/which-ruck?r=heathen`);
    expect(metadata.alternates?.canonical).toBeUndefined();
    expect(metadata.alternates).toBeUndefined();
  });

  it("gives the generic preview for a missing r", async () => {
    const { generateMetadata } = await loadMetadata();
    generic(await generateMetadata({ searchParams: Promise.resolve({}) }));
  });

  it("gives the generic preview for an invalid r", async () => {
    const { whichRuckMetadata } = await loadMetadata();
    generic(whichRuckMetadata("not-a-ruck"));
    generic(whichRuckMetadata(""));
    generic(whichRuckMetadata(undefined));
  });

  it("uses the first value when r is repeated", async () => {
    const { whichRuckMetadata } = await loadMetadata();
    expect(whichRuckMetadata(["heathen", "gawn"]).openGraph?.url).toBe(
      `${SITE}/which-ruck?r=heathen`,
    );
  });
});
