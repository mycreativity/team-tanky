// The drawn ground against sampleHeight (src/world/level.js), which places props and
// answers every gameplay question about the ground. A pure JavaScript replica of the
// terrain's vertex path (terrain_view.js): the real grid (buildTerrainGrid), its placement
// for the default view (placeTerrainGrid), the node each vertex reads (floor(... + 0.5)),
// the half-float height texture (height minus the rounded middle of the range), then the
// height drawn at points inside each triangle, by barycentric interpolation as the GPU does.
//
// sampleHeight splits each cell along the same diagonal as the grid, so inside ring 0 (0.5 m,
// out to 128 m from the focus) the two agree up to half a half-float step of the height
// texture: bound max < 0.01 m, on test_patch and on kit_showcase's 9 m cliff and massif.
// (With bilinear sampleHeight the cliffs differed by 0.2-0.4 m; with the Task 5 grid,
// p99 0.04-0.07 m and max 0.68 m on test_patch.)

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadLevel } from '../src/level/load_level.js';
import { sampleHeight } from '../src/world/level.js';
import { register, registerHooks } from 'node:module';
import { buildTerrainGrid, placeTerrainGrid, halfFloatBits, halfFloatValue, TERRAIN_DETAIL } from '../src/render/terrain_grid.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const diskFetch = async (url) => {
  const file = path.join(ROOT, url);
  if (!fs.existsSync(file)) return new Response('', { status: 404 });
  return new Response(new Uint8Array(fs.readFileSync(file)), { status: 200 });
};

/**
 * How far (largest |dx| or |dz|, metres) the default view (130 m wide at the focus, 16:9,
 * 30 degrees vertical field of view, tilted 50 degrees down; camera_rig.js) reaches from
 * its focus on the planes y = lo and y = hi, focus at y = focusY.
 */
function defaultReach(focusY, lo, hi, aspect = 16 / 9) {
  const tanV = Math.tan((15 * Math.PI) / 180), tilt = (50 * Math.PI) / 180;
  const d = 130 / (2 * aspect * tanV);
  const cam = [0, focusY + d * Math.sin(tilt), d * Math.cos(tilt)];
  // Camera basis: forward (0, -sin, -cos), up (0, cos, -sin), right (1, 0, 0).
  const f = [0, -Math.sin(tilt), -Math.cos(tilt)], u = [0, Math.cos(tilt), -Math.sin(tilt)];
  let reach = 0;
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const y0 of [lo, hi]) {
    const dir = [sx * tanV * aspect, f[1] + sy * tanV * u[1], f[2] + sy * tanV * u[2]];
    if (dir[1] >= 0) return Infinity;
    const t = (y0 - cam[1]) / dir[1];
    reach = Math.max(reach, Math.abs(cam[0] + dir[0] * t), Math.abs(cam[2] + dir[2] * t));
  }
  return reach;
}

