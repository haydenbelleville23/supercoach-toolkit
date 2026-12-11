/**
 * Home screen icons for the web manifest, from the square brand art
 * (public/brand/footynomics-icon-square-1024x1024.png, never modified):
 *
 *   npm run generate:icons
 *
 * - public/brand/icon-maskable-512.png and -192.png ("maskable"): a
 *   full-bleed square in the art's own background colour (the median of
 *   its outermost pixels), with the logo scaled and centred so its whole
 *   bounding box sits inside the central safe circle (radius 40% of the
 *   width), with a small margin. Android crops these to its own shape, so
 *   there is no white padding around the logo.
 * - public/brand/icon-any-512.png and -192.png ("any"): the art as
 *   supplied, resized.
 * - public/brand/apple-touch-icon.png (180x180) is only rewritten if it
 *   has any transparency (iOS fills transparent areas with black).
 *
 * The logo is cut out of the art with a soft circular mask just outside
 * its furthest pixel, so the art's slightly textured background doesn't
 * show as a square seam on the flat fill.
 *
 * Idempotent: the same art gives byte-identical files (no metadata, fixed
 * PNG settings). Uses sharp, which Next.js already installs (no extra
 * dependency). Local files only. Re-run after changing the art, and commit
 * the output; tests/site/manifestIcons.test.ts checks the result.
 */

import { readFileSync } from "node:fs";
import path from "node:path";
import process from "node:process";

import sharp, { type Sharp } from "sharp";

// Loaded with its .ts extension so plain Node can run this script.
const geometryPath = "../lib/brand/iconGeometry.ts";
const { borderColour, boundingBoxInSafeZone, isOpaque, logoExtent, SAFE_RADIUS_RATIO, toHex } = (await import(
  geometryPath
)) as typeof import("../lib/brand/iconGeometry");

const ROOT = process.cwd();
const BRAND = path.join(ROOT, "public/brand");
const SOURCE = path.join(BRAND, "footynomics-icon-square-1024x1024.png");
const APPLE_TOUCH = path.join(BRAND, "apple-touch-icon.png");

/**
 * The logo's bounding box's half-diagonal may be up to this share of the
 * safe radius, less PIXEL_MARGIN pixels: resizing softens the logo's edge
 * by about a pixel, which matters most at 192x192.
 */
const SAFE_MARGIN = 0.99;
const PIXEL_MARGIN = 2;
const PNG = { compressionLevel: 9, adaptiveFiltering: true, palette: false } as const;

const raw = async (input: Sharp) => {
  const { data, info } = await input.ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data: new Uint8Array(data), width: info.width, height: info.height, channels: info.channels };
};

const source = await raw(sharp(SOURCE));
if (source.width !== source.height) throw new Error(`${SOURCE} isn't square (${source.width}x${source.height}).`);

const size = source.width;
const background = borderColour(source);
const extent = logoExtent(source, background);
if (!extent) throw new Error(`No logo found in ${SOURCE}.`);

// The logo's scale in an out x out icon, relative to the art: its bounding
// box's corners land inside the safe circle.
const scaleFor = (out: number) =>
  (SAFE_MARGIN * SAFE_RADIUS_RATIO * out - PIXEL_MARGIN) / (extent.halfDiagonal * (out / size));

// Soft circular mask around the logo: opaque out to just past its furthest
// pixel, fading to clear before the nearest edge of the art.
const edge = Math.min(extent.cx, extent.cy, size - 1 - extent.cx, size - 1 - extent.cy);
const inner = Math.min(extent.rMax + 2, edge - 3);
const outer = edge;
const mask = Buffer.alloc(size * size);
for (let y = 0; y < size; y++) {
  for (let x = 0; x < size; x++) {
    const d = Math.hypot(x - extent.cx, y - extent.cy);
    mask[y * size + x] = d <= inner ? 255 : d >= outer ? 0 : Math.round((255 * (outer - d)) / (outer - inner));
  }
}
const logo = await sharp(SOURCE)
  .removeAlpha()
  .joinChannel(mask, { raw: { width: size, height: size, channels: 1 } })
  .png()
  .toBuffer();

const fill = { r: background[0], g: background[1], b: background[2] };

async function maskable(out: number) {
  const scaled = Math.round(size * scaleFor(out) * (out / size));
  const factor = scaled / size;
  const left = Math.round(out / 2 - (extent!.cx + 0.5) * factor);
  const top = Math.round(out / 2 - (extent!.cy + 0.5) * factor);
  const file = path.join(BRAND, `icon-maskable-${out}.png`);
  await sharp({ create: { width: out, height: out, channels: 3, background: fill } })
    .composite([{ input: await sharp(logo).resize(scaled, scaled, { kernel: "lanczos3" }).toBuffer(), left, top }])
    .removeAlpha()
    .png(PNG)
    .toFile(file);
  return file;
}

async function any(out: number) {
  const file = path.join(BRAND, `icon-any-${out}.png`);
  await sharp(SOURCE).resize(out, out, { kernel: "lanczos3" }).png(PNG).toFile(file);
  return file;
}

const written = [await maskable(512), await maskable(192), await any(512), await any(192)];

// Check the result the way the test does.
for (const out of [512, 192]) {
  const image = await raw(sharp(path.join(BRAND, `icon-maskable-${out}.png`)));
  const found = logoExtent(image, borderColour(image));
  if (!isOpaque(image) || !found || !boundingBoxInSafeZone(found, out)) {
    throw new Error(`icon-maskable-${out}.png: the logo isn't inside the safe zone, or the icon isn't opaque.`);
  }
}

const apple = await raw(sharp(APPLE_TOUCH));
let appleNote = "apple-touch-icon.png is already opaque: left as it is.";
if (!isOpaque(apple)) {
  await sharp(readFileSync(SOURCE)).resize(180, 180, { kernel: "lanczos3" }).flatten({ background: fill }).png(PNG).toFile(APPLE_TOUCH);
  written.push(APPLE_TOUCH);
  appleNote = "apple-touch-icon.png had transparency: rewritten, flattened on the background colour.";
}

const bw = extent.x1 - extent.x0 + 1;
const bh = extent.y1 - extent.y0 + 1;
console.log(
  [
    `Source: ${path.relative(ROOT, SOURCE)} (${size}x${size})`,
    `Background (median edge colour): ${toHex(background)}`,
    `Logo bounding box: ${bw}x${bh} at (${extent.x0}, ${extent.y0}), centre (${extent.cx}, ${extent.cy}); furthest pixel ${extent.rMax.toFixed(1)} px from centre`,
    ...[512, 192].map((out) => {
      const s = scaleFor(out);
      return `Scale at ${out}: ${s.toFixed(4)} (logo ${((bw * s * out) / size).toFixed(0)}x${((bh * s * out) / size).toFixed(0)} px, ${((bw * s * 100) / size).toFixed(1)}% of the width)`;
    }),
    appleNote,
    ...written.map((file) => `Wrote ${path.relative(ROOT, file)}`),
  ].join("\n"),
);
