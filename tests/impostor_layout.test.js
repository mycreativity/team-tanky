// Far-tree impostors (issue #87): the layout and switch distance (src/render/impostor_layout.js), the
// atlas files against them, and the pure steps of the atlas tool (tools/impostor_lib.mjs). The tool
// itself (headless Chrome) is checked with `node tools/impostor_atlas.mjs --check`.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import zlib from 'node:zlib';
import {
  ATLASES, atlasFilesFor, atlasNamesFor, atlasSize, CELL_H, CELL_W, cellOrigin, frameBlend, frameDirection, frameFor, hasImpostor, IMPOSTOR_AZIMUTHS,
  IMPOSTOR_ELEVATIONS, IMPOSTOR_MIN_DISTANCE, IMPOSTOR_MIN_TREES, IMPOSTOR_REFERENCE_DISTANCE, impostorDistanceFor, linearToSrgbByte,
  octDecode, octEncode, pixelsPerMetre,
} from '../src/render/impostor_layout.js';
import { LOD_BAND, LOD_DISTANCE, LOD_REFERENCE_HEIGHT } from '../src/render/props_layout.js';
import { crc32, dilateView, downsampleView, encodePng, writeView } from '../tools/impostor_lib.mjs';

const MODELS = new URL('../assets/models/', import.meta.url);
const metas = Object.entries(ATLASES).map(([name, a]) => ({ name, ...a, meta: JSON.parse(fs.readFileSync(new URL(a.files.meta, MODELS), 'utf8')) }));
const meta = { kinds: metas.flatMap((m) => m.meta.kinds) };
const close = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps;

test('the impostor switch goes by pixels on screen, never before the far models are in', () => {
  assert.equal(impostorDistanceFor('models', 1800), Infinity);
  assert.equal(impostorDistanceFor('impostors', LOD_REFERENCE_HEIGHT), IMPOSTOR_REFERENCE_DISTANCE); // the laptop, DPR 2
  assert.equal(IMPOSTOR_MIN_DISTANCE, LOD_DISTANCE + LOD_BAND);
  assert.equal(impostorDistanceFor('impostors', 390 * 2), IMPOSTOR_MIN_DISTANCE); // a phone at medium: 217 m by pixels, floored
  assert.equal(impostorDistanceFor('impostors', 900), IMPOSTOR_MIN_DISTANCE); // 1600 x 900 at DPR 1: 250 m by pixels
  assert.equal(impostorDistanceFor('impostors', 2160), 600); // a 4K laptop screen switches later
  assert.equal(impostorDistanceFor('impostors', 0), IMPOSTOR_REFERENCE_DISTANCE);
  // #210: with a phone's earlier far switch the floor follows it (never before the far models have faded in)
  assert.equal(impostorDistanceFor('impostors', 390 * 2, 195), Math.max(195 + LOD_BAND, IMPOSTOR_REFERENCE_DISTANCE * 780 / LOD_REFERENCE_HEIGHT));
  assert.ok(Math.abs(impostorDistanceFor('impostors', 390 * 2, 195) - 216.7) < 0.1); // a pine fits its atlas cell there
  assert.equal(impostorDistanceFor('impostors', 300, 120), 140); // a tiny canvas: the far switch plus its band
  assert.equal(impostorDistanceFor('models', 780, 195), Infinity);
  for (let h = 100; h < 4000; h += 37) assert.ok(impostorDistanceFor('impostors', h) >= IMPOSTOR_MIN_DISTANCE);
});

test('an impostor is never magnified: at the switch a pine has no more pixels than its atlas cell', () => {
  for (const h of [390 * 2, 390 * 3, 900, 1800, 2160]) {
    const d = impostorDistanceFor('impostors', h);
    for (const k of meta.kinds) {
      const atlasPerMetre = CELL_H / (2 * k.halfH);
      assert.ok(pixelsPerMetre(h, d) <= atlasPerMetre * 1.01, `${k.kind} at ${h} px: ${pixelsPerMetre(h, d).toFixed(2)} > ${atlasPerMetre.toFixed(2)} px/m`);
    }
  }
});

