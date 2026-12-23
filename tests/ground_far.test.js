// The far bake of the ground (#213, groundFar:baked): levels/<name>/ground_far.tktx holds the painted albedo of the
// whole level for zoomed-out views, made offline by tools/textures/bake_ground_far.mjs. CI has no GPU, so nothing is
// rendered here: freshness is hashes of the bake's inputs (tools/textures/ground_far_inputs.mjs), and the switch, the
// download and the terrain view's use of it run without one.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { register } from 'node:module';
import { fileURLToPath } from 'node:url';
import { parseTktx } from '../src/render/astc_container.js';
import { FAR_SWITCH, createFarSwitch, createFarTries, groundFarFile, loadGroundFar, wantsGroundFar } from '../src/render/ground_far.js';
import { createResolutionController, ratioSteps, WINDOW, SETTLE, HOLD_MS } from '../src/render/adaptive_resolution.js';
import { msaaSamples } from '../src/render/effects_maps.js';
import { PRESETS, parseQuality } from '../src/render/quality.js';
import { loadLevelFolder } from './helpers/level_folder.js';

register('./helpers/three_loader.mjs', import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel));
const baked = fs.readdirSync(path.join(ROOT, 'levels')).filter((l) => fs.existsSync(path.join(ROOT, 'levels', l, 'ground_far.json')));
// The bakes of a level: one, or on a level with a turned camera (#221) one per side's yaw (ground_far.*, ground_far_1.*).
const bakesOf = (name) => (JSON.parse(read(`levels/${name}/level.json`)).camera ? [[0, 'ground_far'], [1, 'ground_far_1']] : [[0, 'ground_far']]);
const modules = async () => ({ ...await import('../src/render/terrain_view.js'), ...await import('../src/render/textures.js') });

test('island_03 has a far bake', () => assert.ok(baked.includes('island_03')));

test('a level with a turned camera has a bake per side, named by groundFarFile', () => {
  assert.deepEqual([groundFarFile(0), groundFarFile(1), groundFarFile()], ['ground_far', 'ground_far_1', 'ground_far']);
  assert.deepEqual(bakesOf('island_03'), [[0, 'ground_far']]);
  assert.deepEqual(bakesOf('valley_01'), [[0, 'ground_far'], [1, 'ground_far_1']]);
});

for (const name of baked) for (const [side, stem] of bakesOf(name)) {
  test(`${name} side ${side}: the far bake is fresh (if this fails: node tools/textures/bake_ground_far.mjs ${name} --side ${side})`, async () => {
    const { groundFarInputs } = await import('../tools/textures/ground_far_inputs.mjs');
    const meta = JSON.parse(read(`levels/${name}/${stem}.json`));
    const now = await groundFarInputs(ROOT, name);
    const stale = Object.keys({ ...now, ...meta.inputs }).filter((k) => now[k] !== meta.inputs[k]);
    assert.deepEqual(stale, [], `${name}: changed since the bake: ${stale.join(', ')}`);
    const { loadLevelFolder: folder } = await import('./helpers/level_folder.js');
    const { viewYaw } = await import('../src/render/view_yaw.js');
    const { level } = await folder(name);
    assert.equal(meta.side ?? 0, side);
    assert.equal(meta.yaw ?? 0, viewYaw(level, side) || 0, 'baked for the yaw of this side');
  });

  test(`${name} side ${side}: the far bake covers the level at its texel size, with every mip level`, () => {
    const meta = JSON.parse(read(`levels/${name}/${stem}.json`));
    const level = JSON.parse(read(`levels/${name}/level.json`));
    assert.deepEqual([meta.minX, meta.minZ], level.origin);
    assert.ok(Math.abs(meta.width * meta.texel - level.size[0]) < 1e-6 && Math.abs(meta.height * (meta.texelZ ?? meta.texel) - level.size[1]) < 1e-6, 'the bake covers the level exactly');
    // what the bake tool writes by itself (bake_ground_far.mjs): metres over texels, as it divides them, z apart only when it differs
    const t = parseTktx(read(`levels/${name}/${stem}.tktx`));
    assert.ok(Math.abs(meta.texel - level.size[0] / t.width) < 1e-12, 'texel is the level width over the image width');
    const texelZ = level.size[1] / t.height;
    if (Math.abs(texelZ - meta.texel) > 1e-9) assert.ok(Math.abs(meta.texelZ - texelZ) < 1e-12, 'texelZ is the level depth over the image height');
    else assert.equal(meta.texelZ, undefined, 'no texelZ where the texels are square');
    assert.deepEqual([t.width, t.height, t.layers, t.srgb], [meta.width, meta.height, 1, true]);
    assert.deepEqual([t.blockX, t.blockY], meta.block);
  });
}

