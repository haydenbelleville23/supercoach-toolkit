/**
 * Measuring the square icon art, for scripts/generate-icons.ts and its
 * test. Pure functions on raw pixel buffers (no imports, so plain Node can
 * load this file).
 *
 * A maskable icon's safe zone is the central circle with a radius of 40%
 * of the icon's width: launchers may crop anything outside it (circle,
 * squircle, rounded square...).
 */

export const SAFE_RADIUS_RATIO = 0.4;

/** How far a pixel's colour (sum of |dR|+|dG|+|dB|) must be from the background to count as logo. */
export const LOGO_THRESHOLD = 20;

export interface RawImage {
  data: Uint8Array;
  width: number;
  height: number;
  channels: number;
}

export type Rgb = [number, number, number];

/** The median colour of the outermost pixels: the art's own background. */
export function borderColour({ data, width, height, channels }: RawImage): Rgb {
  const samples: Rgb[] = [];
  const at = (x: number, y: number): Rgb => {
    const i = (y * width + x) * channels;
    return [data[i], data[i + 1], data[i + 2]];
  };
  for (let x = 0; x < width; x++) samples.push(at(x, 0), at(x, height - 1));
  for (let y = 1; y < height - 1; y++) samples.push(at(0, y), at(width - 1, y));
  const median = (c: number) => samples.map((p) => p[c]).sort((a, b) => a - b)[Math.floor(samples.length / 2)];
  return [median(0), median(1), median(2)];
}

export interface LogoExtent {
  /** Bounding box, inclusive pixel coordinates. */
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** The bounding box's centre. */
  cx: number;
  cy: number;
  /** Furthest logo pixel from the bounding box's centre. */
  rMax: number;
  /** Half the bounding box's diagonal. */
  halfDiagonal: number;
}

/** Where the logo is: pixels that differ from the background colour. Null if there are none. */
export function logoExtent(image: RawImage, background: Rgb, threshold = LOGO_THRESHOLD): LogoExtent | null {
  const { data, width, height, channels } = image;
  let x0 = width;
  let y0 = height;
  let x1 = -1;
  let y1 = -1;
  const isLogo = (i: number) =>
    Math.abs(data[i] - background[0]) + Math.abs(data[i + 1] - background[1]) + Math.abs(data[i + 2] - background[2]) >
    threshold;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!isLogo((y * width + x) * channels)) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  if (x1 < 0) return null;

  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  let rMax = 0;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      if (isLogo((y * width + x) * channels)) rMax = Math.max(rMax, Math.hypot(x - cx, y - cy));
    }
  }
  return { x0, y0, x1, y1, cx, cy, rMax, halfDiagonal: Math.hypot((x1 - x0 + 1) / 2, (y1 - y0 + 1) / 2) };
}

/** True when every corner of the logo's bounding box is inside the safe circle of a size x size icon. */
export function boundingBoxInSafeZone(extent: LogoExtent, size: number): boolean {
  const radius = SAFE_RADIUS_RATIO * size;
  const centre = size / 2;
  return [
    [extent.x0, extent.y0],
    [extent.x1 + 1, extent.y0],
    [extent.x0, extent.y1 + 1],
    [extent.x1 + 1, extent.y1 + 1],
  ].every(([x, y]) => Math.hypot(x - centre, y - centre) <= radius);
}

/** Every channel's alpha is 255 (or there is no alpha channel). */
export function isOpaque({ data, channels }: RawImage): boolean {
  if (channels < 4) return true;
  for (let i = 3; i < data.length; i += 4) if (data[i] !== 255) return false;
  return true;
}

export const toHex = (rgb: Rgb) => `#${rgb.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