/** Errors (drawn - sampleHeight) at points inside every triangle within `inside` m of the focus. */
function drawnErrors(level, focus, detail, inside) {
  const h = level.height;
  let min = Infinity, max = -Infinity;
  for (const v of h.data) { if (v < min) min = v; if (v > max) max = v; }
  const offset = Math.round((min + max) / 2);
  const stored = new Float32Array(h.data.length);
  for (let i = 0; i < stored.length; i++) stored[i] = halfFloatValue(halfFloatBits(h.data[i] - offset)) + offset;

  const reach = defaultReach(1.5, min, max) + 8; // REACH_MARGIN in terrain_view.js
  const grid = buildTerrainGrid(detail.quads, detail.levels);
  const place = placeTerrainGrid(focus, reach, {
    n: detail.quads, levels: detail.levels, baseSpacing: h.cell, minSpacing: h.cell * detail.cells,
    originX: level.minX, originZ: level.minZ,
  });
  const vx = new Float64Array(grid.positions.length / 3), vz = new Float64Array(vx.length), vy = new Float64Array(vx.length);
  for (let i = 0; i < vx.length; i++) {
    const x = place.x + grid.positions[i * 3] * place.spacing, z = place.z + grid.positions[i * 3 + 2] * place.spacing;
    const ix = Math.floor((x - level.minX) / h.cell + 0.5), iz = Math.floor((z - level.minZ) / h.cell + 0.5);
    vx[i] = x; vz[i] = z;
    vy[i] = ix >= 0 && iz >= 0 && ix <= h.nx - 1 && iz <= h.nz - 1 ? stored[iz * h.nx + ix] : min;
  }
  const bary = [[1 / 3, 1 / 3, 1 / 3], [0.6, 0.2, 0.2], [0.2, 0.6, 0.2], [0.2, 0.2, 0.6], [0.5, 0.5, 0], [0, 0.5, 0.5], [0.5, 0, 0.5]];
  const errors = [];
  const ins = (x, z) => Math.abs(x - focus.x) <= inside && Math.abs(z - focus.z) <= inside
    && x >= level.minX && z >= level.minZ && x <= level.minX + level.width && z <= level.minZ + level.depth;
  const idx = grid.indices;
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t], b = idx[t + 1], c = idx[t + 2];
    if (!ins(vx[a], vz[a]) || !ins(vx[b], vz[b]) || !ins(vx[c], vz[c])) continue;
    for (const [wa, wb, wc] of bary) {
      const x = wa * vx[a] + wb * vx[b] + wc * vx[c], z = wa * vz[a] + wb * vz[b] + wc * vz[c];
      errors.push(Math.abs(wa * vy[a] + wb * vy[b] + wc * vy[c] - sampleHeight(level, x, z)));
    }
  }
  errors.sort((p, q) => p - q);
  return { spacing: place.spacing, reach, n: errors.length, p99: errors[Math.floor(errors.length * 0.99)], max: errors[errors.length - 1] };
}

test('the default view reaches less than 128 m from its focus, so it is all drawn at 0.5 m', () => {
  const reach = defaultReach(1.5, -6, 12) + 8;
  assert.ok(reach < 120, `reach ${reach}`);
  const d = TERRAIN_DETAIL.high;
  const place = placeTerrainGrid({ x: 55, z: 95 }, reach, { n: d.quads, levels: d.levels, baseSpacing: 0.5, originX: 0, originZ: 0 });
  assert.equal(place.spacing, 0.5);
  assert.ok(d.quads * place.spacing >= 128, 'ring 0 reaches 128 m');
});

for (const [name, foci] of [
  ['test_patch', [{ x: 55, z: 95 }, { x: 150, z: 60 }, { x: 245, z: 95 }, { x: 150, z: 100 }]],
  ['kit_showcase', [{ x: 70, z: 168 }, { x: 620, z: 215 }, { x: 680, z: 90 }, { x: 200, z: 88 }]],
]) {
  test(`drawn ground equals sampleHeight inside 128 m of the focus (${name}, detail high, cliffs included)`, async () => {
    const level = await loadLevel(name, { fetch: diskFetch });
    for (const focus of foci) {
      const r = drawnErrors(level, focus, TERRAIN_DETAIL.high, 127);
      assert.equal(r.spacing, 0.5, `spacing at ${JSON.stringify(focus)}`);
      assert.ok(r.n > 100000, `samples ${r.n}`);
      assert.ok(r.max < 0.01, `max ${r.max.toFixed(4)} m (p99 ${r.p99.toFixed(4)}) at ${JSON.stringify(focus)}`);
    }
  });
}

test('halfFloatBits rounds to the nearest half float', () => {
  for (const v of [0, 1, -1, 0.1, 1.2345, 7.9999, 8.0001, -12.34, 31.99, 6e-8, 65504]) {
    const r = halfFloatValue(halfFloatBits(v));
    const e = v === 0 ? 0 : 2 ** (Math.floor(Math.log2(Math.abs(v))) - 10);
    assert.ok(Math.abs(r - v) <= Math.max(e / 2, 2 ** -25) + 1e-15, `${v} -> ${r}`);
  }
});

test('sampleHeight is linear in the two triangles of a cell, split along (1, 0)-(0, 1)', () => {
  // One cell, the (1, 1) corner raised by 1 m: bilinear would give 0.25 at the centre.
  const level = { minX: 0, minZ: 0, height: { cell: 0.5, nx: 2, nz: 2, data: new Float32Array([0, 0, 0, 1]) } };
  assert.equal(sampleHeight(level, 0.25, 0.25), 0); // on the diagonal
  assert.equal(sampleHeight(level, 0.1, 0.1), 0); // the (0, 0) triangle is flat
  assert.ok(Math.abs(sampleHeight(level, 0.4, 0.4) - 0.6) < 1e-6); // (1, 1) triangle: 1 - 0.2 - 0.2
  assert.ok(Math.abs(sampleHeight(level, 0.5, 0.5) - 1) < 1e-6);
});

