// What moves on the HQ (#241): the gantry, the radar and the flag (the Mule on the stocks is gone, #294) (src/render/hq_look.js) and how base_view.js draws the real
// model: the doors from its near level, where doors.js says; the repair door's two nodes can be left out; the launcher where the sim fires from.
import test from 'node:test';
import { BEATS } from '../src/render/hq_climax.js';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { fixtureLevel } from '../tools/level_fixture.js';
import { GANTRY, gantryAt, hqLook } from '../src/render/hq_look.js';
import { BUILDINGS, matchModelNames, modelName } from '../src/render/model_files.js';
import { DOORS } from '../src/sim/doors.js';
import { nodeTriangles, readGlb } from './helpers/glb.js';

register('./helpers/three_loader.mjs', import.meta.url);
const THREE = await import('three');
const { createBaseView } = await import('../src/render/base_view.js');
const LEVELS = [1, 2, 3].map((l) => modelName(BUILDINGS, 'base_hq', l));
const nodesOf = (name) => readGlb(name).json.nodes.filter((n) => n.mesh !== undefined);

test('the gantry starts at its rest, visits both ends, never jumps or leaves its rails, and comes back', () => {
  let last = gantryAt(0), lo = 0, hi = 0;
  assert.equal(last, 0);
  for (let t = 0; t < 60; t += 0.05) {
    const u = gantryAt(t);
    assert.ok(Math.abs(u - last) < 0.06, `${t}: ${last} -> ${u}`);
    lo = Math.min(lo, u); hi = Math.max(hi, u); last = u;
  }
  assert.ok(Math.abs(lo - GANTRY.from) < 1e-3 && Math.abs(hi - GANTRY.to) < 1e-3, `${lo} .. ${hi}`);
});

test('the yard works while the HQ builds; nothing for an unknown queue or a ruin', () => {
  assert.deepEqual(hqLook({ queue: ['light'] }), { works: true });
  assert.deepEqual(hqLook({ queue: [] }), { works: false });
  assert.deepEqual(hqLook(null), { works: false });
  assert.deepEqual(hqLook({ queue: ['light'] }, true), { works: false });
});

test('every level has the moving nodes at the same pivots; the doors and the repair opening are in the near one', () => {
  const at = (name) => Object.fromEntries(nodesOf(name).map((n) => [n.name, (n.translation ?? [0, 0, 0]).map((v) => Math.round(v * 1000) / 1000 + 0)]));
  const [near, medium, far] = LEVELS.map(at);
  assert.deepEqual(Object.keys(near).sort(), ['base', 'door_build', 'door_repair', 'door_salvage', 'flag', 'gantry', 'launcher', 'launcher_head', 'lights', 'new_mule', 'opening_repair', 'radar']);
  for (const l of [medium, far]) {
    assert.deepEqual(Object.keys(l).sort(), ['base', 'flag', 'gantry', 'launcher', 'launcher_head', 'lights', 'new_mule', 'radar']);
    for (const k of Object.keys(l)) assert.deepEqual(l[k], near[k], k);
  }
  // the launcher: hq_defence.js MOUNT, the trunnion 1.05 m above the pivot (a child node)
  assert.deepEqual(near.launcher, [-3.4, 4.36, 0]);
  assert.deepEqual(near.launcher_head, [0, 1.05, 0]);
});

test('without the repair door\'s two nodes the yard\'s outer wall is whole behind them', () => {
  // triangles of the base whose plane is the wall's outer face (glTF z = -7.55): they must cover the opening's 4 x 4.4 m
  const z = -7.55, hit = (x, y) => nodeTriangles(LEVELS[0], 'base').some((t) => {
    if (!t.p.every((q) => Math.abs(q[2] - z) < 0.02)) return false;
    const s = t.p.map((a, i) => { const b = t.p[(i + 1) % 3]; return (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]); });
    return s.every((v) => v >= -1e-6) || s.every((v) => v <= 1e-6);
  });
  for (let x = -4.8; x <= -1.2; x += 0.4) for (let y = 1.2; y <= 4.4; y += 0.4) assert.ok(hit(x, y), `a hole at ${x.toFixed(1)}, ${y.toFixed(1)}`);
});

