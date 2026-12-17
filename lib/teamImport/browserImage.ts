import { boostContrast } from "./contrast";

/**
 * Screenshot preparation in the browser, in a canvas: nothing leaves the
 * device and nothing is kept. The spike's best preparation ("boost 2x"):
 * grey, twice the size, then the contrast boost that turns coloured name
 * bars black so their white names can be read.
 */

/** Image types every browser can decode in a canvas. */
const READABLE = new Set(["image/png", "image/jpeg", "image/webp", "image/gif", "image/bmp"]);

/** Most images at once. */
export const MAX_IMAGES = 3;
/** Big images are shrunk to this on the long side first (camera photos). */
export const MAX_SOURCE_SIDE = 3000;
/** Upscale for small phone screenshots: text roughly doubles in height. */
export const UPSCALE = 2;
/** The prepared image is never larger than this on the long side. */
export const MAX_PREPARED_SIDE = 4000;

export const HEIC_MESSAGE =
  "That's an iPhone HEIC photo, which this browser can't read. Take a screenshot instead (screenshots are PNG), or pick a PNG or JPEG.";
export const UNSUPPORTED_MESSAGE = "That file isn't an image this can read. Pick a PNG, JPEG or WebP screenshot.";

const isHeic = (file: Pick<File, "name" | "type">) =>
  /image\/hei[cf]/i.test(file.type) || /\.hei[cf]$/i.test(file.name);

/** A plain reason the file can't be read, or null when it can. */
export function checkImageFile(file: Pick<File, "name" | "type">): string | null {
  if (isHeic(file)) return HEIC_MESSAGE;
  if (READABLE.has(file.type.toLowerCase())) return null;
  // Some phones send no type: go by the name.
  if (file.type === "" && /\.(png|jpe?g|webp|gif|bmp)$/i.test(file.name)) return null;
  return UNSUPPORTED_MESSAGE;
}

/** The prepared size: shrink huge images to 3000, then 2x, at most 4000. */
export function preparedSize(width: number, height: number): { width: number; height: number; scale: number } {
  const long = Math.max(width, height);
  const shrink = Math.min(1, MAX_SOURCE_SIDE / long);
  const scale = shrink * Math.min(UPSCALE, MAX_PREPARED_SIDE / (long * shrink));
  return { width: Math.round(width * scale), height: Math.round(height * scale), scale };
}

/** Decodes a file to something a canvas can draw; frees it when done. */
async function decode(file: Blob): Promise<{ image: CanvasImageSource; width: number; height: number; free: () => void }> {
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(file);
      return { image: bitmap, width: bitmap.width, height: bitmap.height, free: () => bitmap.close() };
    } catch {
      // Fall through to an <img> (older Safari with some types).
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = "async";
    img.src = url;
    await img.decode();
    return { image: img, width: img.naturalWidth, height: img.naturalHeight, free: () => img.removeAttribute("src") };
  } catch {
    throw new Error(UNSUPPORTED_MESSAGE);
  } finally {
    // Only needed while decoding.
    URL.revokeObjectURL(url);
  }
}

/** Grey (as sharp's greyscale), then the boost: in place, RGBA. */
export function boostRgba(data: Uint8ClampedArray): void {
  const gray = new Uint8Array(data.length / 4);
  for (let i = 0; i < gray.length; i++) {
    const o = i * 4;
    gray[i] = Math.round(0.2126 * data[o] + 0.7152 * data[o + 1] + 0.0722 * data[o + 2]);
  }
  const boosted = boostContrast(gray, 3);
  for (let i = 0; i < boosted.length; i++) {
    const o = i * 4;
    data[o] = data[o + 1] = data[o + 2] = boosted[i];
    data[o + 3] = 255;
  }
}

/** The prepared canvas for OCR. The caller drops it after reading. */
export async function prepareImage(file: File): Promise<{ canvas: HTMLCanvasElement; width: number; height: number }> {
  const problem = checkImageFile(file);
  if (problem) throw new Error(problem);

  const decoded = await decode(file);
  try {
    const { width, height } = preparedSize(decoded.width, decoded.height);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("This browser can't prepare images for reading.");
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(decoded.image, 0, 0, width, height);
    const pixels = ctx.getImageData(0, 0, width, height);
    boostRgba(pixels.data);
    ctx.putImageData(pixels, 0, 0);
    return { canvas, width, height };
  } finally {
    decoded.free();
  }
}
