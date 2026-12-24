// The players' logos (src/ui/logos.js, issue #111; the picker is #124): 24 emblems in a 6 x 4 atlas, a palette of logo
// colours that read on the green camo and on steel and stay off the selection, target and refused colours (also for
// colour-blind players), the defaults (side 0 the anchor in sky blue, side 1 the mountain peak in off-white), and the
// atlas itself (assets/models/units/_shared/emblems.png, tools/images/emblem_atlas.py).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import zlib from 'node:zlib';
import { EMBLEMS, EMBLEM_GRID, EMBLEM_CELL, EMBLEM_MARGIN, LOGO_COLOURS, DEFAULT_LOGOS, KEYLINE_DARK, KEYLINE_LIGHT, logoColour, resolveLogo } from '../src/ui/logos.js';
import { OPPONENT, OWN, SELECT_COLOR, TARGET_COLOR } from '../src/ui/sides.js';

const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const lin = (c) => { const s = c / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
const luminance = (h) => { const [r, g, b] = hex(h).map(lin); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const ratio = (a, b) => (Math.max(luminance(a), luminance(b)) + 0.05) / (Math.min(luminance(a), luminance(b)) + 0.05);
// Machado, Oliveira and Fernandes (2009), severity 1.0, on linear RGB (as tests/kit_tokens.test.js)
const CVD = {
  'full colour vision': null,
  protanopia: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
  deuteranopia: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]],
  tritanopia: [[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.3039]],
};
function lab(rgbLinear) {
  const [r, g, b] = rgbLinear.map((v) => Math.min(1, Math.max(0, v)));
  const x = (0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047, y = 0.2126 * r + 0.7152 * g + 0.0722 * b, z = (0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883;
  const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  return [116 * f(y) - 16, 500 * (f(x) - f(y)), 200 * (f(y) - f(z))];
}
const seen = (h, m) => { const l = hex(h).map(lin); return m ? m.map((row) => row[0] * l[0] + row[1] * l[1] + row[2] * l[2]) : l; };
const deltaE = (a, b, m) => { const p = lab(seen(a, m)), q = lab(seen(b, m)); return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); };
const REFUSED = '#e0503c';
const HAZARD = '#f5c400'; // style.css --accent: the primary action, never a team
// the island's ground under the marks (terrain_view.js GROUND_COLORS grass and earth) and the camo and steel under a logo
const GROUND = ['#737338', '#98794f'];
const UNDER = ['#59632f', '#5c4a33', '#262b20', '#5f6433', '#ad9a6b', '#3d4327', '#9a9d97', '#5b6131'];

test('logos: 24 distinct emblems in a 6 x 4 grid, the defaults the anchor and the mountain peak', () => {
  assert.equal(EMBLEMS.length, 24);
  assert.equal(new Set(EMBLEMS).size, 24);
  assert.deepEqual(EMBLEM_GRID, [6, 4]);
  assert.equal(EMBLEM_GRID[0] * EMBLEM_GRID[1], EMBLEMS.length);
  assert.deepEqual(EMBLEMS.slice(0, 2), ['anchor', 'peak']);
  assert.deepEqual(DEFAULT_LOGOS.map((l) => l.emblem), ['anchor', 'peak']);
  assert.deepEqual(DEFAULT_LOGOS.map((l) => l.colour), ['sky', 'white'], 'the own army\'s and the opponent\'s (sides.js OWN, OPPONENT)');
  assert.deepEqual([OWN, OPPONENT], [logoColour('sky'), logoColour('white')]);
});

test('logo colours: about eight, each with a keyline it clears by 3.5 and a screen mark; off the selection, target, hazard and refused colours, also for colour-blind players', () => {
  assert.ok(LOGO_COLOURS.length >= 7 && LOGO_COLOURS.length <= 9, `${LOGO_COLOURS.length} colours`);
  assert.equal(new Set(LOGO_COLOURS.map((c) => c.id)).size, LOGO_COLOURS.length);
  for (const c of LOGO_COLOURS) {
    for (const k of ['hex', 'mark']) assert.match(c[k], /^#[0-9a-f]{6}$/, `${c.id} ${k}`);
    assert.ok([KEYLINE_DARK, KEYLINE_LIGHT].includes(c.keyline), `${c.id}: a dark or a light keyline`);
    assert.equal(c.keyline, luminance(c.hex) < 0.06 ? KEYLINE_LIGHT : KEYLINE_DARK, `${c.id}: the keyline opposite the colour`);
    assert.ok(ratio(c.hex, c.keyline) >= 3.5, `${c.id} on its keyline: ${ratio(c.hex, c.keyline).toFixed(1)}`);
    // the keyline itself stands off every camo tone and the steel, so the logo's edge reads anywhere
    const edge = Math.max(...UNDER.map((u) => ratio(c.keyline, u)));
    assert.ok(edge >= 1.5, `${c.id}: its keyline against the paint under it`);
    for (const other of [SELECT_COLOR, TARGET_COLOR, REFUSED, HAZARD]) {
      for (const [name, m] of Object.entries(CVD)) {
        const e = deltaE(c.mark, other, m);
        assert.ok(e >= 25, `${c.id} mark against ${other} with ${name}: ${e.toFixed(1)}`);
      }
      const d = Math.hypot(...hex(c.hex).map((v, i) => v - hex(other)[i]));
      assert.ok(d >= 90, `${c.id} decal stays off ${other} (${d.toFixed(0)})`);
    }
    // the screen mark reads on the island's ground (the fallback tint where the colour itself would not)
    for (const g of GROUND) assert.ok(ratio(c.mark, g) >= 1.4, `${c.id} mark on ${g}: ${ratio(c.mark, g).toFixed(2)}`);
    assert.ok(ratio(c.mark, GROUND[0]) >= 1.7, `${c.id} mark on grass: ${ratio(c.mark, GROUND[0]).toFixed(2)}`);
  }
  // the colours apart from each other
  for (let i = 0; i < LOGO_COLOURS.length; i++) for (let j = i + 1; j < LOGO_COLOURS.length; j++) {
    const a = LOGO_COLOURS[i], b = LOGO_COLOURS[j];
    assert.ok(deltaE(a.hex, b.hex) >= 20, `${a.id} and ${b.id}: ${deltaE(a.hex, b.hex).toFixed(1)}`);
  }
});

test('resolveLogo: ids to the atlas cell and the palette entry; an unknown id falls back to the side\'s default', () => {
  assert.deepEqual(resolveLogo({ emblem: 'claw', colour: 'teal' }, 0), { emblem: 23, emblemId: 'claw', colour: logoColour('teal') });
  assert.deepEqual(resolveLogo({ emblem: 'unicorn', colour: 'teal' }, 1).emblemId, 'peak');
  assert.deepEqual(resolveLogo({ emblem: 'claw', colour: 'gold' }, 0).colour, logoColour('sky'));
  assert.deepEqual(resolveLogo(null, 1), { emblem: 1, emblemId: 'peak', colour: logoColour('white') });
  assert.equal(logoColour('nope'), null);
});

/** The atlas as {width, height, colour, data (RGB rows from the top)}; PNG filters 0-4 undone. */
function readAtlas() {
  const b = readFileSync(new URL('../assets/models/units/_shared/emblems.png', import.meta.url));
  let o = 8, ihdr = null;
  const idat = [];
  while (o < b.length) {
    const len = b.readUInt32BE(o), type = b.toString('latin1', o + 4, o + 8), data = b.subarray(o + 8, o + 8 + len);
    if (type === 'IHDR') ihdr = { width: data.readUInt32BE(0), height: data.readUInt32BE(4), depth: data[8], colour: data[9], interlace: data[12] };
    if (type === 'IDAT') idat.push(data);
    o += 12 + len;
  }
  const { width, height } = ihdr, bpp = 3, stride = width * bpp;
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const data = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    const f = raw[y * (stride + 1)];
    for (let x = 0; x < stride; x++) {
      const v = raw[y * (stride + 1) + 1 + x];
      const a = x >= bpp ? data[y * stride + x - bpp] : 0, up = y ? data[(y - 1) * stride + x] : 0, c = x >= bpp && y ? data[(y - 1) * stride + x - bpp] : 0;
      const p = a + up - c, pa = Math.abs(p - a), pb = Math.abs(p - up), pc = Math.abs(p - c);
      const pred = [0, a, up, (a + up) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? up : c][f];
      data[y * stride + x] = (v + pred) & 255;
    }
  }
  return { ...ihdr, data };
}

test('emblem atlas: 6 x 4 cells of 64 px, opaque RGB (R ink, G keyline area, B 0), 3 px margins empty, the keyline round all the ink, every emblem bold and different', () => {
  const img = readAtlas();
  const CELL = EMBLEM_CELL, M = EMBLEM_MARGIN;
  assert.deepEqual([CELL, M], [64, 3], 'tools/images/emblem_atlas.py CELL and MARGIN');
  assert.equal(img.width, EMBLEM_GRID[0] * CELL);
  assert.equal(img.height, EMBLEM_GRID[1] * CELL);
  assert.equal(img.depth, 8);
  assert.equal(img.colour, 2, 'RGB without alpha (premultiplying decoders keep every texel)');
  assert.equal(img.interlace, 0);
  const at = (x, y) => [0, 1, 2].map((k) => img.data[(y * img.width + x) * 3 + k]);
  const shapes = [];
  for (let i = 0; i < EMBLEMS.length; i++) {
    const x0 = (i % EMBLEM_GRID[0]) * CELL, y0 = Math.floor(i / EMBLEM_GRID[0]) * CELL;
    let ink = 0, key = 0;
    const shape = [];
    for (let y = 0; y < CELL; y++) for (let x = 0; x < CELL; x++) {
      const [r, g, b] = at(x0 + x, y0 + y);
      assert.equal(b, 0);
      if (x < M || y < M || x >= CELL - M || y >= CELL - M) assert.deepEqual([r, g], [0, 0], `${EMBLEMS[i]}: margin texel (${x}, ${y})`);
      assert.ok(g >= r, `${EMBLEMS[i]}: the keyline area holds the ink at (${x}, ${y})`);
      if (r > 127) ink++;
      if (g > 127) key++;
      shape.push(r > 127 ? 1 : 0);
    }
    // bold: a good share of the cell inked, and a keyline ring of real width round it
    assert.ok(ink >= 0.1 * CELL * CELL && ink <= 0.7 * CELL * CELL, `${EMBLEMS[i]}: ${ink} ink texels`);
    assert.ok(key - ink >= 0.12 * CELL * CELL, `${EMBLEMS[i]}: keyline ${key - ink} texels`);
    shapes.push(shape);
  }
  for (let a = 0; a < shapes.length; a++) for (let b = a + 1; b < shapes.length; b++) {
    const diff = shapes[a].reduce((n, v, k) => n + (v !== shapes[b][k]), 0);
    assert.ok(diff >= 200, `${EMBLEMS[a]} and ${EMBLEMS[b]} differ in ${diff} texels`);
  }
});