function build() {
  const level = fixtureLevel();
  level.height.data.fill(0);
  const hq = { id: 200000, side: 0, kind: 'hq', x: 100, z: 140, dir: 0, heading: 0.4, length: 12, width: 16, height: 3.6, hp: 1500, built: 1, ruin: false };
  const node = (n) => { const g = new THREE.BoxGeometry(1, 1, 1); g.userData.node = n.name; return g; };
  const models = new Map(matchModelNames(BUILDINGS, 'base_hq').map((name) => {
    const list = nodesOf(name), world = (n) => { const m = new THREE.Matrix4().makeTranslation(...(n.translation ?? [0, 0, 0])); const up = list.find((p) => p.children?.some((c) => readGlb(name).json.nodes[c].name === n.name)); return up ? world(up).multiply(m) : m; };
    return [name, { name, parts: list.map((n) => ({ name: n.name, geometry: node(n), matrix: world(n) })) }];
  }));
  const movers = new Set(), view = createBaseView({ shadows: 'high', staticCaster() {}, dropCaster() {}, invalidateShadow() {}, addMover: (o) => { movers.add(o); return () => movers.delete(o); } }, level, models);
  view.update([hq]);
  return { hq, view, movers };
}
const meshesOf = (view, node) => { const out = []; view.group.traverse((o) => { if (o.isMesh && o.geometry.userData.node === node) out.push(o); }); return out; };

test('base view: the doors hang where doors.js has them, once, and roll up; a ruin hides them and the flag', () => {
  const { hq: b, view } = build();
  for (const [i, d] of DOORS.entries()) {
    const list = meshesOf(view, `door_${d.name}`);
    assert.equal(list.length, 1, d.name);
    const p = list[0].position, du = p.x - b.x, dv = p.z - b.z, c = Math.cos(b.heading), s = Math.sin(b.heading), u = du * c + dv * s, v = -du * s + dv * c;
    assert.ok(Math.hypot(u - d.u, v - d.v) < 0.2, `${d.name}: ${u.toFixed(2)}, ${v.toFixed(2)}`);
    const open = [0, 0, 0]; open[i] = 1;
    for (let k = 0; k < 60; k++) view.update([b], 0.1, new Map([[b.id, open]]));
    assert.ok(list[0].scale.y < 0.1, `${d.name} rolls up`);
  }
  assert.equal(meshesOf(view, 'opening_repair').length, 0, 'no repair door since #242 (the repair bay): no hole in the wall');
  const shut = meshesOf(view, 'door_salvage');
  assert.equal(shut.length, 1, 'the salvage door stays, shut (#294: no Mule passes it)');
  for (let k = 0; k < 20; k++) view.update([b], 0.1, new Map([[b.id, [1, 1, 1]]]));
  assert.ok(shut[0].visible && shut[0].scale.y === 1, 'it never rolls up');
  view.update([{ ...b, ruin: true, hp: 0 }], 0.1);
  for (const n of ['door_build', 'door_salvage', 'door_repair', 'opening_repair', 'flag', 'lights']) assert.ok(meshesOf(view, n).every((m) => !m.visible), n);
});

test('base view: while a unit is built the gantry rolls in every level; then it stops; the Mule on the stocks is never drawn (#294)', () => {
  const { hq, view, movers } = build();
  const g = meshesOf(view, 'gantry'), m = meshesOf(view, 'new_mule'), x = g[0].position.x;
  assert.equal(g.length, 3);
  assert.equal(m.length, 0, 'no Mule on the stocks');
  view.update([hq], 1, null, null, { side: 1, build: { queue: ['light'] } }); // the other side's queue
  assert.ok(g[0].position.x === x && !view.animating);
  for (let k = 0; k < 5; k++) view.update([hq], 0.1, null, null, { side: 0, build: { queue: ['light'] } });
  assert.ok(view.animating);
  assert.ok(g.every((o) => Math.abs(o.position.x - g[0].position.x) < 1e-9) && g[0].position.x !== x);
  const stop = g[0].position.x;
  view.update([hq], 0.1, null, null, { side: 0, build: { queue: [] } });
  assert.ok(g[0].position.x === stop);
  assert.equal(movers.size, 3, 'the gantry of each level casts live');
  view.update([]);
  assert.equal(movers.size, 0);
});

