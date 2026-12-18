// The Tank Works and the Plant (#240; tools/blender/kit/power_buildings.py) as the power task will load them: three levels inside their limits, the
// nodes that move or go dark, the flag with the player's sticker, one mask for the three levels, and what the game shows per state (power_look.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { BUILDINGS, modelName, maskName } from '../src/render/model_files.js';
import { CRANE, LAMP, POWER_MODELS, craneAt, lampPulse, powerLook, worldOf } from '../src/render/power_look.js';
import { FX_PRESET, K, createFx, emitChimney, setThin, stepFx } from '../src/render/combat_fx.js';
import { nodeTriangles, readGlb, readMask } from './helpers/glb.js';

const LIMITS = { tank_works: [8000, 2900, 1000], plant: [6000, 2500, 900] }; // the Tank Works with its level 2 bay (#249)
const STILL = { tank_works: ['base', 'lvl2', 'lights', 'flag', 'door_build', 'door_repair', 'crane_bridge', 'crane_trolley'], plant: ['base', 'lights', 'flag'] };
const FOOT = { tank_works: [7, 6], plant: [5, 5] };
const name = (id, lod) => modelName(BUILDINGS, id, lod);
const nodes = (n) => readGlb(n).json.nodes.filter((x) => x.mesh !== undefined);
const all = (n) => nodes(n).flatMap((x) => nodeTriangles(n, x.name));
const origin = (n, node) => nodes(n).find((x) => x.name === node).translation ?? [0, 0, 0];