for (const { name, kinds, files, meta } of metas) {
  test(`the ${name} atlas matches the layout: every kind, every view, its size`, () => {
    assert.equal(meta.azimuths, IMPOSTOR_AZIMUTHS);
    assert.deepEqual(meta.elevations, [...IMPOSTOR_ELEVATIONS]);
    assert.deepEqual(meta.cell, [CELL_W, CELL_H]);
    const { width, height } = atlasSize(kinds.length);
    assert.deepEqual(meta.size, [width, height]);
    assert.deepEqual(meta.kinds.map((k) => k.kind), [...kinds]);
    meta.kinds.forEach((k, i) => {
      assert.equal(k.row, i * IMPOSTOR_ELEVATIONS.length);
      assert.ok(close(k.halfW / k.halfH, CELL_W / CELL_H, 1e-3), `${k.kind}: the frame keeps the cell's shape`);
      assert.ok(k.halfH * 2 >= k.height * 0.9 && k.radius >= k.height / 2, `${k.kind}: the frame holds the tree`);
    });
    for (const f of [files.color, files.normal]) {
      const png = fs.readFileSync(new URL(f, MODELS));
      assert.equal(png.readUInt32BE(16), width, `${f} width`);
      assert.equal(png.readUInt32BE(20), height, `${f} height`);
      assert.deepEqual([...png.subarray(24, 26)], [8, 6], `${f}: 8-bit RGBA`);
    }
  });
}

test('a level loads only the atlases of the trees it has; island_03 only the pines', () => {
  assert.ok(hasImpostor('pine_tall_a') && hasImpostor('palm_b') && !hasImpostor('bush_a') && !hasImpostor('rock_tor_a'));
  assert.deepEqual(atlasNamesFor(['rock_tor_a', ...Array(IMPOSTOR_MIN_TREES).fill('palm_c')]), ['palms']);
  assert.deepEqual(atlasNamesFor(['bush_a']), []);
  const props = JSON.parse(fs.readFileSync(new URL('../levels/island_03/props.json', import.meta.url), 'utf8'));
  assert.deepEqual(atlasFilesFor({ props: props.props ?? props }), ['pines_impostor_color.png', 'pines_impostor_normal.png', 'pines_impostor.json']);
});

test('a handful of trees loads no atlas (#357): it is megabytes to download, their far models a few thousand triangles', () => {
  const few = (kind, n = IMPOSTOR_MIN_TREES - 1) => Array(n).fill(kind);
  assert.deepEqual(atlasNamesFor(few('palm_a')), []);
  assert.deepEqual(atlasNamesFor([...few('pine_tall_b'), 'palm_a']), [], 'each atlas counts its own trees');
  assert.deepEqual(atlasNamesFor([...few('pine_tall_b'), 'pine_dense_c']), ['pines'], 'over all its kinds');
  assert.deepEqual(atlasFilesFor({ props: few('palm_a').map((kind) => ({ kind })) }), [], 'and nothing of it is in the loading list');
  // what the rule gives up at most: the far models of the trees it leaves without
  const far = (kind) => { const b = fs.readFileSync(new URL(`${kind}_far.glb`, MODELS)), j = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString());
    return j.meshes.flatMap((m) => m.primitives).reduce((n, q) => n + j.accessors[q.indices ?? q.attributes.POSITION].count / 3, 0); };
  for (const [name, { kinds }] of Object.entries(ATLASES)) assert.ok(Math.max(...kinds.map(far)) * (IMPOSTOR_MIN_TREES - 1) < 7000, name);
});

test('cellOrigin: a kind has a row per elevation', () => {
  assert.deepEqual(cellOrigin(1, 2, 1), { x: 2 * CELL_W, y: (IMPOSTOR_ELEVATIONS.length + 1) * CELL_H });
});

test('frameBlend: a view straight on takes that view alone; the weights sum to 1; azimuths wrap, elevations clamp', () => {
  for (let e = 0; e < IMPOSTOR_ELEVATIONS.length; e++) {
    for (let a = 0; a < IMPOSTOR_AZIMUTHS; a++) {
      const b = frameBlend(...frameDirection(a, e));
      const at = [[b.a[0], b.e[0]], [b.a[1], b.e[0]], [b.a[0], b.e[1]], [b.a[1], b.e[1]]];
      const i = at.findIndex(([aa, ee]) => aa === a && ee === e);
      assert.ok(i >= 0 && close(b.w[i], 1, 1e-6), `view ${a}, ${e}`);
    }
  }
  for (let k = 0; k < 200; k++) {
    const az = k * 0.137, el = -0.3 + k * 0.009;
    const b = frameBlend(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az));
    assert.ok(close(b.w.reduce((s, w) => s + w, 0), 1, 1e-9));
    assert.ok(b.w.every((w) => w >= 0));
    assert.ok(b.a.every((a) => a >= 0 && a < IMPOSTOR_AZIMUTHS) && b.e[0] >= 0 && b.e[1] < IMPOSTOR_ELEVATIONS.length);
  }
  // half way between the last azimuth and the first
  const half = frameBlend(...frameDirection(IMPOSTOR_AZIMUTHS - 0.5, 1));
  assert.deepEqual(half.a, [IMPOSTOR_AZIMUTHS - 1, 0]);
  assert.ok(close(half.w[0], 0.5, 1e-6) && close(half.w[1], 0.5, 1e-6));
  // from straight above: the highest elevation; from the horizon: the lowest
  assert.equal(frameBlend(0, 1, 0.001).w[2] + frameBlend(0, 1, 0.001).w[3], 1);
  assert.equal(frameBlend(0, 0, 1).w[0] + frameBlend(0, 0, 1).w[1], 1);
});