test('the freshness check notices a changed paint mask', async () => {
  const { groundFarInputs } = await import('../tools/textures/ground_far_inputs.mjs');
  const tmp = fs.mkdtempSync(path.join(fs.realpathSync(process.env.TMPDIR ?? '/tmp'), 'wolfram-far-'));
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

test('the freshness check notices changed albedo code and input encoding, not a comment', async () => {
  const { groundFarInputs } = await import('../tools/textures/ground_far_inputs.mjs');
  const real = await modules();
  const before = await groundFarInputs(ROOT, 'island_03');
  const changed = async (over) => {
    const after = await groundFarInputs(ROOT, 'island_03', { ...real, ...over });
    return Object.keys(after).filter((k) => after[k] !== before[k]);
  };
  const shader = (from, to) => {
    const { fragment } = real.GROUND_ALBEDO_SOURCE;
    assert.ok(fragment.includes(from), `the albedo shader has "${from}"`);
    return { GROUND_ALBEDO_SOURCE: { ...real.GROUND_ALBEDO_SOURCE, fragment: fragment.replace(from, to) } };
  };
  assert.deepEqual(await changed({}), []);
  assert.deepEqual(await changed(shader('albedo *= 0.93 + 0.14', 'albedo *= 0.92 + 0.14')), ['albedoShader']);
  assert.deepEqual(await changed(shader('// Height blend.', '// The blend by height.')), []);
  const constants = { ...real.GROUND_ALBEDO_SOURCE.constants, colours: { ...real.GROUND_COLORS, mud: '#7a6551' } };
  assert.deepEqual(await changed({ GROUND_ALBEDO_SOURCE: { ...real.GROUND_ALBEDO_SOURCE, constants } }), ['albedoShader']);
  assert.deepEqual(await changed({ TEXTURE_SIZES: { ...real.TEXTURE_SIZES, medium: 256 } }), ['encoding']);
  assert.deepEqual(await changed({ TEXTURE_SIZES: { ...real.TEXTURE_SIZES, high: 2048 } }), []);
  assert.deepEqual(await changed({ balance: (mean, t) => real.balance(mean, t).multiplyScalar(1.01) }), ['encoding']);
  assert.deepEqual(await changed({ encodeHeights: (d, o) => real.encodeHeights(d, o + 1) }), ['encoding']);
});

test('the switch: the bake from `on` up, the shader again below `off`, nothing in between', () => {
  for (const [name, { on, off }] of Object.entries(FAR_SWITCH)) {
    const s = createFarSwitch({ on, off }), mid = (on + off) / 2;
    assert.equal(s.inUse, false, name);
    assert.equal(s.update(mid), false, `${name}: zooming out, inside the band`);
    assert.equal(s.update(on), true);
    assert.equal(s.update(mid), true, `${name}: zooming in, inside the band`);
    assert.equal(s.update(off), false);
    assert.equal(s.update(mid), false);
  }
  assert.ok(FAR_SWITCH.full.off > 1.07 - 1e-9, 'medium never magnifies the bake, also where finestPixel is 7 % off');
});

test('the adaptive resolution never raises itself out of the bake, so the two cannot take turns', () => {
  // A phone on which the shader ground misses 30 fps and the bake is so fast that a raise looks affordable.
  const cost = (ratio, far) => (far ? 4 : 40) * ratio ** 2;
  for (const { on, off } of Object.values(FAR_SWITCH)) {
    for (const [dpr, cap] of [[3, 2], [3, 1.5], [2.625, 2], [1.75, 2]]) {
      const lowest = Math.min(...ratioSteps(dpr, cap, msaaSamples));
      // the finest pixel in texels at ratio 1, from always the shader to always the bake
      for (let zoom = off * 0.9; zoom < on * cap * 1.2; zoom += 0.01) {
        const s = createFarSwitch({ on, off });
        const c = createResolutionController({ devicePixelRatio: dpr, cap, samplesAt: msaaSamples, mayRaise: (r) => s.keepsAt(r / c.ratio) });
        let switches = 0, was = s.update(zoom / c.ratio);
        for (let i = 0; i < 40 * (WINDOW + SETTLE) + HOLD_MS / 4; i++) {
          const before = c.ratio;
          const raised = c.frame(cost(c.ratio, s.inUse)) > before;
          const now = s.update(zoom / c.ratio);
          if (raised) assert.ok(!was || now, `zoom ${zoom.toFixed(2)}, ratio ${before} to ${c.ratio}: the raise ended the bake`);
          if (now !== was) switches++;
          was = now;
        }
        assert.ok(switches <= 1, `zoom ${zoom.toFixed(2)} at ${dpr}/${cap}: ${switches} switches at a standing view`);
        if (zoom >= on * 1.01) assert.ok(was || c.ratio > lowest, `zoom ${zoom.toFixed(2)}: ends on the bake`);
      }
    }
  }
});

test('a raise goes on where the bake stays in use, and without a bake', () => {
  const s = createFarSwitch(FAR_SWITCH.full);
  assert.equal(s.keepsAt(1.25), true, 'no bake in use: nothing to lose');
  s.update(FAR_SWITCH.full.on * 1.26);
  assert.equal(s.keepsAt(1.25), true);
  assert.equal(s.keepsAt(4 / 3), false);
});

test('high and flat colours never use the far bake; medium and low do', () => {
  assert.equal(wantsGroundFar(PRESETS.high), false);
  assert.equal(wantsGroundFar(PRESETS.medium), true);
  assert.equal(wantsGroundFar(PRESETS.low), true);
  assert.equal(wantsGroundFar(parseQuality('groundFar:shader', PRESETS.medium)), false);
  assert.equal(wantsGroundFar(parseQuality('textures:low', PRESETS.medium)), false);
});

/** A fetch over the repository; `over` {file ending: response or function}. */
const server = (over = {}) => async (url, { signal } = {}) => {
  for (const [end, r] of Object.entries(over)) if (url.endsWith(end)) return typeof r === 'function' ? r(signal) : r;
  if (!fs.existsSync(path.join(ROOT, url))) return new Response('', { status: 404 });
  return new Response(read(url));
};

test('the download: the bake, none (404), a sidecar that does not match, an HTTP error, a stall', async () => {
  const far = await loadGroundFar('island_03', { fetchFn: server() });
  assert.deepEqual([far.compressed.width, far.meta.width, far.meta.texel], [3600, 3600, 0.125]);
  assert.equal(await loadGroundFar('island_01', { fetchFn: server() }), null);
  const meta = JSON.parse(read('levels/island_03/ground_far.json'));
  await assert.rejects(loadGroundFar('island_03', { fetchFn: server({ '.json': new Response(JSON.stringify({ ...meta, width: 1800 })) }) }), /does not match/);
  await assert.rejects(loadGroundFar('island_03', { fetchFn: server({ '.tktx': new Response('', { status: 404 }) }) }), /HTTP 404/);
  await assert.rejects(loadGroundFar('island_03', { fetchFn: server({ '.tktx': new Response(read('levels/island_03/ground_far.tktx').subarray(0, 5000)) }) }), /truncated/);
  let calls = 0;
  const keep = setTimeout(() => {}, 5000); // AbortSignal.timeout alone does not keep Node running
  const stalled = (signal) => { calls++; return new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason))); };
  await assert.rejects(loadGroundFar('island_03', { fetchFn: server({ '.tktx': stalled }), timeoutMs: 30 }), { name: 'TimeoutError' });
  clearTimeout(keep);
  assert.equal(calls, 1, 'one attempt');
});