// ---- a turned view (#226): the painted ground's projection, worked out here as the shader does ----

register('./helpers/three_loader.mjs', import.meta.url);
const { GROUND_ALBEDO_SOURCE, createAlbedoBakeMaterial, createTerrainView, turnedGround } = await import('../src/render/terrain_view.js');
const { viewAxes } = await import('../src/render/view_yaw.js');
const THREE = await import('three');
const glsl = (s) => s.replace(/\/\/.*$/gm, '').replace(/\s+/g, ' ');

test('turned ground: the projection reads the ground along screen right and towards the camera, and is the plain one at yaw 0', () => {
  const src = glsl(GROUND_ALBEDO_SOURCE.turnedFragment);
  assert.ok(src.includes('vec2 viewTurn(vec2 v) { return vec2(v.x * uViewTurn.x - v.y * uViewTurn.y, v.x * uViewTurn.y + v.y * uViewTurn.x); }'));
  const turn = (yaw, x, z) => { // viewTurn with the uniform terrain.setViewYaw sets
    const a = viewAxes(yaw), c = a.rx, s = -a.rz;
    return [x * c - z * s, x * s + z * c].map((v) => v + 0);
  };
  assert.deepEqual(turn(0, 3, 7), [3, 7]);
  assert.deepEqual(turn(-Math.PI / 2, 3, 7), [7, -3]); // looking along +X: right is +Z, towards the camera -X
  assert.deepEqual(turn(Math.PI / 2, 3, 7), [-7, 3]);
  // A path's world direction at angle a lies at a + yaw in the turned ground (pathTurns + yaw).
  for (const yaw of [-Math.PI / 2, Math.PI / 2]) {
    const [u, v] = turn(yaw, Math.cos(0.7), Math.sin(0.7));
    assert.ok(Math.abs(u - Math.cos(0.7 + yaw)) < 1e-12 && Math.abs(v - Math.sin(0.7 + yaw)) < 1e-12);
  }
});

test('turned ground: nothing laid out for the screen is left on the world axes, and the plain source has no turn in it', () => {
  const { fragment, turnedFragment } = GROUND_ALBEDO_SOURCE;
  assert.ok(!fragment.includes('viewTurn') && !fragment.includes('uViewTurn'));
  const plain = ['vec2(vTerrain.x, vTerrain.z -', 'vec2(vTerrain.z, -vTerrain.y)', 'abs(terrainN.x)', 'bakeGradients(terrainN,', 'vTerrain.x + 0.7', 'pathTurns(wxz) :'];
  for (const p of plain) { assert.ok(fragment.includes(p), p); assert.ok(!turnedFragment.includes(p), `left as it was: ${p}`); }
  assert.equal(createAlbedoBakeMaterial({}).fragmentShader, fragment);
  assert.equal(createAlbedoBakeMaterial({ uViewTurn: { value: null } }).fragmentShader, turnedFragment);
});

/** A small flat level for createTerrainView; no WebGL context is needed until it is drawn. */
const tiny = (extra = {}) => {
  const nx = 9, nz = 7, n = nx * nz, grid = { cell: 0.5, nx, nz };
  return {
    minX: 0, minZ: 0, width: 4, depth: 3, sun: [0.6, 0.4, -0.67], camera: null, field: null, pathDir: null, ...extra,
    height: { ...grid, data: new Float32Array(n) }, ground: { ...grid, data: new Uint8Array(n * 8) }, bake: { ...grid, data: new Uint8Array(n * 4) },
  };
};
const RENDERER = { capabilities: { isWebGL2: true } };
/** What the GPU would compile for a terrain view's ground. */
const compiled = (view) => {
  const shader = { uniforms: {}, vertexShader: THREE.ShaderLib.lambert.vertexShader, fragmentShader: THREE.ShaderLib.lambert.fragmentShader };
  view.material.onBeforeCompile(shader, RENDERER);
  return shader;
};

