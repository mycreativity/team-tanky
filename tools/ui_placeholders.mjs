// Placeholder pictures for the buy buttons (polish task 17): assets/ui/tank_light.png (a wheeled
// light tank) and assets/ui/tank_heavy.png (a tracked heavy), 160 x 80 px side views in the light
// ink colour on transparency. Task 16 replaces them with crops of its check renders of the new
// tank models; to go back to the placeholders, run `node tools/ui_placeholders.mjs`.
// No dependencies: shapes are drawn as filled primitives, 4 x 4 supersampled, into a PNG with the
// tests' tiny writer.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { writePng } from '../tests/helpers/png_node.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const W = 160, H = 80, SS = 4;
const INK = [244, 239, 226]; // style.css --ink
const SHADE = [92, 84, 72]; // the wheels' hubs and the track's inner band

const rect = (x0, y0, x1, y1, r = 0) => (x, y) => {
  const dx = Math.max(x0 + r - x, 0, x - (x1 - r)), dy = Math.max(y0 + r - y, 0, y - (y1 - r));
  return dx * dx + dy * dy <= r * r;
};
const circle = (cx, cy, r) => (x, y) => (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
const poly = (pts) => (x, y) => { // even-odd fill
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
};

/** Layers [{shape, color}] painted in order into an RGBA picture. */
function draw(layers) {
  const px = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let r = 0, g = 0, b = 0, a = 0;
    for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++) {
      const u = x + (sx + 0.5) / SS, v = y + (sy + 0.5) / SS;
      let c = null;
      for (const l of layers) if (l.shape(u, v)) c = l.color;
      if (c) { r += c[0]; g += c[1]; b += c[2]; a++; }
    }
    const o = (y * W + x) * 4;
    if (a) { px[o] = r / a; px[o + 1] = g / a; px[o + 2] = b / a; px[o + 3] = (255 * a) / (SS * SS); }
  }
  return writePng(W, H, px).bytes;
}

const light = draw([
  { shape: poly([[22, 50], [30, 38], [128, 38], [140, 46], [136, 56], [26, 56]]), color: INK }, // hull
  { shape: rect(58, 26, 100, 40, 5), color: INK }, // turret
  { shape: rect(98, 30, 150, 34, 1.5), color: INK }, // barrel
  ...[38, 64, 92, 118].flatMap((cx) => [
    { shape: circle(cx, 60, 10), color: INK }, // wheels
    { shape: circle(cx, 60, 4), color: SHADE },
  ]),
]);

const heavy = draw([
  { shape: rect(12, 46, 140, 72, 13), color: INK }, // track
  { shape: rect(18, 52, 134, 66, 7), color: SHADE },
  ...[30, 50, 70, 90, 110, 124].map((cx) => ({ shape: circle(cx, 59, 6), color: INK })), // road wheels
  { shape: poly([[10, 46], [22, 30], [134, 30], [146, 40], [142, 48], [12, 48]]), color: INK }, // hull
  { shape: poly([[44, 30], [52, 14], [100, 14], [110, 22], [108, 30]]), color: INK }, // turret
  { shape: rect(104, 17, 158, 23, 2), color: INK }, // barrel
  { shape: rect(150, 15, 158, 25, 1.5), color: INK }, // muzzle brake
]);

const dir = path.join(ROOT, 'assets', 'ui');
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(dir, 'tank_light.png'), light);
fs.writeFileSync(path.join(dir, 'tank_heavy.png'), heavy);
console.log(`wrote ${path.relative(ROOT, dir)}/tank_light.png and tank_heavy.png (${W} x ${H})`);
