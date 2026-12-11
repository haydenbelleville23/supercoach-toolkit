import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import sharp from "sharp";
import { describe, expect, it, vi } from "vitest";

// The layout's fonts need Next's compiler; only its metadata is read here.
vi.mock("next/font/google", () => ({
  Geist: () => ({ variable: "font-geist-sans" }),
  Geist_Mono: () => ({ variable: "font-geist-mono" }),
}));

import manifest from "@/app/manifest";
import { metadata, viewport } from "@/app/layout";
import { borderColour, boundingBoxInSafeZone, isOpaque, logoExtent, type RawImage } from "@/lib/brand/iconGeometry";
import { BRAND } from "@/lib/site";

const file = (publicPath: string) => path.join("public", publicPath);

async function load(publicPath: string): Promise<RawImage & { format?: string }> {
  const image = sharp(file(publicPath));
  const { format } = await image.metadata();
  const { data, info } = await image.ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data: new Uint8Array(data), width: info.width, height: info.height, channels: info.channels, format };
}

const m = manifest();
const icons = m.icons ?? [];

describe("web manifest", () => {
  it("has what Chrome needs to install the site", () => {
    expect(m).toMatchObject({
      id: "/",
      name: "Footynomics",
      short_name: "Footynomics",
      start_url: "/",
      scope: "/",
      display: "standalone",
      lang: "en",
    });
    expect(m).not.toHaveProperty("prefer_related_applications", true);
  });

  it("uses the site header's navy for the theme and splash", () => {
    const css = readFileSync("app/globals.css", "utf8");
    const navy = /--brand-navy:\s*(#[0-9a-f]{6})/i.exec(css)![1].toLowerCase();
    expect(BRAND.navy).toBe(navy);
    expect(m.background_color).toBe(navy);
    expect(m.theme_color).toBe(navy);
    expect(viewport.themeColor).toBe(navy);
  });

  it("lists 192 and 512 icons for each purpose, never 'any maskable' together", () => {
    for (const icon of icons) expect(["any", "maskable"], icon.src).toContain(icon.purpose);
    const has = (purpose: string, size: string) => icons.some((i) => i.purpose === purpose && i.sizes === size);
    for (const purpose of ["any", "maskable"]) {
      expect(has(purpose, "192x192"), purpose).toBe(true);
      expect(has(purpose, "512x512"), purpose).toBe(true);
    }
  });

  it("points at files that exist, are PNGs and are the stated size", async () => {
    for (const icon of icons) {
      expect(existsSync(file(icon.src)), icon.src).toBe(true);
      expect(icon.type).toBe("image/png");
      const image = await load(icon.src);
      expect(image.format, icon.src).toBe("png");
      expect(`${image.width}x${image.height}`, icon.src).toBe(icon.sizes);
    }
  });

  it("has maskable icons that are opaque squares with the whole logo in the safe zone", async () => {
    const maskable = icons.filter((i) => i.purpose === "maskable");
    expect(maskable.map((i) => i.sizes).sort()).toEqual(["192x192", "512x512"]);
    for (const icon of maskable) {
      const image = await load(icon.src);
      expect(image.width, icon.src).toBe(image.height);
      expect(isOpaque(image), icon.src).toBe(true);
      const extent = logoExtent(image, borderColour(image));
      expect(extent, icon.src).not.toBeNull();
      expect(boundingBoxInSafeZone(extent!, image.width), icon.src).toBe(true);
      // Not shrunk to a dot either: the logo is over half the icon's width.
      expect((extent!.x1 - extent!.x0 + 1) / image.width, icon.src).toBeGreaterThan(0.5);
    }
  });
});

describe("apple-touch-icon", () => {
  it("is linked from the metadata and is an opaque 180x180 PNG", async () => {
    const apple = metadata.icons as { apple: { url: string; sizes: string }[] };
    expect(apple.apple).toEqual([{ url: BRAND.appleTouchIcon, sizes: "180x180", type: "image/png" }]);
    const image = await load(BRAND.appleTouchIcon);
    expect([image.format, image.width, image.height]).toEqual(["png", 180, 180]);
    expect(isOpaque(image)).toBe(true);
  });
});

describe("the boundingBoxInSafeZone check", () => {
  it("fails for a logo reaching the corners", () => {
    expect(
      boundingBoxInSafeZone({ x0: 10, y0: 10, x1: 181, y1: 181, cx: 96, cy: 96, rMax: 100, halfDiagonal: 122 }, 192),
    ).toBe(false);
  });
});