test('setViewYaw: the shader\'s viewTurn turns screen right to +x and the way towards the camera to +z', () => {
  const view = createTerrainView(tiny({ camera: 'behind' }), RENDERER);
  const u = compiled(view).uniforms.uViewTurn.value; // the very uniform the program reads
  // viewTurn as the GLSL has it (TURN_PARS, checked here so this replica stays true)
  assert.ok(glsl(GROUND_ALBEDO_SOURCE.turnedFragment).includes('return vec2(v.x * uViewTurn.x - v.y * uViewTurn.y, v.x * uViewTurn.y + v.y * uViewTurn.x);'));
  const viewTurn = (x, y) => [x * u.x - y * u.y, x * u.y + y * u.x];
  const near = (a, b, what) => assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-12, `${what}: ${a}`);
  for (const yaw of [0, -Math.PI / 2, Math.PI / 2, Math.PI]) {
    view.setViewYaw(yaw);
    const a = viewAxes(yaw);
    near(viewTurn(a.rx, a.rz), [1, 0], `right at yaw ${yaw}`);
    near(viewTurn(-a.fx, -a.fz), [0, 1], `backward at yaw ${yaw}`);
  }
});

test('turned ground: the bake\'s gradients get the normal as (screen right, up, towards the camera)', () => {
  const arg = glsl(turnedGround().bake).match(/bakeGradients\(vec3\(viewTurn\(terrainN\.xz\), terrainN\.y\)\.([xyz]{3}), gx, gy, gSideGrad\)/);
  assert.ok(arg, 'the call');
  const made = { x: 'right', y: 'back', z: 'up' }; // vec3(viewTurn(N.xz), N.y)
  assert.deepEqual([...arg[1]].map((k) => made[k]), ['right', 'up', 'back']);
});

test('turned ground: every turned source can be made, and a line that no longer matches stops only a level with `camera`', async () => {
  const made = turnedGround();
  for (const k of ['painted', 'bake', 'far', 'water']) assert.ok(made[k].includes('viewTurn('), k);
  // The module again with one of the replaced lines changed, as an edit to the plain ground would.
  const hooks = registerHooks({
    load(url, context, next) {
      const r = next(url, context);
      if (!url.endsWith('terrain_view.js?changed')) return r;
      const from = 'smoothstep(0.45, 0.8, abs(terrainN.x))', source = Buffer.from(r.source).toString();
      assert.ok(source.includes(from));
      return { ...r, source: source.replace(from, 'smoothstep(0.45, 0.8, abs( terrainN.x ))') };
    },
  });
  try {
    const changed = await import('../src/render/terrain_view.js?changed'); // loads
    compiled(changed.createTerrainView(tiny(), RENDERER)); // and draws a level without `camera`
    assert.ok(changed.createAlbedoBakeMaterial({}).fragmentShader.includes('abs( terrainN.x )'));
    assert.throws(() => changed.turnedGround(), /not once in the source: abs\(terrainN\.x\)/);
  } finally { hooks.deregister(); }
});

test('beside a level with a `field` the haze takes the fog of war, and the ground\'s maps go on mirrored', () => {
  const field = { minX: 1, maxX: 3, minZ: 1, maxZ: 2 };
  const view = createTerrainView(tiny({ field }), RENDERER);
  const src = glsl(compiled(view).fragmentShader);
  const haze = src.slice(src.indexOf('vec3 fieldHaze()'), src.indexOf('return haze;'));
  assert.match(haze, /if \(uFogAmt > 0\.0\) \{.*dot\(haze,.*haze = mix\(haze, fogged, uFogAmt\);/);
  assert.ok(src.lastIndexOf('fieldHaze()') > src.indexOf('(1.0 - seen) * uFogAmt'), 'the fade comes after the fog of war');
  view.rebuildTextures();
  for (const k of ['uHeight', 'uGroundA', 'uGroundB', 'uBake']) assert.equal(view.uniforms[k].value.wrapS, THREE.MirroredRepeatWrapping, k);
  const plain = createTerrainView(tiny(), RENDERER);
  assert.equal(plain.uniforms.uHeight.value.wrapS, THREE.ClampToEdgeWrapping);
  assert.ok(!compiled(plain).fragmentShader.includes('fieldHaze'));
});
