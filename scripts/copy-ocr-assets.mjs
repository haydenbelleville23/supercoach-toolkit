/**
 * Copies the OCR engine, its worker and the English language data from
 * node_modules into public/ocr/, so Import team reads screenshots with
 * files served from this site only (never a CDN). Runs after npm install
 * and before every build; public/ocr/ is gitignored.
 *
 *   node scripts/copy-ocr-assets.mjs
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, "public", "ocr");

/** [source under node_modules, name in public/ocr]. */
export const OCR_ASSETS = [
  ["tesseract.js/dist/worker.min.js", "worker.min.js"],
  // The worker picks one of these for the browser (relaxed SIMD, SIMD, or neither).
  ["tesseract.js-core/tesseract-core-relaxedsimd-lstm.wasm.js", "tesseract-core-relaxedsimd-lstm.wasm.js"],
  ["tesseract.js-core/tesseract-core-simd-lstm.wasm.js", "tesseract-core-simd-lstm.wasm.js"],
  ["tesseract.js-core/tesseract-core-lstm.wasm.js", "tesseract-core-lstm.wasm.js"],
  ["@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz", "eng.traineddata.gz"],
];

mkdirSync(out, { recursive: true });
let bytes = 0;
for (const [from, to] of OCR_ASSETS) {
  const source = join(root, "node_modules", from);
  if (!existsSync(source)) {
    throw new Error(`OCR asset missing: node_modules/${from}. Run npm install.`);
  }
  copyFileSync(source, join(out, to));
  bytes += statSync(source).size;
}
const version = JSON.parse(readFileSync(join(root, "node_modules/tesseract.js/package.json"), "utf8")).version;
console.log(`OCR assets: ${OCR_ASSETS.length} files (${(bytes / 1024 / 1024).toFixed(1)} MB) copied to public/ocr/ (tesseract.js ${version}).`);
