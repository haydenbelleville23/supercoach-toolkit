import type { Box, TextSource } from "./types";

/**
 * OCR with Tesseract.js, on this device only: no upload, no external API.
 * Tesseract.js is loaded on first use (a dynamic import), so nothing pulls
 * it into a page's bundle. The worker, engine and language data are given
 * as local paths (Node) or this site's own /ocr/ files (browser; copied
 * there by scripts/copy-ocr-assets.mjs). Tesseract.js's own defaults point
 * at a CDN, so every location is always set here, never left to default.
 */

/** Where the browser loads the OCR files from: this site, never a CDN. */
export const OCR_PUBLIC_PATH = "/ocr";

/** Browser options: every file from this site's /ocr/ folder. */
export function browserOcrOptions(origin: string): Required<Pick<OcrOptions, "langPath" | "workerPath" | "corePath">> {
  const base = new URL(`${OCR_PUBLIC_PATH}/`, origin).href;
  return { langPath: base.replace(/\/$/, ""), workerPath: `${base}worker.min.js`, corePath: base };
}

export interface OcrProgress {
  status: string;
  /** 0 to 1. */
  progress: number;
}

export interface OcrOptions {
  /** Folder (Node) or URL (browser) holding eng.traineddata(.gz). */
  langPath: string;
  /** Tesseract.js worker and core locations, for the browser (same site). */
  workerPath?: string;
  corePath?: string;
  /** Tesseract page layout: "11" sparse text (default), "3" automatic, "12" sparse with orientation. */
  pageMode?: "3" | "11" | "12";
  /** Loading and reading progress. */
  onProgress?: (progress: OcrProgress) => void;
  /** Keep the language data in the browser's storage after the first load. */
  cache?: boolean;
}

interface TesseractWord {
  text: string;
  bbox: Box;
}
interface TesseractLine {
  words: TesseractWord[];
}

type Image = string | Uint8Array | ArrayBuffer | Blob | HTMLCanvasElement | HTMLImageElement;

/** One worker for several images (loading it is the slow part). */
export async function createOcr(options: OcrOptions) {
  const { createWorker, OEM } = await import("tesseract.js");
  const worker = await createWorker("eng", OEM.LSTM_ONLY, {
    langPath: options.langPath,
    gzip: true,
    cacheMethod: options.cache ? "write" : "none",
    // Load the worker from its own URL (this site), not a blob copy.
    workerBlobURL: false,
    ...(options.workerPath ? { workerPath: options.workerPath } : {}),
    ...(options.corePath ? { corePath: options.corePath } : {}),
    ...(options.onProgress
      ? { logger: (m: { status: string; progress: number }) => options.onProgress!({ status: m.status, progress: m.progress }) }
      : {}),
  });
  // Sparse text: tiles scattered over the image, not paragraphs.
  await worker.setParameters({ tessedit_pageseg_mode: (options.pageMode ?? "11") as never, preserve_interword_spaces: "1" });

  return {
    async read(image: Image, size?: { width: number; height: number }, label?: string): Promise<TextSource> {
      const { data } = await worker.recognize(image as never, {}, { blocks: true, text: false });
      const lines: TesseractLine[] = (data.blocks ?? []).flatMap((b) => b.paragraphs.flatMap((p) => p.lines as unknown as TesseractLine[]));
      return {
        label,
        imageWidth: size?.width,
        imageHeight: size?.height,
        lines: lines.map((line) => ({
          words: line.words.filter((w) => w.text.trim()).map((w) => ({ text: w.text, box: w.bbox })),
        })),
      };
    },
    terminate: () => worker.terminate(),
  };
}