test('the field level has its own, earlier switch, and a bake wider than the GPU texture is refused before its download', async () => {
  assert.ok(FAR_SWITCH.field.on < FAR_SWITCH.light.on + 1e-9 && FAR_SWITCH.field.off < FAR_SWITCH.field.on);
  const meta = JSON.parse(read('levels/valley_01/ground_far.json'));
  assert.ok(meta.texel <= 0.08 + 1e-9, 'the valley bake is the finer one');
  const asked = [];
  const fetchFn = async (url, o) => { asked.push(url); return server()(url, o); };
  await assert.rejects(loadGroundFar('valley_01', { maxTexture: 4096, fetchFn }), /largest is 4096/);
  assert.deepEqual(asked.map((u) => u.split('.').pop()), ['json'], 'the bake was not asked for');
  assert.ok(fs.statSync(path.join(ROOT, 'levels/valley_01/ground_far.tktx')).size <= 10 * 1048576, 'at most 10 MB to download');
  assert.ok((await loadGroundFar('valley_01', { maxTexture: 16384, fetchFn: server() })).compressed.width === meta.width);
});

test('the download of a turned level: the side picks the file, and a sidecar of the other side is refused', async () => {
  const meta0 = JSON.parse(read('levels/valley_01/ground_far.json'));
  const one = await loadGroundFar('valley_01', { side: 1, fetchFn: server() });
  const zero = await loadGroundFar('valley_01', { fetchFn: server() });
  assert.deepEqual([zero.meta.side, one.meta.side], [0, 1]);
  assert.deepEqual([zero.compressed.width, one.compressed.width], [meta0.width, meta0.width]);
  assert.notDeepEqual(zero.compressed.mipmaps[0].data, one.compressed.mipmaps[0].data, 'a bake of its own yaw');
  const meta1 = JSON.parse(read('levels/valley_01/ground_far_1.json'));
  await assert.rejects(loadGroundFar('valley_01', { side: 0, fetchFn: server({ 'ground_far.json': new Response(JSON.stringify(meta1)) }) }), /does not match/);
  assert.equal(await loadGroundFar('island_03', { side: 1, fetchFn: server() }), null, 'a level of one bake has no second file: the page then keeps side 0');
});