for (const id of Object.keys(LIMITS)) {
  test(`${id}: lod1, lod2 and lod3 inside their triangles, each lighter than the one before`, () => {
    const tris = [1, 2, 3].map((lod) => all(name(id, lod)).length);
    tris.forEach((n, i) => assert.ok(n <= LIMITS[id][i] && n > LIMITS[id][i] * 0.5, `lod${i + 1}: ${n} of ${LIMITS[id][i]}`));
    assert.ok(existsSync(new URL(`../assets/ui/buildings/${id}.png`, import.meta.url)), 'the buy picture');
  });

  test(`${id}: its nodes`, () => {
    for (const lod of [1, 2]) assert.deepEqual(nodes(name(id, lod)).map((n) => n.name).sort(), [...STILL[id]].sort());
    assert.deepEqual(nodes(name(id, 3)).map((n) => n.name).sort(), ['base', 'flag', 'lights', ...(id === 'tank_works' ? ['lvl2'] : [])]);
  });

  if (id === 'tank_works') test('tank_works: the level 2 bay (#249) in every level, at most 1000 triangles near, level 1 as before (at most 7000)', () => {
    const l2 = [1, 2, 3].map((lod) => nodeTriangles(name(id, lod), 'lvl2').length);
    assert.ok(l2.every((n) => n > 0), `lvl2 ${l2}`);
    assert.ok(l2[0] <= 1000 && all(name(id, 1)).length - l2[0] <= 7000, `near: level 2 ${l2[0]}`);
    assert.ok(l2[0] > l2[1] && l2[1] > l2[2]);
  });

  test(`${id}: stands on its footprint and under the height power_look.js gives`, () => {
    for (const lod of [1, 2, 3]) {
      for (const t of nodes(name(id, lod)).filter((n) => n.name !== 'flag').flatMap((n) => nodeTriangles(name(id, lod), n.name).map((x) => ({ ...x, o: n.translation ?? [0, 0, 0] })))) {
        for (const p of t.p) {
          assert.ok(p[1] <= POWER_MODELS[id].height, `${p[1]} high`);
          if (p[1] > 0.2) assert.ok(Math.abs(p[0]) < FOOT[id][0] + 0.6 && Math.abs(p[2]) < FOOT[id][1] + 0.6, `${p} outside the footprint`);
        }
      }
    }
  });

  test(`${id}: the flag: the player's colour with a clean 0..1 UV on both faces, the sticker in front of it, not mirrored`, () => {
    for (const lod of [1, 2, 3]) {
      const tris = nodeTriangles(name(id, lod), 'flag'), cloth = tris.filter((t) => t.part === 6), sticker = tris.filter((t) => t.part === 0);
      assert.equal(cloth.length + sticker.length, tris.length);
      assert.equal(sticker.length > 0, lod < 3);
      const us = cloth.flatMap((t) => t.uv0);
      for (const k of [0, 1]) { assert.ok(Math.min(...us.map((u) => u[k])) < 1e-3); assert.ok(Math.max(...us.map((u) => u[k])) > 1 - 1e-3); }
      for (const t of tris) {
        // u to the right and v up (TEXCOORD_1; TEXCOORD_0 counts v down) as seen from the face's own side: the same turn as the corners
        const turn = (q) => (q[1][0] - q[0][0]) * (q[2][1] - q[0][1]) - (q[2][0] - q[0][0]) * (q[1][1] - q[0][1]);
        if (t.part === 0) { assert.ok(turn(t.uv1) > 0); for (const u of t.uv1) assert.ok(u[0] >= 4 - 1e-4 && u[0] <= 5 + 1e-4 && u[1] >= -1e-4 && u[1] <= 1 + 1e-4); } else { assert.ok(turn(t.uv0) < 0); assert.ok(t.uv1.every((u) => u[0] < 0)); }
      }
    }
  });

  test(`${id}: the player's colour is also on the building itself, on little of it`, () => {
    // without the level faces (a round band's discs lie hidden inside the drum); of what a camera sees it is 1.3 to 2.7 %, the flag not counted
    const area = (t) => { const [a, b, c] = t.p, u = [0, 1, 2].map((k) => b[k] - a[k]), v = [0, 1, 2].map((k) => c[k] - a[k]); return Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2; };
    for (const lod of [1, 2, 3]) {
      const tris = nodeTriangles(name(id, lod), 'base'), sum = (l) => l.reduce((s, t) => s + area(t), 0);
      const share = sum(tris.filter((t) => t.part === 6 && Math.max(...t.p.map((p) => p[1])) - Math.min(...t.p.map((p) => p[1])) > 1e-3)) / sum(tris);
      assert.ok(share > 0.005 && share < 0.05, `lod${lod}: ${(share * 100).toFixed(1)} %`);
    }
  });

  test(`${id}: one opaque mask of 1024 px, without camo`, async () => {
    const m = await readMask(`${maskName(BUILDINGS, id, 1)}.png`);
    assert.deepEqual([m.width, m.height], [1024, 1024]);
    for (let i = 0; i < m.data.length; i += m.data.length / (m.width * m.height)) if (m.data[i] !== 0) assert.fail('R is not 0');
  });
}

test('the Tank Works\' doors hang where the Workshop\'s do', () => {
  for (const door of ['door_build', 'door_repair']) origin(name('tank_works', 1), door).forEach((v, k) => assert.ok(Math.abs(v - origin(name('workshop', 1), door)[k]) < 0.11, `${door} ${k}`));
});

test('the crane stays on its runway, stops without power, and starts and ends every trip slowly', () => {
  let last = craneAt(0), fastest = 0;
  for (let t = 0.05; t < 120; t += 0.05) {
    const c = craneAt(t);
    assert.ok(c.u >= CRANE.from - 1e-9 && c.u <= CRANE.to + 1e-9 && Math.abs(c.v) <= CRANE.sway);
    fastest = Math.max(fastest, Math.abs(c.u - last.u) / 0.05);
    last = c;
  }
  assert.ok(fastest < CRANE.speed * 1.6, `${fastest} m/s`);
});

