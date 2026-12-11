/**
 * Link-preview images (Open Graph and Twitter): 1200x630 JPEGs under 300 KB,
 * small enough for every app's preview (WhatsApp drops images over about
 * 300 KB). The full-resolution art stays for use on the pages.
 *
 *   node scripts/generate-share-images.mjs
 *
 * - public/share/footynomics-1200x630.jpg from the brand share image;
 * - public/share/rucks/{id}.jpg: each ruck card (896x1200, portrait)
 *   centred on the brand navy.
 *
 * Uses sharp, which Next.js already installs for image optimisation (no
 * extra dependency). Local files only. Re-run after changing the art, and
 * commit the output.
 */
import { mkdirSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

import sharp from "sharp";

const ROOT = process.cwd();
const OUT = path.join(ROOT, "public/share");
const WIDTH = 1200;
const HEIGHT = 630;
const MAX_BYTES = 300 * 1024;
const NAVY_DEEP = { r: 0x15, g: 0x1b, b: 0x24, alpha: 1 };

async function writeJpeg(pipeline, file) {
  // Highest quality that stays under the limit.
  for (const quality of [86, 80, 74, 68, 60]) {
    await pipeline.clone().jpeg({ quality, mozjpeg: true }).toFile(file);
    if (statSync(file).size <= MAX_BYTES) return { file, quality, bytes: statSync(file).size };
  }
  throw new Error(`${file} is still over ${MAX_BYTES} bytes at quality 60.`);
}

mkdirSync(path.join(OUT, "rucks"), { recursive: true });
const results = [];

results.push(
  await writeJpeg(
    sharp(path.join(ROOT, "public/brand/footynomics-social-share-1200x630.png")).resize(WIDTH, HEIGHT, { fit: "cover" }).flatten({ background: NAVY_DEEP }),
    path.join(OUT, "footynomics-1200x630.jpg"),
  ),
);

for (const name of readdirSync(path.join(ROOT, "public/rucks")).filter((n) => n.endsWith(".png")).sort()) {
  const id = name.replace(/\.png$/, "");
  const card = await sharp(path.join(ROOT, "public/rucks", name)).resize({ height: HEIGHT - 40 }).toBuffer();
  const pipeline = sharp({ create: { width: WIDTH, height: HEIGHT, channels: 4, background: NAVY_DEEP } })
    .composite([{ input: card, gravity: "center" }])
    .flatten({ background: NAVY_DEEP });
  results.push(await writeJpeg(pipeline, path.join(OUT, "rucks", `${id}.jpg`)));
}

for (const r of results) {
  console.log(`${path.relative(ROOT, r.file)}  ${Math.round(r.bytes / 1024)} KB (quality ${r.quality})`);
}
