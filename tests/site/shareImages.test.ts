import { existsSync, statSync } from "node:fs";
import path from "node:path";

import sharp from "sharp";
import { describe, expect, it } from "vitest";

import { ruckCardSrc, ruckQuiz, ruckShareSrc } from "@/lib/quiz/ruckQuiz";
import { BRAND } from "@/lib/site";

const file = (publicPath: string) => path.join("public", publicPath);

describe("link-preview images", () => {
  const previews = [BRAND.shareImage, ...ruckQuiz.outcomes.map((o) => ruckShareSrc(o.id))];

  it("exist for the site and every quiz result, as 1200x630 JPEGs under 300 KB", async () => {
    for (const image of previews) {
      expect(existsSync(file(image)), image).toBe(true);
      expect(statSync(file(image)).size, image).toBeLessThanOrEqual(300 * 1024);
      const meta = await sharp(file(image)).metadata();
      expect([meta.format, meta.width, meta.height], image).toEqual(["jpeg", 1200, 630]);
    }
  });

  it("keep the full-resolution card art for the pages", () => {
    for (const outcome of ruckQuiz.outcomes) expect(existsSync(file(ruckCardSrc(outcome.id)))).toBe(true);
  });
});