test('base view: an HQ that rises has no flag or light yet and its doors are shut away; finished, it is lit; remembered under the fog, nothing moves', () => {
  const { hq, view } = build(), rising = { ...hq, id: 200001, built: 0.5 }, yard = { side: 0, build: { queue: ['light'] } };
  view.reset();
  view.update([rising], 0.1, null, null, yard);
  for (const n of ['flag', 'lights', 'door_build']) assert.ok(meshesOf(view, n).length > 0 && meshesOf(view, n).every((m) => !m.visible), n);
  view.update([{ ...rising, built: 1 }], 0.1, null, null, yard);
  for (const n of ['flag', 'lights', 'door_build']) assert.ok(meshesOf(view, n).every((m) => m.visible), n);
  const radar = meshesOf(view, 'radar')[0], at = radar.rotation.y;
  view.update([{ ...rising, built: 1, memory: true }], 1);
  assert.equal(radar.rotation.y, at);
  assert.ok(meshesOf(view, 'lights').every((m) => m.visible), 'lit as last seen');
});

// #255: the HQ's ruin is a model of its own
async function falling() {
  const { ruinName } = await import('../src/render/model_files.js');
  const { HQ_FALL } = await import('../src/render/base_view.js');
  const level = fixtureLevel();
  level.height.data.fill(0);
  const hq = { id: 200000, side: 0, kind: 'hq', x: 100, z: 140, dir: 0, heading: 0.4, length: 12, width: 16, height: 3.6, hp: 1500, built: 1, ruin: false };
  const box = (node) => { const g = new THREE.BoxGeometry(1, 1, 1); g.userData.node = node; return g; }, parts = (...names) => names.map((name) => ({ name, geometry: box(name), matrix: new THREE.Matrix4() }));
  const models = new Map([...matchModelNames(BUILDINGS, 'base_hq').map((n) => [n, { name: n, parts: parts('base', 'flag', 'lights', 'gantry', 'new_mule', 'launcher', 'launcher_head') }]),
    ...[1, 3].map((l) => [ruinName('base_hq', l), { parts: [{ name: 'base', geometry: box('ruin'), matrix: new THREE.Matrix4() }] }])]);
  const movers = new Set(), casters = new Set(), blasts = [];
  const view = createBaseView({ shadows: 'high', staticCaster: (m) => casters.add(m), dropCaster: (m) => casters.delete(m), invalidateShadow() {}, addMover: (o) => { movers.add(o); return () => movers.delete(o); } }, level, models);
  const shown = (node) => { let n = 0; view.group.traverseVisible((o) => { if (o.isMesh && o.geometry.userData.node === node) n++; }); return n; };
  const frame = (s, dt = 1 / 60) => { view.update([s], dt); view.dress({ blast: (b) => blasts.push(b) }); };
  return { hq, view, models, movers, casters, blasts, shown, frame, HQ_FALL, ruinName };
}

test('base view: an HQ that falls (#355): small blasts while it stands dark, then the big one, in which it comes down into its ruin in steps; then only the ruin is left, still', async () => {
  const v = await falling(), dead = { ...v.hq, ruin: true, hp: 0 };
  v.frame(v.hq);
  const standing = v.view.group.children[0].children[0];
  v.view.onEvents([{ type: 'destroyed', id: v.hq.id }]);
  v.frame(dead);
  assert.equal(v.blasts.length, 1, 'the first at once');
  let y = standing.position.y, steps = 0;
  for (let t = 1 / 60; t < v.HQ_FALL.hold + v.HQ_FALL.drop + 0.1; t += 1 / 60) {
    v.frame(dead);
    const big = v.blasts.some((b) => b.big);
    assert.ok(v.shown('base') > 0 || v.shown('ruin') > 0);
    assert.equal(v.shown('lights') + v.shown('new_mule'), 0); // new_mule: never drawn (#294)
    if (!big) { assert.equal(standing.position.y, y, 'it stands until the big one'); assert.equal(v.shown('ruin'), 0); assert.ok(v.view.animating, 'the page keeps drawing'); }
    assert.ok(standing.position.y <= y && y - standing.position.y < 0.6, 'never vanishes in one frame');
    if (standing.position.y < y) { steps++; assert.ok(big && v.view.animating); }
    y = standing.position.y;
  }
  assert.ok(steps > 45);
  assert.deepEqual(v.blasts.map((b) => b.t), BEATS.map((b) => b.t), 'each once');
  assert.ok(v.blasts.every((b) => Math.hypot(b.x - v.hq.x, b.z - v.hq.z) < 9));
  assert.equal(v.shown('base') + v.shown('flag') + v.shown('gantry'), 0);
  assert.equal(v.shown('ruin'), 2);
  assert.equal(v.movers.size, 0);
  assert.equal(v.casters.size, 2, 'only the ruin casts');
  assert.equal(v.view.animating, false);
  v.frame(dead);
  assert.equal(v.view.beats.length, 0);
  v.view.update([]);
  assert.equal(v.casters.size, 0);
});

