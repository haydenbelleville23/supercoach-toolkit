import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { describe, expect, it, vi } from "vitest";

/**
 * Import team's privacy and bundle rules:
 * - no page loads the OCR code at load: pages reach the dialog, the
 *   screenshot reader, the OCR wrapper and tesseract.js only through
 *   dynamic imports;
 * - the OCR worker, engine and language data always come from this site's
 *   /ocr/ folder, never Tesseract.js's CDN defaults or any other host.
 */

const ROOT = path.resolve(__dirname, "../..");
const read = (file: string) => readFileSync(file, "utf8");

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : /\.(ts|tsx|mjs|js)$/.test(name) ? [full] : [];
  });
}

/** Static (non-type, non-dynamic) imports and re-exports of a file. */
function staticImports(source: string): string[] {
  const specs: string[] = [];
  const re = /^\s*(?:import|export)\s+(?!type\b)(?:[^"';]*?\s+from\s+)?["']([^"']+)["']/gm;
  for (const m of source.matchAll(re)) specs.push(m[1]);
  return specs;
}

function resolve(spec: string, from: string): string | null {
  const base = spec.startsWith("@/") ? path.join(ROOT, spec.slice(2)) : spec.startsWith(".") ? path.resolve(path.dirname(from), spec) : null;
  if (!base) return null;
  for (const candidate of [base, `${base}.ts`, `${base}.tsx`, path.join(base, "index.ts"), path.join(base, "index.tsx")]) {
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
  }
  return null;
}

/** Every file a page or layout reaches through static imports, plus the packages they name. */
function staticGraph(entries: string[]) {
  const files = new Set<string>();
  const packages = new Set<string>();
  const queue = [...entries];
  while (queue.length) {
    const file = queue.pop()!;
    if (files.has(file)) continue;
    files.add(file);
    if (!/\.(ts|tsx)$/.test(file)) continue;
    for (const spec of staticImports(read(file))) {
      const target = resolve(spec, file);
      if (target) queue.push(target);
      else if (!spec.startsWith(".") && !spec.startsWith("@/")) packages.add(spec);
    }
  }
  return { files, packages };
}

const rel = (file: string) => path.relative(ROOT, file).replace(/\\/g, "/");

describe("Import team: OCR is never in a page's bundle", () => {
  const entries = walk(path.join(ROOT, "app")).filter((f) => /(page|layout)\.tsx?$/.test(f));
  const { files, packages } = staticGraph(entries);
  const reached = new Set([...files].map(rel));

  it("finds the pages (the check itself works)", () => {
    expect(entries.length).toBeGreaterThan(5);
    expect(reached).toContain("components/planner/MyTeamTool.tsx");
  });

  it("no page statically reaches the dialog, the reader, the OCR wrapper or tesseract.js", () => {
    for (const file of [
      "components/planner/teamImport/ImportTeamDialog.tsx",
      "lib/teamImport/runImport.ts",
      "lib/teamImport/screenshotReader.ts",
      "lib/teamImport/ocr.ts",
    ]) {
      expect(reached, file).not.toContain(file);
    }
    expect([...packages].filter((p) => p.startsWith("tesseract.js") || p.startsWith("@tesseract.js-data"))).toEqual([]);
  });

  it("My Team opens the dialog through next/dynamic, and the dialog loads the reader with import()", () => {
    expect(read(path.join(ROOT, "components/planner/MyTeamTool.tsx"))).toMatch(
      /dynamic\(\(\) => import\("\.\/teamImport\/ImportTeamDialog"\)/,
    );
    const runImport = read(path.join(ROOT, "lib/teamImport/runImport.ts"));
    expect(runImport).toMatch(/import\("\.\/screenshotReader"\)/);
    expect(staticImports(runImport)).not.toContain("./screenshotReader");
    expect(read(path.join(ROOT, "lib/teamImport/ocr.ts"))).toMatch(/await import\("tesseract\.js"\)/);
  });

  it("only the OCR wrapper names tesseract.js, and only in a dynamic import", () => {
    const sources = ["app", "components", "lib"].flatMap((d) => walk(path.join(ROOT, d)));
    const naming = sources.filter((f) => /["']tesseract\.js["']/.test(read(f))).map(rel);
    expect(naming).toEqual(["lib/teamImport/ocr.ts"]);
    expect(staticImports(read(path.join(ROOT, "lib/teamImport/ocr.ts")))).not.toContain("tesseract.js");
  });
});

describe("Import team: no external host", () => {
  it("the import code names no http(s) host", () => {
    const files = [...walk(path.join(ROOT, "lib/teamImport")), ...walk(path.join(ROOT, "components/planner/teamImport"))];
    for (const file of files) {
      expect(read(file), rel(file)).not.toMatch(/https?:\/\/|jsdelivr|unpkg|cdnjs/i);
    }
  });

  it("the browser OCR options point every file at this site's /ocr/ folder", async () => {
    const { browserOcrOptions } = await import("@/lib/teamImport/ocr");
    const options = browserOcrOptions("https://footynomics.example");
    expect(options).toEqual({
      langPath: "https://footynomics.example/ocr",
      workerPath: "https://footynomics.example/ocr/worker.min.js",
      corePath: "https://footynomics.example/ocr/",
    });
  });

  it("createOcr always sets the worker, engine and language paths (Tesseract.js's defaults are a CDN)", async () => {
    vi.resetModules();
    const createWorker = vi.fn(async () => ({ setParameters: vi.fn(), recognize: vi.fn(), terminate: vi.fn() }));
    vi.doMock("tesseract.js", () => ({ createWorker, OEM: { LSTM_ONLY: 1 } }));
    const { browserOcrOptions, createOcr } = await import("@/lib/teamImport/ocr");
    await createOcr({ ...browserOcrOptions("http://localhost:3000"), cache: true });
    const [, , options] = createWorker.mock.calls[0] as unknown as [string, number, Record<string, unknown>];
    expect(options).toMatchObject({
      langPath: "http://localhost:3000/ocr",
      workerPath: "http://localhost:3000/ocr/worker.min.js",
      corePath: "http://localhost:3000/ocr/",
      workerBlobURL: false,
    });
    for (const key of ["langPath", "workerPath", "corePath"]) {
      expect(new URL(String(options[key])).origin).toBe("http://localhost:3000");
    }
    vi.doUnmock("tesseract.js");
  });

  it("every file the OCR needs is copied into public/ocr/ from node_modules", () => {
    const script = read(path.join(ROOT, "scripts/copy-ocr-assets.mjs"));
    const pairs = [...script.matchAll(/\["([^"]+)", "([^"]+)"\]/g)].map((m) => [m[1], m[2]]);
    const names = pairs.map(([, to]) => to);
    expect(names).toEqual(
      expect.arrayContaining(["worker.min.js", "tesseract-core-simd-lstm.wasm.js", "tesseract-core-lstm.wasm.js", "eng.traineddata.gz"]),
    );
    for (const [from] of pairs) expect(existsSync(path.join(ROOT, "node_modules", from)), from).toBe(true);
    const pkg = JSON.parse(read(path.join(ROOT, "package.json")));
    expect(pkg.scripts.postinstall).toBe("node scripts/copy-ocr-assets.mjs");
    expect(pkg.scripts.prebuild).toBe("node scripts/copy-ocr-assets.mjs");
    expect(read(path.join(ROOT, ".gitignore"))).toMatch(/^\/public\/ocr\/$/m);
  });
});