test('the terrain view: the shader until the bake arrives, then the bake where already zoomed out; never without groundFar', async () => {
  const THREE = await import('three');
  const { createTerrainView } = await modules();
  const { makeGroundFarTexture } = await import('../src/render/textures.js');
  const { level } = await loadLevelFolder('island_03');
  const renderer = { capabilities: { isWebGL2: true }, getDrawingBufferSize: (v) => v.set(852, 393) };
  const ground = { size: 1, layers: 15, data: new Uint8Array(60), variant: [8, 1, 9, 10, 11, 12, 13, 14], means: Array.from({ length: 15 }, () => [0.3, 0.3, 0.3]) };
  const camera = new THREE.PerspectiveCamera(30, 852 / 393, 1, 1000);
  camera.rotation.set(-50 * Math.PI / 180, 0, 0, 'YXZ');
  const focus = { x: 225, z: 140 };
  const look = (d) => { camera.position.set(focus.x, 10 + d * Math.sin(50 * Math.PI / 180), focus.z + d * Math.cos(50 * Math.PI / 180)); camera.updateMatrixWorld(); };
  const FAR = 350, NEAR = 60; // metres from the focus
  const bake = await loadGroundFar('island_03', { fetchFn: server() });
  for (const q of [PRESETS.medium, PRESETS.low]) {
    const t = createTerrainView(level, renderer, q, ground, { far: wantsGroundFar(q) });
    look(FAR);
    t.update(camera, focus);
    assert.equal(t.mesh.material, t.material, 'no bake yet: the shader');
    assert.equal(t.farInfo(), null);
    assert.equal(t.prewarmVariants.length, 1, 'the far programs are compiled before the bake is there');
    const texture = makeGroundFarTexture(bake);
    t.setFar(bake, texture);
    t.update(camera, focus);
    assert.equal(t.mesh.material, t.farMaterial, 'arrived while zoomed out');
    assert.equal(t.uniforms.uGroundFar.value, texture);
    assert.equal(t.farInfo().inUse, true);
    t.rebuildTextures(); // a restored context
    assert.notEqual(t.uniforms.uGroundFar.value, texture);
    assert.equal(t.uniforms.uGroundFar.value.mipmaps.length, bake.compressed.mipmaps.length);
    look(NEAR);
    t.update(camera, focus);
    assert.equal(t.mesh.material, t.material, 'close in: the shader');
  }
  const high = createTerrainView(level, renderer, PRESETS.high, ground, { far: wantsGroundFar(PRESETS.high) });
  high.setFar(bake, makeGroundFarTexture(bake));
  look(FAR);
  high.update(camera, focus);
  assert.equal(high.farMaterial, null);
  assert.equal(high.mesh.material, high.material);
  assert.equal(high.prewarmVariants.length, 0);
});

