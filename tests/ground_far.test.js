// The far bake of the ground (#213, groundFar:baked): levels/<name>/ground_far.tktx holds the painted albedo of the
// whole level for zoomed-out views, made offline by tools/textures/bake_ground_far.mjs. CI has no GPU, so nothing is
// rendered here: the freshness test compares hashes of the bake's inputs (tools/textures/ground_far_inputs.mjs).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { register } from 'node:module';
import { fileURLToPath } from 'node:url';
import { parseTktx } from '../src/render/astc_container.js';
import { createProgress, groupOf } from '../src/level/load_progress.js';

register('./helpers/three_loader.mjs', import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel));
const baked = fs.readdirSync(path.join(ROOT, 'levels')).filter((l) => fs.existsSync(path.join(ROOT, 'levels', l, 'ground_far.json')));

test('island_03 has a far bake', () => assert.ok(baked.includes('island_03')));

for (const name of baked) {
  test(`${name}: the far bake is fresh (if this fails: node tools/textures/bake_ground_far.mjs ${name} && node tools/write_sizes.mjs)`, async () => {
    const { groundFarInputs } = await import('../tools/textures/ground_far_inputs.mjs');
    const meta = JSON.parse(read(`levels/${name}/ground_far.json`));
    const now = await groundFarInputs(ROOT, name);
    const stale = Object.keys({ ...now, ...meta.inputs }).filter((k) => now[k] !== meta.inputs[k]);
    assert.deepEqual(stale, [], `${name}: changed since the bake: ${stale.join(', ')}`);
  });

  test(`${name}: the far bake covers the level at its texel size, with every mip level`, () => {
    const meta = JSON.parse(read(`levels/${name}/ground_far.json`));
    const level = JSON.parse(read(`levels/${name}/level.json`));
    assert.deepEqual([meta.minX, meta.minZ], level.origin);
    assert.deepEqual([meta.width * meta.texel, meta.height * meta.texel], level.size);
    const t = parseTktx(read(`levels/${name}/ground_far.tktx`));
    assert.deepEqual([t.width, t.height, t.layers, t.srgb], [meta.width, meta.height, 1, true]);
    assert.deepEqual([t.blockX, t.blockY], meta.block);
    const sizes = JSON.parse(read(`levels/${name}/sizes.json`)).files;
    assert.equal(sizes[`levels/${name}/ground_far.tktx`], read(`levels/${name}/ground_far.tktx`).length, 'sizes.json: run node tools/write_sizes.mjs');
  });
}

test('the freshness check notices a changed paint mask and a changed albedo shader', async () => {
  const { groundFarInputs } = await import('../tools/textures/ground_far_inputs.mjs');
  const { GROUND_ALBEDO_SOURCE } = await import('../src/render/terrain_view.js');
  assert.match(GROUND_ALBEDO_SOURCE.fragment, /vec3 albedo = \(ca\.rgb \* fa \+ cb\.rgb \* fb\)/, 'the hashed text is the painted albedo');
  const tmp = fs.mkdtempSync(path.join(fs.realpathSync(process.env.TMPDIR ?? '/tmp'), 'tanky-far-'));
  try {
    const copy = (rel) => { fs.mkdirSync(path.dirname(path.join(tmp, rel)), { recursive: true }); fs.copyFileSync(path.join(ROOT, rel), path.join(tmp, rel)); };
    for (const f of ['level.json', 'height.u16', 'ground_a.png', 'ground_b.png', 'path_dir.png', 'decals.json']) copy(`levels/island_03/${f}`);
    copy('src/render/water_field.js');
    for (const f of fs.readdirSync(path.join(ROOT, 'assets/textures'))) copy(`assets/textures/${f}`);
    const before = await groundFarInputs(tmp, 'island_03');
    assert.deepEqual(before, await groundFarInputs(ROOT, 'island_03'));
    const mask = path.join(tmp, 'levels/island_03/ground_b.png');
    const bytes = fs.readFileSync(mask);
    bytes[bytes.length - 20] ^= 1;
    fs.writeFileSync(mask, bytes);
    const after = await groundFarInputs(tmp, 'island_03');
    assert.deepEqual(Object.keys(after).filter((k) => after[k] !== before[k]), ['ground_b']);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});

test('the far bake counts into the loading bar with the ground, only when it is fetched', async () => {
  const { expectSizes } = await import('../src/level/loading.js');
  assert.equal(groupOf('levels/island_03/ground_far.tktx'), 'ground');
  assert.equal(groupOf('levels/island_03/ground_a.png'), 'level');
  const fetchFn = async (url) => ({ ok: true, json: async () => JSON.parse(read(url)) });
  const seen = async (groundFar) => {
    const paths = [];
    await expectSizes('island_03', { compressed: true, groundFar, fetchFn, into: { expect: (p) => paths.push(p) } });
    return paths.filter((p) => p.includes('ground_far'));
  };
  assert.deepEqual(await seen(false), []);
  assert.deepEqual(await seen(true), ['levels/island_03/ground_far.json', 'levels/island_03/ground_far.tktx']);
  // loadLevel keeps only its own files of the level group: the bake stays counted
  const p = createProgress();
  p.expect('levels/island_03/ground_far.tktx', 100);
  p.only('level', []);
  assert.equal(p.line(), 'ground');
});
