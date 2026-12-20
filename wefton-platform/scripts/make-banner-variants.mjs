// One-off: build WebP size variants of the homepage banners.
//
//   node scripts/make-banner-variants.mjs
//
// For each source in public/banners/ listed below, writes
// <name>-480.webp, <name>-960.webp and <name>-1600.webp next to it.
// src/lib/bannerLoader.ts picks the right one for each screen width.
//
// It also writes a 4:3 phone crop of each banner, <name>-m-480.webp,
// <name>-m-960.webp and <name>-m-1440.webp (WC-Issue-48). The full 32:9
// banner is only ~110px tall on a phone, so phones get a taller crop centred
// on the model. FOCUS_X is the model's horizontal centre (0 = left edge,
// 1 = right edge); check it when a banner is replaced.
// Re-run after replacing a banner, and commit the output.
import path from 'node:path';
import sharp from 'sharp';

const DIR = path.join(import.meta.dirname, '..', 'public', 'banners');
const SOURCES = ['hero-men-collection.jpg', 'hero-women-collection2.jpg', 'hero-men-collection2.jpg'];
const WIDTHS = [480, 960, 1600];

const FOCUS_X = {
  'hero-men-collection.jpg': 0.62,
  'hero-women-collection2.jpg': 0.64,
  'hero-men-collection2.jpg': 0.5,
};
const MOBILE_RATIO = 4 / 3;
const MOBILE_WIDTHS = [480, 960, 1440];

for (const file of SOURCES) {
  const base = file.replace(/\.[^.]+$/, '');
  const src = path.join(DIR, file);
  for (const width of WIDTHS) {
    const out = path.join(DIR, `${base}-${width}.webp`);
    const info = await sharp(src)
      .resize({ width, withoutEnlargement: true })
      .webp({ quality: 78 })
      .toFile(out);
    console.log(`${path.basename(out)}  ${info.width}x${info.height}  ${(info.size / 1024).toFixed(0)} KB`);
  }

  const { width: W, height: H } = await sharp(src).metadata();
  const cropW = Math.min(W, Math.round(H * MOBILE_RATIO));
  const centre = Math.round(W * (FOCUS_X[file] ?? 0.5));
  const left = Math.max(0, Math.min(W - cropW, centre - Math.round(cropW / 2)));
  for (const width of MOBILE_WIDTHS) {
    const out = path.join(DIR, `${base}-m-${width}.webp`);
    const info = await sharp(src)
      .extract({ left, top: 0, width: cropW, height: H })
      .resize({ width, withoutEnlargement: true })
      .webp({ quality: 78 })
      .toFile(out);
    console.log(`${path.basename(out)}  ${info.width}x${info.height}  ${(info.size / 1024).toFixed(0)} KB`);
  }
}
