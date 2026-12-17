import type { Box, TextSource } from "./types";

/**
 * OCR with Tesseract.js, on this device only: no upload, no external API.
 * Tesseract.js is loaded on first use (a dynamic import), so nothing pulls
 * it into a page's bundle. The language data must be given as a local path
 * or a same-site URL (langPath); it is never fetched from a CDN here.
 *
 * Spike: no page imports this file yet.
 */

export interface OcrOptions {
  /** Folder (Node) or URL (browser) holding eng.traineddata(.gz). */
  langPath: string;
  /** Tesseract.js worker and core locations, for the browser (same site). */
  workerPath?: string;
  corePath?: string;
  /** Tesseract page layout: "11" sparse text (default), "3" automatic, "12" sparse with orientation. */
  pageMode?: "3" | "11" | "12";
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
    cacheMethod: "none",
    ...(options.workerPath ? { workerPath: options.workerPath } : {}),
    ...(options.corePath ? { corePath: options.corePath } : {}),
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
