/**
 * Image preparation for OCR: makes text dark on white whatever its colour.
 * SuperCoach tiles put light names on coloured bars and dark prices on
 * white; Tesseract skips the first. Each pixel becomes how far it is from
 * its blurred surroundings (text stands out either way), inverted.
 *
 * Plain arrays only, so it runs in Node and in the browser (from a canvas).
 */

/** Box blur of a one-channel image, three passes (close to a Gaussian). */
export function blurGray(gray: Uint8Array, width: number, height: number, radius: number): Uint8Array {
  const src = Float32Array.from(gray);
  const tmp = new Float32Array(src.length);
  const r = Math.max(1, Math.round(radius));
  for (let pass = 0; pass < 3; pass++) {
    // Horizontal, then vertical, with running sums.
    for (let y = 0; y < height; y++) {
      let sum = 0;
      const row = y * width;
      for (let x = -r; x <= r; x++) sum += src[row + Math.min(width - 1, Math.max(0, x))];
      for (let x = 0; x < width; x++) {
        tmp[row + x] = sum / (2 * r + 1);
        sum += src[row + Math.min(width - 1, x + r + 1)] - src[row + Math.max(0, x - r)];
      }
    }
    for (let x = 0; x < width; x++) {
      let sum = 0;
      for (let y = -r; y <= r; y++) sum += tmp[Math.min(height - 1, Math.max(0, y)) * width + x];
      for (let y = 0; y < height; y++) {
        src[y * width + x] = sum / (2 * r + 1);
        sum += tmp[Math.min(height - 1, y + r + 1) * width + x] - tmp[Math.max(0, y - r) * width + x];
      }
    }
  }
  return Uint8Array.from(src, (v) => Math.round(v));
}

/**
 * 255 - |gray - blur(gray)| x gain: dark text on white. radius is about
 * the height of a line of text in pixels.
 */
export function localContrast(gray: Uint8Array, width: number, height: number, radius: number, gain = 3): Uint8Array {
  const blurred = blurGray(gray, width, height, radius);
  const out = new Uint8Array(gray.length);
  for (let i = 0; i < gray.length; i++) out[i] = 255 - Math.min(255, Math.abs(gray[i] - blurred[i]) * gain);
  return out;
}

/**
 * Darkens everything but near-white: coloured name bars go black with
 * their light text left white, and dark text on white stays as it is.
 * Tesseract reads both; on a mid-grey bar it reads neither.
 */
export function boostContrast(gray: Uint8Array, gain = 3): Uint8Array {
  return Uint8Array.from(gray, (v) => 255 - Math.min(255, (255 - v) * gain));
}