test('a bake that does not fit the level (origin, size or texel) is refused before its download', async () => {
  const { bakeMisfit } = await import('../src/render/ground_far.js');
  const meta = JSON.parse(read('levels/valley_01/ground_far.json'));
  const level = { minX: meta.minX, minZ: meta.minZ, width: meta.width * meta.texel, depth: meta.height * (meta.texelZ ?? meta.texel) };
  assert.equal(bakeMisfit(meta, level), null);
  assert.match(bakeMisfit(meta, { ...level, minX: level.minX + 2 }), /origin/);
  assert.match(bakeMisfit(meta, { ...level, depth: level.depth + 4 }), /covers/);
  assert.match(bakeMisfit({ ...meta, texel: meta.texel * 2 }, level), /covers/);
  assert.match(bakeMisfit({ ...meta, texel: 0 }, level), /no size or texel/);
  const asked = [];
  const fetchFn = async (url, o) => { asked.push(url); return server()(url, o); };
  await assert.rejects(loadGroundFar('valley_01', { level: { ...level, minZ: level.minZ + 1 }, fetchFn }), /does not fit valley_01/);
  assert.deepEqual(asked.map((u) => u.split('.').pop()), ['json']);
  assert.ok((await loadGroundFar('valley_01', { level, fetchFn: server() })).compressed.width === meta.width, 'a fitting bake loads');
});

test('a distant ground that failed to load is asked for again when the next match starts, not in every frame (#419)', () => {
  const tries = createFarTries(), frames = (n, playing) => Array.from({ length: n }, () => tries.may(playing)).filter(Boolean).length;
  assert.equal(frames(1, false), 1); // the start screen: main.js asks as soon as it wants one
  assert.equal(frames(1, true), 1);
  tries.failed();
  assert.equal(frames(600, true), 0); // the rest of the match
  assert.equal(frames(100, false), 0); // the end card
  assert.equal(frames(1, true), 1); // a rematch, from the same seat
  tries.failed();
  assert.equal(frames(600, true), 0);
  assert.equal(tries.again(), true); // the view turns to the other side: that side's file has not failed
  assert.equal(tries.again(), false);
  assert.equal(frames(1, true), 1);
});

test('main.js asks for the distant ground by those tries, in the frame and when the view turns', () => {
  const main = read('src/main.js').toString();
  assert.match(main, /if \(farTries\.may\(play\?\.lobbyState === 'playing'\) && farWanted\(\)\) loadFar\(\);/);
  assert.match(main, /if \(farWanted\(\) && \(\(turned && farSide !== null\) \|\| farTries\.again\(\)\)\) loadFar\(\);/);
  assert.match(main, /farSide = null; farTries\.failed\(\);/);
});