test('base view: an HQ that falls while the page draws nothing for a while still gives every blast; a half-built one gives less, and no higher than it stood', async () => {
  const v = await falling(), dead = { ...v.hq, ruin: true, hp: 0 };
  v.frame(v.hq);
  v.view.onEvents([{ type: 'destroyed', id: v.hq.id }]);
  v.frame(dead);
  v.frame(dead, 9);
  assert.deepEqual(v.blasts.map((b) => b.t), BEATS.map((b) => b.t));
  assert.deepEqual([v.shown('base'), v.shown('ruin'), v.view.animating], [0, 2, false]);
  const w = await falling(), half = { ...w.hq, built: 0.3 };
  w.frame(half);
  w.view.onEvents([{ type: 'destroyed', id: w.hq.id }]);
  for (let t = 0; t < w.HQ_FALL.hold + w.HQ_FALL.drop + 0.1; t += 1 / 60) w.frame({ ...half, ruin: true, hp: 0 });
  assert.equal(w.blasts.length, BEATS.length);
  assert.ok(w.blasts.every((b, i) => b.size < v.blasts[i].size && b.up <= v.blasts[i].up * 0.3 + 1e-9));
});

test('base view: the HQ of a player who never saw it falls in sight all the same: the result shows it to him as a ruin, and its event comes with it or a moment later', async () => {
  for (const wait of [0, 0.15]) {
    const v = await falling(), dead = { ...v.hq, ruin: true, hp: 0 }; // never drawn before
    if (!wait) v.view.onEvents([{ type: 'destroyed', id: v.hq.id }]);
    v.frame(dead);
    assert.ok(v.shown('base') > 0 && v.shown('ruin') === 0, 'it stands');
    for (let t = 0; t < wait; t += 1 / 60) v.frame(dead);
    if (wait) v.view.onEvents([{ type: 'destroyed', id: v.hq.id }]);
    for (let t = 0; t < v.HQ_FALL.hold + v.HQ_FALL.drop + 0.1; t += 1 / 60) v.frame(dead);
    assert.equal(v.blasts.length, BEATS.length, `the event ${wait} s after the list`);
    assert.deepEqual([v.shown('base'), v.shown('ruin')], [0, 2]);
  }
});

test('base view: an HQ whose event was dropped (a reconnect) is the ruin after FALL.wait, without a blast; without the ruin model it is the burnt HQ', async () => {
  const v = await falling(), dead = { ...v.hq, ruin: true, hp: 0 };
  for (let t = 0; t < v.HQ_FALL.wait + 0.05; t += 1 / 60) v.frame(dead);
  assert.deepEqual([v.shown('base'), v.shown('ruin'), v.blasts.length, v.view.animating], [0, 2, 0, false], 'a ruin at first sight');
  const late = await falling();
  late.frame(late.hq);
  for (let t = 0; t < 0.5; t += 1 / 60) late.frame({ ...dead, memory: true });
  assert.deepEqual([late.shown('base'), late.shown('ruin'), late.blasts.length], [0, 2, 0]);
  v.models.delete(v.ruinName('base_hq', 3));
  const old = createBaseView({ shadows: 'high', staticCaster() {}, dropCaster() {}, invalidateShadow() {}, addMover: () => () => {} }, fixtureLevel(), v.models);
  old.update([dead]);
  let burnt = 0; old.group.traverseVisible((o) => { if (o.isMesh && o.geometry.userData.node === 'base') burnt += o.material.userData.own.uChar.value; });
  assert.equal(burnt, 3);
});
