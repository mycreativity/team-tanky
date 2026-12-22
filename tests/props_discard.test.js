// propDiscard (#212): the props' two fragment programs. props_view.js imports Three.js, which Node cannot load
// here, so the shader assembly is pinned through the source text; the picture and the lists were checked in
// Chrome (README "Quality layers", the issue's measurements).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PRESETS, PRESET_NAMES, QUALITY_LAYERS, formatQuality, parseQuality } from '../src/render/quality.js';

const src = fs.readFileSync(new URL('../src/render/props_view.js', import.meta.url), 'utf8');
const between = (a, b) => { const i = src.indexOf(a); assert.ok(i >= 0, a); const j = src.indexOf(b, i); assert.ok(j > i, b); return src.slice(i, j); };

test('propDiscard layer: always on every preset (no gain measured), band as the opt-in, both parse', () => {
  const layer = QUALITY_LAYERS.find((l) => l.name === 'propDiscard');
  assert.deepEqual([...layer.levels].sort(), ['always', 'band']);
  assert.equal(layer.default, 'always');
  for (const name of PRESET_NAMES) assert.equal(PRESETS[name].propDiscard, 'always', name);
  assert.equal(parseQuality('propDiscard:band').propDiscard, 'band');
  assert.equal(formatQuality(parseQuality('propDiscard:band')), 'propDiscard:band');
  assert.equal(formatQuality(parseQuality('')), '');
});

test('the solid material has no discard: no LOD_DITHER define, no dither text in its fragment shader, a program of its own', () => {
  const make = between('export function createPropMaterial', 'function createPropDepthMaterial');
  assert.match(make, /solid = false/);
  assert.match(make, /const dithering = solid \? '' :/, 'a solid material injects no dither text');
  assert.match(make, /if \(dither && !solid\) material\.defines = \{ LOD_DITHER: '' \}/);
  assert.match(make, /\$\{key\} solid/, 'its program cache key differs from the dithering one');
  // it shares the dithering material's switch uniforms, so setLodDistance & co. move both
  assert.match(make, /twin \? twin\.userData\.lod/);
  assert.match(make, /twin \? twin\.userData\.lodOut/);
});

test('createPropsView: band draws the solid material from the main mesh and the dithering one from a twin; always draws as before', () => {
  const view = between('export async function createPropsView', 'return {\n    group, models');
  assert.match(view, /const split = quality\.propDiscard === 'band'/);
  assert.match(view, /const dithers = split && side !== 0/);
  // the same share of the switch distance in both (midShareOf, #357), or a prop shows twice or not at all in the band
  assert.match(view, /dithers \? solidMaterial\(mat, role, share\) : material\(mat, role, share\)/);
  assert.match(view, /buildDitherMesh\(mesh, material\(mat, role, share\)\)/);
  // the impostors keep their one material: its fragment shader discards for the quad's alpha anyway
  assert.doesNotMatch(between('const impMaterial', 'const pines'), /solid/);
  // the refill: the solid list is the main mesh's, the rest of the kept instances the twin's
  assert.match(view, /const kept = dith \? solidInRange : pins \? keptPinned : keptInRange/);
  assert.match(view, /fillDither\(dith, out \? 0 : n, pins \? keptPinned : keptInRange\)/);
  assert.match(view, /if \(kept\(i\) && !solidInRange\(i\)\) scratchDither/);
  // the fade-in bands the solid test needs, as the materials have them
  assert.match(view, /FADE_IN = \{ mid: MID_BAND, far: LOD_BAND, farT: LOD_BAND, farK: LOD_BAND \}/);
});