test('octahedral normals survive the 8-bit round trip within 1.5 degrees', () => {
  for (let k = 0; k < 500; k++) {
    const z = -1 + (2 * (k + 0.5)) / 500, r = Math.sqrt(1 - z * z), phi = k * 2.399963;
    const n = [r * Math.cos(phi), z, r * Math.sin(phi)];
    const [u, v] = octEncode(...n);
    const d = octDecode(Math.round(u * 255) / 255, Math.round(v * 255) / 255);
    const dot = n[0] * d[0] + n[1] * d[1] + n[2] * d[2];
    assert.ok(Math.acos(Math.min(1, dot)) < (1.5 * Math.PI) / 180, `normal ${n.map((x) => x.toFixed(2))}`);
  }
  assert.equal(linearToSrgbByte(0), 0);
  assert.equal(linearToSrgbByte(1), 255);
  assert.equal(linearToSrgbByte(0.2159), 128); // sRGB about 0.5
});

test('frameFor: the frame has the cell shape and holds the extent with its margin', () => {
  const tall = frameFor({ right: 3, up: 9 }, 0);
  assert.ok(close(tall.halfH, 9) && close(tall.halfW, (9 * CELL_W) / CELL_H));
  const wide = frameFor({ right: 7, up: 9 }, 0.1);
  assert.ok(wide.halfW >= 7 * 1.1 - 1e-9 && wide.halfH >= 9 * 1.1);
});

test('the atlas steps: 4 x 4 samples to a pixel (coverage, averages, rows flipped), dilation, bytes', () => {
  const ss = 4, W = CELL_W * ss, H = CELL_H * ss;
  const color = new Float32Array(W * H * 4), normal = new Float32Array(W * H * 4);
  // the bottom-left atlas pixel half covered (8 of 16 samples), albedo 0.5, normal up, depth 0.25
  for (let sy = 0; sy < ss; sy++) {
    for (let sx = 0; sx < 2; sx++) {
      const i = (sy * W + sx) * 4;
      color.set([0.5, 0.5, 0.5, 1], i);
      normal.set([0, 1, 0, 0.25], i);
    }
  }
  const view = downsampleView(color, normal);
  const o = (CELL_H - 1) * CELL_W; // readPixels' first row is the image's last
  assert.equal(view.cover[o], 0.5);
  assert.deepEqual([...view.albedo.subarray(o * 3, o * 3 + 3)], [0.5, 0.5, 0.5]);
  assert.equal(view.depth[o], 0.25);
  assert.equal(view.cover[0], 0);
  dilateView(view);
  assert.equal(view.cover[o - 1 + 2], 0, 'dilation fills colour, not coverage');
  assert.deepEqual([...view.albedo.subarray((o + 1) * 3, (o + 1) * 3 + 3)], [0.5, 0.5, 0.5], 'the neighbour takes the colour');
  assert.deepEqual([...view.albedo.subarray(0, 3)], [0.5, 0.5, 0.5], 'beyond the rings: the mean of the tree');
  const c = new Uint8Array(CELL_W * CELL_H * 4), n = new Uint8Array(CELL_W * CELL_H * 4);
  writeView(view, c, n, CELL_W, 0, 0);
  assert.deepEqual([...c.subarray(o * 4, o * 4 + 4)], [188, 188, 188, 128]); // sRGB of 0.5, half covered
  assert.deepEqual([...n.subarray(o * 4, o * 4 + 4)], [128, 128, 159, 255]); // up, depth 0.25 towards the camera
});

test('the PNG writer: valid chunks, deflated rows that inflate to the pixels', () => {
  assert.equal(crc32(new TextEncoder().encode('IEND')), 0xae426082);
  const rgba = Uint8Array.from({ length: 3 * 2 * 4 }, (_, i) => (i * 37) & 255);
  const png = Buffer.from(encodePng(3, 2, rgba, (raw) => zlib.deflateSync(raw, { level: 9 })));
  assert.deepEqual([...png.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  assert.equal(png.toString('latin1', 12, 16), 'IHDR');
  const idatLen = png.readUInt32BE(33);
  assert.equal(png.toString('latin1', 37, 41), 'IDAT');
  const raw = zlib.inflateSync(png.subarray(41, 41 + idatLen));
  assert.deepEqual([...raw.subarray(1, 13)], [...rgba.subarray(0, 12)]);
  assert.equal(raw[13], 0);
  assert.deepEqual([...raw.subarray(14)], [...rgba.subarray(12)]);
});
