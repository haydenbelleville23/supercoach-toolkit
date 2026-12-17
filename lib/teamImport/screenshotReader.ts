import { prepareImage } from "./browserImage";
import { browserOcrOptions, createOcr, type OcrProgress } from "./ocr";
import type { TextSource } from "./types";

/**
 * Reads 1 to 3 screenshots in the browser. Loaded only by a dynamic
 * import when the Screenshots tab is first used: it pulls in Tesseract.js,
 * which then loads its worker, engine and language data from this site's
 * /ocr/ folder. Images are prepared in a canvas, read, and dropped; nothing
 * is uploaded, stored or logged.
 */

export type ReaderStage =
  | { kind: "loading"; progress: number }
  | { kind: "reading"; image: number; of: number; progress: number };

export interface ScreenshotReader {
  read(files: File[]): Promise<TextSource[]>;
  /** Stops at once: the worker is terminated and read() rejects. */
  cancel(): void;
}

export class ReadCancelled extends Error {
  constructor() {
    super("Reading was cancelled.");
  }
}

export function createScreenshotReader(onStage: (stage: ReaderStage) => void): ScreenshotReader {
  let cancelled = false;
  let current: { image: number; of: number } | null = null;
  let ocr: Awaited<ReturnType<typeof createOcr>> | null = null;
  let starting: ReturnType<typeof createOcr> | null = null;
  // Rejects when cancelled, so no await is left waiting on a stopped worker.
  let rejectCancel: (error: Error) => void = () => {};
  const whenCancelled = new Promise<never>((_, reject) => (rejectCancel = reject));
  whenCancelled.catch(() => {});
  const orCancel = <T>(work: Promise<T>) => Promise.race([work, whenCancelled]);

  const onProgress = ({ status, progress }: OcrProgress) => {
    if (cancelled) return;
    if (current && status === "recognizing text") onStage({ kind: "reading", ...current, progress });
    else if (!current) onStage({ kind: "loading", progress: status.startsWith("loading") ? progress : 0 });
  };

  const stopIfCancelled = () => {
    if (cancelled) throw new ReadCancelled();
  };

  return {
    async read(files) {
      onStage({ kind: "loading", progress: 0 });
      starting ??= createOcr({ ...browserOcrOptions(window.location.origin), cache: true, onProgress });
      ocr = await orCancel(starting);
      stopIfCancelled();

      const sources: TextSource[] = [];
      for (const [index, file] of files.entries()) {
        current = { image: index + 1, of: files.length };
        onStage({ kind: "reading", ...current, progress: 0 });
        const { canvas, width, height } = await orCancel(prepareImage(file));
        stopIfCancelled();
        try {
          sources.push(await orCancel(ocr.read(canvas, { width, height }, `Screenshot ${index + 1}`)));
        } finally {
          // Free the pixels now rather than at garbage collection.
          canvas.width = canvas.height = 0;
        }
        stopIfCancelled();
      }
      current = null;
      return sources;
    },
    cancel() {
      if (cancelled) return;
      cancelled = true;
      rejectCancel(new ReadCancelled());
      const stop = (o: Awaited<ReturnType<typeof createOcr>>) => void o.terminate().catch(() => {});
      if (ocr) stop(ocr);
      else starting?.then(stop, () => {});
    },
  };
}