test('what a power building shows: a Plant works only while it feeds a building, a Tank Works while it has power; never rising or as a ruin', () => {
  const off = { works: false, lights: false, flag: true, drop: 0 }, on = { ...off, works: true, lights: true };
  assert.deepEqual(powerLook('plant', { built: 1, feeds: 2 }), on);
  assert.deepEqual(powerLook('plant', { built: 1, feeds: 0 }), off, 'no cable, or a cut one');
  assert.deepEqual(powerLook('plant', { built: 1 }), off, 'nothing known: not at work');
  assert.deepEqual(powerLook('plant', { built: 0.9, feeds: 1 }), off);
  assert.deepEqual(powerLook('tank_works', { built: 1, powered: true }), on);
  assert.deepEqual(powerLook('tank_works', { built: 1, powered: false }), off);
  assert.deepEqual(powerLook('tank_works', { built: 0.4, powered: true }), off);
  for (const id of ['plant', 'tank_works']) {
    const ruin = powerLook(id, { built: 1, ruin: true, powered: true, feeds: 3 });
    assert.deepEqual([ruin.works, ruin.lights, ruin.flag], [false, false, false]);
    assert.ok(ruin.drop > 0);
  }
});

test('the working lamp: about once in two seconds, never quite dark, over its glass in every level; no red lamps', () => {
  const levels = Array.from({ length: 200 }, (_, k) => lampPulse(k * LAMP.period / 200));
  assert.ok(Math.max(...levels) > 0.99 && Math.min(...levels) >= LAMP.low - 1e-9 && Math.min(...levels) < LAMP.low + 0.02);
  assert.ok(Math.abs(lampPulse(0.3) - lampPulse(0.3 + LAMP.period)) < 1e-9);
  for (const [id, m] of Object.entries(POWER_MODELS)) {
    for (const lod of [1, 2, 3]) { // the glass stands where the light is drawn, and nothing of the base but its own cap is higher there
      const near = nodeTriangles(name(id, lod), 'base').flatMap((t) => t.p).filter((p) => Math.hypot(p[0] - m.lamp.u, p[2] - m.lamp.v) < 0.35 && p[1] > m.lamp.y - 1);
      const top = Math.max(...near.map((p) => p[1]));
      assert.ok(top > m.lamp.y && top < m.lamp.y + 0.35, `${id} lod${lod}: ${top}`);
    }
  }
});

test('worldOf: u along the heading, v to its right, y over the floor', () => {
  const p = worldOf({ u: 2, v: 1, y: 3 }, { x: 10, z: 20, heading: Math.PI / 2 }, 5);
  for (const [k, v] of Object.entries({ x: 9, y: 8, z: 22 })) assert.ok(Math.abs(p[k] - v) < 1e-9, k);
});

test('a chimney: six Plants and six Tank Works at once stay inside the lane on every preset, the steam rises well over the rim and drifts with the wind', () => {
  const rng = (s) => () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  for (const preset of Object.values(FX_PRESET)) {
    const fx = createFx({ scale: preset.scale }), rand = rng(7), lane = fx.matte.lanes.chimney;
    setThin(fx, preset.thinFloor);
    let most = 0;
    for (let t = 0; t < 30; t += 0.05) {
      for (let k = 0; k < 6; k++) { emitChimney(fx, { x: k * 100, y: 6.1, z: 0, r: 1.35, tone: 'steam' }, 0, 0.05, rand); emitChimney(fx, { x: k * 100, y: 12, z: 50, r: 0.66, tone: 'stack' }, 0, 0.05, rand); }
      stepFx(fx, 0.05, rand);
      most = Math.max(most, fx.matte.kind.slice(lane.start, lane.start + lane.size).filter((k) => k >= 0).length);
    }
    assert.ok(most < lane.size, `${most} of ${lane.size}`);
    if (preset.scale < 1) continue;
    let top = 0, drift = 0;
    for (let i = lane.start; i < lane.start + lane.size; i++) if (fx.matte.kind[i] === K.steam) { top = Math.max(top, fx.matte.y[i]); drift = Math.max(drift, fx.matte.x[i] - Math.round(fx.matte.x[i] / 100) * 100); }
    assert.ok(top > 14 && top < 30, `${top} m high`);
    assert.ok(drift > 2, `${drift} m with the wind`);
  }
});
