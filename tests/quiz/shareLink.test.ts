import { afterEach, describe, expect, it, vi } from "vitest";

async function loadShare(siteUrl: string | undefined) {
  vi.resetModules();
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", siteUrl);
  return import("@/lib/quiz/share");
}

describe("which-ruck share link", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("is the absolute site URL with ?r= and no ru", async () => {
    const { buildShareUrl } = await loadShare("https://footynomics.example");
    const url = buildShareUrl("heathen");

    expect(url).toBe("https://footynomics.example/which-ruck?r=heathen");
    expect(new URL(url).searchParams.has("ru")).toBe(false);
    expect([...new URL(url).searchParams.keys()]).toEqual(["r"]);
  });

  it("uses the default site when NEXT_PUBLIC_SITE_URL is unset", async () => {
    const { buildShareUrl } = await loadShare(undefined);
    expect(buildShareUrl("gawn")).toBe(
      "https://supercoach-toolkit.vercel.app/which-ruck?r=gawn",
    );
  });

  it("encodes the outcome id", async () => {
    const { buildShareUrl } = await loadShare("https://footynomics.example");
    expect(buildShareUrl("a b&c")).toBe(
      "https://footynomics.example/which-ruck?r=a%20b%26c",
    );
  });

  it("builds the share text followed by the link", async () => {
    const { buildShareMessage } = await loadShare("https://footynomics.example");
    const message = buildShareMessage({
      id: "heathen",
      name: "Test Ruck",
      archetype: "The Archetype",
      clubCode: null,
      tier: 1,
      club: "Club",
      description: "",
    });

    expect(message.text).toBe(
      "I'm Test Ruck, The Archetype. Which ruck are you?",
    );
    expect(message.url).toBe("https://footynomics.example/which-ruck?r=heathen");
    expect(message.clipboardText).toBe(`${message.text} ${message.url}`);
  });

  it("recognises result params, old ru links included", async () => {
    const { hasResultParams } = await loadShare(undefined);
    expect(hasResultParams("?r=gawn")).toBe(true);
    expect(hasResultParams("?r=gawn&ru=jackson")).toBe(true);
    expect(hasResultParams("?ru=jackson")).toBe(true);
    expect(hasResultParams("")).toBe(false);
    expect(hasResultParams("?ref=home")).toBe(false);
  });
});
