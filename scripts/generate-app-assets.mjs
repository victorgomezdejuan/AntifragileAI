#!/usr/bin/env node
// Launcher icon, adaptive icon, splash and favicon generator (`release-build-config`, D5/D6).
//
// Renders the provisional AntifragileAI mark: an emerald rising convex curve (convexity /
// antifragility) with round caps, on the dark background, with no text and no gradients. It is
// geometric and deterministic (analytic anti-aliasing with a smoothstep on the distance to the
// curve, no randomness, no timestamps), so every run writes the same pixels. The colours must
// equal `colors.background` and `colors.primary` in `src/theme/tokens.ts`;
// `scripts/__tests__/release-config.test.ts` checks it and compares the output with
// `assets/images`. To change the mark, edit this file and regenerate: never edit the PNGs by hand.
//
// Usage: node scripts/generate-app-assets.mjs [--out <dir>]   (default: assets/images)
import { Buffer } from 'node:buffer';
import fs from 'node:fs';
import path from 'node:path';
import { crc32, deflateSync } from 'node:zlib';

// Pinned to `src/theme/tokens.ts` by the guard test.
const BACKGROUND = '#10141a';
const PRIMARY = '#4edea3';
const MONOCHROME = '#ffffff';

/** Curve sampling: polyline segments of the convex curve y = x^2 in the unit box. */
const SEGMENTS = 96;
const CURVE_EXPONENT = 2;

/**
 * Output files. `box` is the side of the mark (stroke included) as a fraction of the canvas,
 * centred; `stroke` is the stroke width as a fraction of the canvas.
 * - icon: opaque, mark about 60% of the width.
 * - android-icon-foreground / monochrome: transparent, mark inside the adaptive icon safe zone
 *   (central 66/108 circle; the curve ends sit at the box corners, so the box is kept within the
 *   square inscribed in that circle).
 * - splash-icon: transparent, mark only (the splash plugin scales it to `imageWidth`).
 * - favicon: opaque, 48 px.
 */
const OUTPUTS = [
  { file: 'icon.png', size: 1024, box: 0.6, stroke: 0.075, color: PRIMARY, opaque: true },
  {
    file: 'android-icon-foreground.png',
    size: 1024,
    box: 0.4,
    stroke: 0.05,
    color: PRIMARY,
    opaque: false,
  },
  {
    file: 'android-icon-monochrome.png',
    size: 1024,
    box: 0.4,
    stroke: 0.05,
    color: MONOCHROME,
    opaque: false,
  },
  { file: 'splash-icon.png', size: 1024, box: 0.7, stroke: 0.085, color: PRIMARY, opaque: false },
  { file: 'favicon.png', size: 48, box: 0.72, stroke: 0.12, color: PRIMARY, opaque: true },
];

function hexToRgb(hex) {
  const value = Number.parseInt(hex.slice(1), 16);
  return [(value >> 16) & 0xff, (value >> 8) & 0xff, value & 0xff];
}

function smoothstep(edge0, edge1, x) {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/** Curve vertices in pixel coordinates (y grows downwards): bottom-left to top-right. */
function curvePoints(size, box, stroke) {
  const halfStroke = (stroke * size) / 2;
  const side = box * size - stroke * size;
  const left = (size - side) / 2;
  const top = (size - side) / 2;
  const points = [];
  for (let i = 0; i <= SEGMENTS; i += 1) {
    const t = i / SEGMENTS;
    points.push([left + t * side, top + side - Math.pow(t, CURVE_EXPONENT) * side]);
  }
  return { points, halfStroke };
}

/** Distance from every pixel centre to the polyline, computed only inside each segment's bounds. */
function distanceField(size, points, reach) {
  const field = new Float64Array(size * size).fill(Number.POSITIVE_INFINITY);
  for (let s = 0; s < points.length - 1; s += 1) {
    const [ax, ay] = points[s];
    const [bx, by] = points[s + 1];
    const dx = bx - ax;
    const dy = by - ay;
    const lengthSq = dx * dx + dy * dy;
    const x0 = Math.max(0, Math.floor(Math.min(ax, bx) - reach));
    const x1 = Math.min(size - 1, Math.ceil(Math.max(ax, bx) + reach));
    const y0 = Math.max(0, Math.floor(Math.min(ay, by) - reach));
    const y1 = Math.min(size - 1, Math.ceil(Math.max(ay, by) + reach));
    for (let y = y0; y <= y1; y += 1) {
      const py = y + 0.5;
      for (let x = x0; x <= x1; x += 1) {
        const px = x + 0.5;
        const t = Math.min(1, Math.max(0, ((px - ax) * dx + (py - ay) * dy) / lengthSq));
        const ex = px - (ax + t * dx);
        const ey = py - (ay + t * dy);
        const distance = Math.sqrt(ex * ex + ey * ey);
        const index = y * size + x;
        if (distance < field[index]) field[index] = distance;
      }
    }
  }
  return field;
}

/** Raw PNG scanlines (filter byte 0 per row), RGB if opaque, RGBA otherwise. */
function renderScanlines({ size, box, stroke, color, opaque }) {
  const { points, halfStroke } = curvePoints(size, box, stroke);
  const field = distanceField(size, points, halfStroke + 1);
  const ink = hexToRgb(color);
  const paper = hexToRgb(BACKGROUND);
  const channels = opaque ? 3 : 4;
  const rowLength = 1 + size * channels;
  const raw = Buffer.alloc(rowLength * size);
  for (let y = 0; y < size; y += 1) {
    raw[y * rowLength] = 0;
    for (let x = 0; x < size; x += 1) {
      // Round caps come for free: the distance to the end segments is radial past the ends.
      const coverage = 1 - smoothstep(halfStroke - 0.5, halfStroke + 0.5, field[y * size + x]);
      const offset = y * rowLength + 1 + x * channels;
      if (opaque) {
        for (let c = 0; c < 3; c += 1) {
          raw[offset + c] = Math.round(paper[c] + (ink[c] - paper[c]) * coverage);
        }
      } else {
        raw[offset] = ink[0];
        raw[offset + 1] = ink[1];
        raw[offset + 2] = ink[2];
        raw[offset + 3] = Math.round(255 * coverage);
      }
    }
  }
  return raw;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const typeAndData = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(typeAndData) >>> 0);
  return Buffer.concat([length, typeAndData, crc]);
}

function encodePng(output) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(output.size, 0);
  header.writeUInt32BE(output.size, 4);
  header[8] = 8; // bit depth
  header[9] = output.opaque ? 2 : 6; // colour type: RGB or RGBA
  header[10] = 0; // compression
  header[11] = 0; // filter
  header[12] = 0; // no interlace
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(renderScanlines(output), { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function parseOutDir(argv) {
  const index = argv.indexOf('--out');
  if (index === -1) return path.resolve(import.meta.dirname, '..', 'assets', 'images');
  const value = argv[index + 1];
  if (!value) throw new Error('--out requires a directory');
  return path.resolve(value);
}

const outDir = parseOutDir(process.argv.slice(2));
fs.mkdirSync(outDir, { recursive: true });
for (const output of OUTPUTS) {
  fs.writeFileSync(path.join(outDir, output.file), encodePng(output));
}
console.log(`Wrote ${OUTPUTS.length} PNGs to ${outDir}`);
