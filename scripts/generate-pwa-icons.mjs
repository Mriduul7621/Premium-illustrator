#!/usr/bin/env node
/**
 * Generate every PremiumPulse PNG app icon from the prototype mark
 * (Mahadi 2027-01-01): cream calculator glyph on the olive tile —
 * the same artwork as public/icon.svg and the fixed top nav.
 *
 * Why a build-time generator: PNGs are binary and cannot be pushed
 * through the GitHub connector, so the committed PNGs would keep
 * showing the retired shield/pulse artwork. `npm run build` runs
 * this first (prebuild), so Vercel, CI and the Android workflows
 * always ship the calculator icon:
 *   public/icons/favicon-32.png / favicon-48.png   browser fallback
 *   public/icons/apple-touch-icon.png (180)        iOS home screen
 *   public/icons/icon-192.png / icon-512.png       PWA install
 *   public/icons/maskable-512.png                  PWA maskable
 *   public/premium-pulse-app-icon.png (512)        Android workflow
 *                                                  launcher source
 *
 * No dependencies: shapes are rasterised with 4x supersampling and
 * encoded with Node's zlib. Geometry mirrors public/icon.svg
 * (512 viewBox) — keep the two in sync.
 */
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OLIVE = [0x97, 0x8c, 0x21, 255]; // #978C21 brand olive
const CREAM = [0xf7, 0xf2, 0xe9, 255]; // #F7F2E9 canvas cream
const CLEAR = [0, 0, 0, 0];

/** Point-in-rounded-rect test, 512-space coordinates. */
function inRoundedRect(x, y, rx, ry, w, h, r) {
  if (x < rx || x > rx + w || y < ry || y > ry + h) return false;
  const cx = Math.min(Math.max(x, rx + r), rx + w - r);
  const cy = Math.min(Math.max(y, ry + r), ry + h - r);
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
}

/** Calculator glyph (outline + display bar + 3x2 keys), 512 space. */
function inGlyph(x, y) {
  // Outline: outer rounded rect minus inner rounded rect
  // (SVG: rect 168,120 176x272 rx28, stroke-width 26).
  if (
    inRoundedRect(x, y, 155, 107, 202, 298, 41) &&
    !inRoundedRect(x, y, 181, 133, 150, 246, 15)
  ) {
    return true;
  }
  // Display bar.
  if (inRoundedRect(x, y, 208, 166, 96, 24, 12)) return true;
  // Keys.
  for (const cy of [244, 304]) {
    for (const cx of [216, 256, 296]) {
      if ((x - cx) ** 2 + (y - cy) ** 2 <= 13 * 13) return true;
    }
  }
  return false;
}

/**
 * Colour at a 512-space point.
 * variant: 'tile' rounded olive tile, transparent corners;
 *          'bleed' full-bleed olive (launcher/iOS masks corners);
 *          'maskable' full-bleed, glyph inside the safe zone.
 */
function colourAt(x, y, variant) {
  if (variant === 'tile' && !inRoundedRect(x, y, 0, 0, 512, 512, 128)) {
    return CLEAR;
  }
  let gx = x;
  let gy = y;
  if (variant === 'maskable') {
    // Shrink the glyph to ~82% around the centre (safe zone).
    gx = 256 + (x - 256) / 0.82;
    gy = 256 + (y - 256) / 0.82;
  }
  return inGlyph(gx, gy) ? CREAM : OLIVE;
}

function render(px, variant) {
  const SS = 4; // supersampling factor for antialiasing
  const rgba = Buffer.alloc(px * px * 4);
  for (let j = 0; j < px; j++) {
    for (let i = 0; i < px; i++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sj = 0; sj < SS; sj++) {
        for (let si = 0; si < SS; si++) {
          const x = ((i + (si + 0.5) / SS) / px) * 512;
          const y = ((j + (sj + 0.5) / SS) / px) * 512;
          const [cr, cg, cb, ca] = colourAt(x, y, variant);
          // Premultiply so transparent corners don't darken edges.
          r += (cr * ca) / 255;
          g += (cg * ca) / 255;
          b += (cb * ca) / 255;
          a += ca;
        }
      }
      const n = SS * SS;
      const alpha = a / n;
      const o = (j * px + i) * 4;
      if (alpha > 0) {
        rgba[o] = Math.round((r / n / alpha) * 255);
        rgba[o + 1] = Math.round((g / n / alpha) * 255);
        rgba[o + 2] = Math.round((b / n / alpha) * 255);
      }
      rgba[o + 3] = Math.round(alpha);
    }
  }
  return encodePng(px, px, rgba);
}

/* --- Minimal PNG encoder (RGBA, filter 0, zlib) --- */
const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const byte of buf) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
function encodePng(width, height, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // colour type RGBA
  const raw = Buffer.alloc(height * (1 + width * 4));
  for (let j = 0; j < height; j++) {
    raw[j * (1 + width * 4)] = 0; // filter: none
    rgba.copy(raw, j * (1 + width * 4) + 1, j * width * 4, (j + 1) * width * 4);
  }
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const OUTPUTS = [
  ['public/icons/favicon-32.png', 32, 'tile'],
  ['public/icons/favicon-48.png', 48, 'tile'],
  ['public/icons/apple-touch-icon.png', 180, 'bleed'],
  ['public/icons/icon-192.png', 192, 'tile'],
  ['public/icons/icon-512.png', 512, 'tile'],
  ['public/icons/maskable-512.png', 512, 'maskable'],
  // Android debug-APK workflow reads this as its launcher source;
  // regenerating it here replaces the retired 11.6 MB artwork.
  ['public/premium-pulse-app-icon.png', 512, 'bleed'],
];

for (const [rel, px, variant] of OUTPUTS) {
  const out = path.join(ROOT, rel);
  mkdirSync(path.dirname(out), { recursive: true });
  writeFileSync(out, render(px, variant));
  console.log(`icon: ${rel} (${px}x${px}, ${variant})`);
}
