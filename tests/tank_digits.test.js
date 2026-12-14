// The digit atlas of the unit numbers (Task 9; two-digit tactical numbers with 5 px strokes since #111; tools/blender/kit/paint_mask.py bake_digits, written
// by the tanks.py build): assets/models/units/_shared/digits_lod1.png, 256 x 32, 8-bit greyscale (one channel),
// ten stencil digits 0-9 left to right, each in a cell 25.6 px wide (the shader samples at
// (digit + fract(u)) / 10), white ink on black, upright as an image (the shader's texture is
// flipped on upload, so the plate's v = 0, its bottom edge, reads the image's bottom row).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import zlib from 'node:zlib';

const W = 256, H = 32;

/** The atlas as {width, height, colour, depth, grey (rows from the top)}; filters 0-4 undone. */
function readGrey(file = 'digits_lod1.png') {
  const b = readFileSync(new URL(`../assets/models/units/_shared/${file}`, import.meta.url));
  assert.deepEqual([...b.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  let o = 8, ihdr = null;
  const idat = [];
  while (o < b.length) {
    const len = b.readUInt32BE(o), type = b.toString('latin1', o + 4, o + 8), data = b.subarray(o + 8, o + 8 + len);
    if (type === 'IHDR') ihdr = { width: data.readUInt32BE(0), height: data.readUInt32BE(4), depth: data[8], colour: data[9] };
    if (type === 'IDAT') idat.push(data);
    o += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const { width, height } = ihdr;
  const grey = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    const f = raw[y * (width + 1)];
    for (let x = 0; x < width; x++) {
      const v = raw[y * (width + 1) + 1 + x];
      const a = x ? grey[y * width + x - 1] : 0, up = y ? grey[(y - 1) * width + x] : 0, c = x && y ? grey[(y - 1) * width + x - 1] : 0;
      const p = a + up - c, pa = Math.abs(p - a), pb = Math.abs(p - up), pc = Math.abs(p - c);
      const pred = [0, a, up, (a + up) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? up : c][f];
      grey[y * width + x] = (v + pred) & 255;
    }
  }
  return { ...ihdr, grey };
}

const cellOf = (x) => Math.floor(x / (W / 10));

test('digits: digits_lod1.png is 256 x 32, 8-bit greyscale', () => {
  const img = readGrey();
  assert.equal(img.width, W);
  assert.equal(img.height, H);
  assert.equal(img.depth, 8);
  assert.equal(img.colour, 0, 'greyscale, one channel');
});

test('digits: ten glyphs, each inked inside its own cell with clear margins, no two alike', () => {
  const { grey } = readGrey();
  const ink = Array.from({ length: 10 }, () => new Float64Array(W / 10 * H | 0));
  const counts = new Array(10).fill(0);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const v = grey[y * W + x];
    const cell = cellOf(x + 0.5), left = cell * W / 10, right = (cell + 1) * W / 10;
    if (x < left + 3 || x + 1 > right - 3 || y < 2 || y >= H - 2) assert.equal(v, 0, `margin texel (${x}, ${y}) is empty`);
    if (v > 127) counts[cell]++;
  }
  for (let d = 0; d < 10; d++) assert.ok(counts[d] >= 60 && counts[d] <= 360, `digit ${d}: ${counts[d]} inked texels`);
  // no two glyphs alike: compare each cell's 25 columns (integer part of the cell) pixel by pixel
  const glyph = (d) => { const x0 = Math.ceil(d * W / 10); const out = []; for (let y = 0; y < H; y++) for (let x = 0; x < 25; x++) out.push(grey[y * W + x0 + x] > 127 ? 1 : 0); return out; };
  for (let a = 0; a < 10; a++) for (let b = a + 1; b < 10; b++) {
    const ga = glyph(a), gb = glyph(b);
    const diff = ga.reduce((n, v, i) => n + (v !== gb[i]), 0);
    assert.ok(diff >= 25, `digits ${a} and ${b} differ in ${diff} texels`);
  }
});

test('digits: upright: the 7 is inked across its top, not its bottom; the 1 stands on a foot', () => {
  const { grey } = readGrey();
  const row = (d, y) => { let n = 0; for (let x = Math.ceil(d * W / 10); x < Math.floor((d + 1) * W / 10); x++) if (grey[y * W + x] > 127) n++; return n; };
  const widest = (d, ys) => Math.max(...ys.map((y) => row(d, y)));
  assert.ok(widest(7, [3, 4, 5, 6]) >= 10, 'the 7 has its bar on top');
  assert.ok(widest(7, [25, 26, 27, 28]) <= 6, 'and a narrow foot');
  assert.ok(widest(1, [25, 26, 27, 28]) >= 8, 'the 1 has a foot');
});

// #196: the hub screens' atlas, assets/models/units/_shared/digits_lod0.png (bake_digits with scale 4): the same layout four times
// larger, so the stencil number stays sharp on a tank about 800 px wide. Each 4 x 4 block averages to about the
// match atlas' texel (the same glyphs, finer), and the margins (3 px, now 12) stay empty.
test('digits: digits_lod0.png is the same atlas at 1024 x 128, 8-bit greyscale', () => {
  const S = 4;
  const hub = readGrey('digits_lod0.png'), base = readGrey();
  assert.equal(hub.width, W * S);
  assert.equal(hub.height, H * S);
  assert.equal(hub.depth, 8);
  assert.equal(hub.colour, 0, 'greyscale, one channel');
  let far = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let sum = 0;
    for (let dy = 0; dy < S; dy++) for (let dx = 0; dx < S; dx++) sum += hub.grey[(y * S + dy) * W * S + x * S + dx];
    if (Math.abs(sum / (S * S) - base.grey[y * W + x]) > 64) far++;
  }
  assert.ok(far <= 0.02 * W * H, `${far} texels differ from the match atlas by more than a quarter`);
  for (let y = 0; y < H * S; y++) for (let x = 0; x < W * S; x++) {
    const cell = Math.floor((x + 0.5) / (W * S / 10)), left = cell * W * S / 10, right = (cell + 1) * W * S / 10;
    if (x < left + 3 * S || x + 1 > right - 3 * S) assert.equal(hub.grey[y * W * S + x], 0, `margin texel (${x}, ${y}) is empty`);
  }
});
