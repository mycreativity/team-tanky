// The buildings in the game with their paint masks (Task 12): the names of the masks the views load are exactly the
// building mask files there are; the HQ (base_view.js) draws its model's own launcher (nodes `launcher`, which yaws, and
// `launcher_head`, which tips and kicks back), masked like the rest of the building.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { register } from 'node:module';
import { fixtureLevel } from '../tools/level_fixture.js';

register('./helpers/three_loader.mjs', import.meta.url);
const THREE = await import('three');
const { BUILDINGS, modelName, maskName, ruinName } = await import('../src/render/model_files.js');
const { structureMaskNames } = await import('../src/render/structure_view.js');
const { createBaseView, baseMaskNames, baseModelNames } = await import('../src/render/base_view.js');

test('the building masks the views load (structureMaskNames, baseMaskNames) are exactly the building mask files there are', () => {
  const names = [...structureMaskNames(), ...baseMaskNames()].sort();
  const dir = new URL('../assets/models/buildings/', import.meta.url);
  const files = fs.readdirSync(dir).flatMap((id) => fs.readdirSync(new URL(`${id}/`, dir)).filter((f) => f.endsWith('_lod1_mask.png')).map((f) => `buildings/${id}/${f.slice(0, -4)}`));
  assert.deepEqual(names, files.sort());
});

/** A small box geometry in the kit format (colour, _part, uv). */
function box(size = 1) {
  const g = new THREE.BoxGeometry(size, size, size).toNonIndexed();
  const n = g.getAttribute('position').count;
  g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3).fill(1), 3));
  g.setAttribute('_part', new THREE.BufferAttribute(new Float32Array(n), 1));
  return g;
}

test('base view: the HQ draws its model\'s launcher (yaw) and launcher_head (pitch) at their node positions, in the masked material', () => {
  const level = fixtureLevel(), hq = { id: 200000, side: 0, kind: 'hq', x: 100, z: 140, dir: 0, heading: 0, length: 12, width: 16, height: 3.6, hp: 1500, built: 1, ruin: false };
  const pivot = new THREE.Vector3(-3.4, 4.36, 0), trunnion = new THREE.Vector3(-3.4, 5.41, 0);
  const at = (v) => new THREE.Matrix4().makeTranslation(v.x, v.y, v.z);
  const lod = (suffix) => ({
    name: `base_hq_lod${suffix}`,
    parts: [{ name: 'base', geometry: box(10), matrix: at(new THREE.Vector3()) }, { name: 'launcher', geometry: box(1), matrix: at(pivot) },
      { name: 'launcher_head', geometry: box(0.5), matrix: at(trunnion) }],
  });
  const near = lod(1), far = lod(2);
  const mask = new THREE.Texture();
  const models = new Map([[modelName(BUILDINGS, 'base_hq', 1), near], [modelName(BUILDINGS, 'base_hq', 2), far], [maskName(BUILDINGS, 'base_hq', 1), mask]]);
  const stage = { shadows: 'off', staticCaster() {}, invalidateShadow() {}, dropCaster() {}, addMover: () => () => {} };
  const view = createBaseView(stage, level, models, { lod3: { units: [], buildings: [] } });
  view.update([hq]);
  const meshes = [];
  view.group.traverse((o) => { if (o.isMesh) meshes.push(o); });
  const byGeometry = (g) => meshes.filter((m) => m.geometry === g);
  for (const m of [near, far]) {
    const [base] = byGeometry(m.parts[0].geometry), [yaw] = byGeometry(m.parts[1].geometry), [head] = byGeometry(m.parts[2].geometry);
    assert.ok(base && yaw && head, `${m.name}: the base, launcher and launcher_head are drawn`);
    assert.equal(base.material.userData.own.uMask.value, mask, 'the building is masked');
    assert.equal(yaw.material, base.material, 'the launcher in the building\'s material');
    assert.equal(head.material, base.material, 'the launcher head in the building\'s material');
    assert.ok(head.parent.parent === yaw.parent, 'the head tips inside the yawing pivot');
    assert.ok(yaw.parent.position.distanceTo(pivot) < 1e-6, 'the yaw pivot at the launcher node');
    assert.ok(head.parent.position.distanceTo(trunnion.clone().sub(pivot)) < 1e-6, 'the trunnion at the head node, relative to the pivot');
  }
  // its shot snaps the launcher onto the target and kicks it; it tips to the launch pitch, the kick eases back to the trunnion
  view.onEvents([{ type: 'shot', id: hq.id, x: 100, y: 5, z: 140, to: { x: 100, y: 0, z: 180 }, flight: 1, arc: 8 }]);
  view.update([hq], 0.05);
  const [yaw] = byGeometry(near.parts[1].geometry), [head] = byGeometry(near.parts[2].geometry);
  assert.ok(Math.abs(yaw.parent.rotation.y + Math.PI / 2) < 1e-6, `yaw ${yaw.parent.rotation.y}`);
  assert.ok(head.parent.position.x < trunnion.x - pivot.x, 'a launch kicks the head back');
  for (let k = 0; k < 40; k++) view.update([hq], 0.05);
  assert.ok(head.parent.rotation.z > 0.3, 'the head tips up');
  assert.ok(Math.abs(head.parent.position.x - (trunnion.x - pivot.x)) < 1e-6, 'the kick settles at the trunnion');
  view.update([]);
  assert.equal(view.group.children.length, 0, 'an HQ nobody knows any more is not drawn');
  view.dispose();
});

test('the tank material draws marked metal (_part 7, the buildings): the mask\'s G and B on its own colour, only with a mask', async () => {
  const { createTankMaterial } = await import('../src/render/tank_view.js');
  const m = createTankMaterial({}, 0, new THREE.Texture());
  const shader = {
    uniforms: {},
    vertexShader: '#include <begin_vertex>\n#include <defaultnormal_vertex>\n',
    fragmentShader: '#include <lights_fragment_begin>\n#include <lights_fragment_maps>\n#include <lights_fragment_end>\n',
  };
  m.onBeforeCompile(shader);
  assert.match(shader.vertexShader, /vTankMarked = part == 7\.0/);
  const f = shader.fragmentShader;
  const mask = f.indexOf('if (uHasMask > 0.5)'), g = f.indexOf('markedG = mix('), use = f.indexOf('if (vTankMarked > 0.5)');
  assert.ok(mask >= 0 && g > mask && use > g, 'G and B read inside the mask branch, applied to marked metal after the paint');
  assert.match(f, /float markedG = 1\.0, markedWear = 0\.0/, 'without a mask: no change');
});

// #238: a building with an lod3 has three levels in its THREE.LOD (near, medium from the mid switch, far at 300 m), each switch with a band;
// one without has the two it had, the far one with no band.
test('structure view: a model with an lod3 has near, medium and far in its LOD, the medium switch settable; without one two levels as before', async () => {
  const { createStructureView } = await import('../src/render/structure_view.js');
  const { LOD_DISTANCE, LOD3_PHONE_MID, LOD3_PHONE_FAR, lod3DistancesFor, viewDistanceFor } = await import('../src/render/props_layout.js');
  const fake = (name) => ({ name, parts: [{ name: 'base', geometry: box(4), matrix: new THREE.Matrix4() }, { name: 'head', geometry: box(1), matrix: new THREE.Matrix4() }] });
  const loadModel = async (name) => fake(name);
  const turret = { id: 7, side: 0, kind: 'gunTurret', x: 100, z: 140, heading: 0, hp: 100, built: 1, ruin: false, level: 1, upgrade: 0, length: 4, width: 4, height: 3 };
  const levelsOf = async (lod3) => {
    const view = createStructureView(fixtureLevel(), null, { uniforms: {} }, { lod3, loadModel });
    await new Promise((r) => setTimeout(r, 20)); // the models and masks load
    view.update([turret], null, 0);
    const lod = view.group.children.find((o) => o.isLOD);
    return { view, lod };
  };
  const two = await levelsOf({ units: [], buildings: [] });
  assert.deepEqual(two.lod.levels.map((l) => [l.distance, l.hysteresis]), [[0, 0], [LOD_DISTANCE, 0]]);
  two.view.setLod3Distances(120, 200); // no effect without an lod3
  assert.deepEqual(two.lod.levels.map((l) => l.distance), [0, LOD_DISTANCE]);
  const three = await levelsOf({ units: [], buildings: ['turret_gun'] });
  assert.deepEqual(three.lod.levels.map((l) => [l.distance, l.hysteresis]), [[0, 0], [LOD3_PHONE_MID, 0.05], [LOD3_PHONE_FAR, 0.05]]);
  assert.ok(three.lod.levels.every((l) => l.object.children.length > 0), 'every level draws its own model');
  // the phone (852 x 393, pixel ratio 2) in the valley's views 50, 90, 130 and 200 m wide: near, near or medium, medium, far
  const aspect = 852 / 393, phone = lod3DistancesFor('screen', 786, aspect);
  three.view.setLod3Distances(phone.mid, phone.far);
  assert.deepEqual(three.lod.levels.map((l) => l.distance), [0, 80, 140]);
  const here = new THREE.Vector3().setFromMatrixPosition(three.lod.matrixWorld);
  const cam = new THREE.PerspectiveCamera(30, aspect, 1, 5000);
  const at = (d) => { cam.position.set(here.x, here.y + d, here.z + 0.01); cam.lookAt(here); cam.updateMatrixWorld(true); three.lod.update(cam); return three.lod.getCurrentLevel(); };
  const picked = [50, 90, 130, 200].map((w) => at(viewDistanceFor(w, aspect)));
  assert.deepEqual(picked.map((l) => (l === 0 ? 'near' : l === 1 ? 'mid' : 'far')), ['near', 'near', 'mid', 'far']);
});

test('base view: an HQ model with an lod3 has near, medium and far in its LOD; the switches are settable', async () => {
  const { viewDistanceFor } = await import('../src/render/props_layout.js');
  const level = fixtureLevel();
  const hq = { id: 200000, side: 0, kind: 'hq', x: 100, z: 140, dir: 0, heading: 0, length: 12, width: 16, height: 3.6, hp: 1500, built: 1, ruin: false };
  const lod3 = { units: [], buildings: ['base_hq'] };
  const model = (name) => ({ name, parts: [{ name: 'base', geometry: box(10), matrix: new THREE.Matrix4() }] });
  const names = baseModelNames(lod3);
  const ruin = [1, 3].map((l) => ruinName('base_hq', l)); // #255
  assert.deepEqual(names, [...[1, 2, 3].map((l) => modelName(BUILDINGS, 'base_hq', l)), ...ruin]);
  const none = { units: [], buildings: [] };
  assert.deepEqual(baseModelNames(none), [...[1, 2].map((l) => modelName(BUILDINGS, 'base_hq', l)), ...ruin], 'no lod3 declared: the two files it has');
  assert.deepEqual(baseModelNames(), names, 'the HQ declares one (#241)');
  const stage = { shadows: 'off', staticCaster() {}, invalidateShadow() {}, dropCaster() {}, addMover: () => () => {} };
  const view = createBaseView(stage, level, new Map(names.map((n) => [n, model(n)])), { lod3 });
  const lodOf = (v) => { v.update([hq]); let lod = null; v.group.traverse((o) => { if (o.isLOD) lod = o; }); return lod; };
  const lod = lodOf(view);
  assert.deepEqual(lod.levels.map((l) => l.hysteresis), [0, 0.05, 0.05]);
  view.setLod3Distances(80, 140);
  assert.deepEqual(lod.levels.map((l) => l.distance), [0, 80, 140]);
  const asPhone = (w) => { const c = new THREE.PerspectiveCamera(30, 852 / 393, 1, 5000), h = new THREE.Vector3().setFromMatrixPosition(lod.matrixWorld); c.position.set(h.x, h.y + viewDistanceFor(w, 852 / 393), h.z + 0.01); c.lookAt(h); c.updateMatrixWorld(true); lod.update(c); return lod.getCurrentLevel(); };
  assert.deepEqual([50, 90, 130, 200].map(asPhone), [0, 0, 1, 2]);
  // without it (as today): two levels
  const two = createBaseView(stage, level, new Map(baseModelNames(none).map((n) => [n, model(n)])), { lod3: none });
  assert.deepEqual(lodOf(two).levels.map((l) => l.distance), [0, 300]);
});

// Issue #234: the Tank Works and the Plant with their own models, what shows that they work, and their ruin.
async function powerView({ noRuin = false } = {}) {
  const { createStructureView } = await import('../src/render/structure_view.js');
  const part = (name, y = 0) => ({ name, geometry: box(1), matrix: new THREE.Matrix4().makeTranslation(0, y, 0) });
  const loadModel = async (name) => (noRuin && name.includes('_ruin_') ? Promise.reject(new Error('missing')) : { name, parts: name.includes('_ruin_') ? [part('base')] : name.includes('/turret_') ? [part('base'), part('head', 2)]
    : ['base', 'lights', 'flag', ...(name.includes('tank_works') ? ['lvl2', 'door_build', 'door_repair', 'crane_bridge', 'crane_trolley'] : [])].map((n) => part(n, 2)) });
  const casters = new Set(), movers = new Set();
  const stage = { shadows: 'high', staticCaster: (m) => casters.add(m), dropCaster: (m) => casters.delete(m), invalidateShadow() {}, addMover: (o) => { movers.add(o); return () => movers.delete(o); } };
  const view = createStructureView(fixtureLevel(), stage, null, { loadModel });
  await new Promise((r) => setTimeout(r, 20));
  const out = { chimneys: [], falls: [], more: [] };
  const combat = { setChimneys: (l) => { out.chimneys = l.map((c) => ({ ...c })); }, collapse: (s) => (s.id === undefined ? out.more : out.falls).push(s.id ?? s) };
  const frame = (list, dt = 0.05) => { view.update(list, null, dt); view.dress(combat, null); };
  const shown = (name) => { const list = []; view.group.traverseVisible((o) => { if (o.isMesh && o.userData.q0 && nameOf(o) === name) list.push(o); }); return list; };
  const nameOf = (o) => o.name;
  return { view, frame, out, casters, movers, shown };
}
const building = (kind, over = {}) => ({ id: kind === 'plant' ? 200001 : 200002, side: 0, kind, x: 100, z: 140, dir: 0, heading: 0, hp: 500, built: 1, ruin: false, level: 1, upgrade: 0, powered: true, feeds: 0, length: 10, width: 10, height: 9.8, ...over });

test('structure view: a Plant shows its lights, steam and lamp only while it feeds a building; a Tank Works while it has power, and its crane rolls then', async () => {
  const v = await powerView(), plant = building('plant'), works = building('tankWorks', { x: 140, height: 12.8 });
  v.frame([plant, works]);
  assert.equal(v.shown('lights').length, 3, 'the Tank Works at every level');
  assert.deepEqual(v.out.chimneys.map((c) => c.tone), ['stack']);
  v.frame([{ ...plant, feeds: 2 }, { ...works, powered: false }]);
  assert.deepEqual(v.out.chimneys.map((c) => c.tone), ['steam']);
  assert.ok(Math.abs(v.out.chimneys[0].x - 97.25) < 1e-6, 'at the dome');
  const at = v.shown('crane_bridge')[0].position.x;
  for (let k = 0; k < 20; k++) v.frame([plant, { ...works, powered: false }]);
  assert.equal(v.shown('crane_bridge')[0].position.x, at, 'it stands still without power');
  for (let k = 0; k < 20; k++) v.frame([plant, works]);
  assert.notEqual(v.shown('crane_bridge')[0].position.x, at);
  v.frame([{ ...plant, feeds: 2, memory: true }]);
  assert.deepEqual([v.out.chimneys.length, v.shown('lights').length], [0, 3], 'remembered: lit as last seen, no steam');
  v.frame([{ ...plant, feeds: 2, built: 0.5 }]);
  assert.equal(v.shown('lights').length, 0, 'not while it rises');
});

test('structure view: the Tank Works\' level 2 bay (#249) is hidden at level 1, rises with its scaffold while upgrading, stands and casts at level 2', async () => {
  const v = await powerView(), works = building('tankWorks', { height: 12.8 });
  const scaffolds = () => { let n = 0; v.view.group.traverseVisible((o) => { if (o.isMesh && !o.userData.q0 && o.material?.color?.getHexString?.() === '9a8f7a') n++; }); return n; };
  v.frame([works]);
  assert.equal(v.shown('lvl2').length, 0, 'level 1: no bay');
  const base = scaffolds(), casting = v.casters.size;
  v.frame([{ ...works, upgrade: 0.4 }]);
  assert.equal(v.shown('lvl2').length, 3, 'upgrading: it rises, in every level');
  assert.equal(scaffolds(), base + 1, 'its scaffold stands');
  assert.equal(v.view.animating, true, 'the dust moves');
  v.frame([{ ...works, level: 2 }]);
  assert.equal(v.shown('lvl2').length, 3);
  assert.equal(scaffolds(), base);
  assert.equal(v.casters.size, casting + 3, 'the bay of every level casts once it stands');
  v.frame([{ ...works, level: 1 }]);
  assert.equal(v.shown('lvl2').length, 0, 'a new Tank Works at level 1 (the old one fell): no bay');
});

test('structure view: the old loose rubble lies only round a ruin without a model of its own, not round the HQ\'s (base_view.js draws that ruin)', async () => {
  const added = async (b, o) => { const v = await powerView(o), rubble = () => v.view.group.children.filter((c) => c.type === 'Group' && !c.isLOD).length; v.frame([b]); const n = rubble(); v.frame([{ ...b, ruin: true, hp: 0 }]); return rubble() - n; };
  const ws = building('workshop', { length: 14, width: 12, height: 5 });
  assert.deepEqual([await added(building('hq', { length: 12, width: 16, height: 3.6 })), await added(ws), await added(ws, { noRuin: true })], [0, 0, 1]);
});

test('structure view: a Plant that falls sinks into its ruin inside one burst, its shadow with it; a ruin found later has no burst', async () => {
  const v = await powerView(), plant = building('plant', { feeds: 2 }), ruin = { ...plant, ruin: true, hp: 0, feeds: 0 };
  v.frame([plant]);
  assert.equal(v.casters.size, 3);
  v.view.onEvents([{ type: 'destroyed', id: plant.id, side: 0, kind: 'plant', x: plant.x, z: plant.z }]);
  v.frame([ruin]);
  assert.deepEqual(v.out.falls, [plant.id]);
  assert.equal(v.out.chimneys.length, 0);
  for (let k = 0; k < 8; k++) v.frame([ruin]);
  const lods = v.view.group.children.filter((o) => o.isLOD);
  assert.equal(lods.length, 2, 'both are drawn during the fall');
  assert.ok(lods[0].position.y < lods[1].position.y - 1, 'the standing one on its way down');
  assert.ok(v.movers.has(lods[0]) && v.view.animating);
  for (let k = 0; k < 20; k++) v.frame([ruin]);
  assert.deepEqual(lods.map((l) => l.visible), [false, true]);
  assert.deepEqual([v.casters.size, v.movers.size, v.view.animating, v.out.falls.length], [2, 0, false, 1]);
  v.frame([]);
  assert.deepEqual([v.casters.size, v.view.group.children.filter((o) => o.isLOD).length], [0, 0]);
  const later = await powerView();
  for (let k = 0; k < 10; k++) later.frame([ruin]);
  assert.deepEqual([later.out.falls, later.view.animating], [[], false]);
  assert.deepEqual(later.view.group.children.filter((o) => o.isLOD).map((l) => l.visible), [false, true]);
});

test('structure view: a Workshop falls into its own ruin with its dust over the whole building, then explosions in the roof and the bay; a half-built one bursts lower', async () => {
  for (const built of [1, 0.4]) {
    const v = await powerView(), ws = building('workshop', { length: 14, width: 12, height: 5, built }), ruin = { ...ws, ruin: true, hp: 0 };
    v.frame([ws]);
    v.view.onEvents([{ type: 'destroyed', id: ws.id, side: 0, kind: 'workshop', x: ws.x, z: ws.z }]);
    for (let k = 0; k < 60; k++) v.frame([ruin]);
    const lods = v.view.group.children.filter((o) => o.isLOD);
    assert.deepEqual([v.out.falls, v.out.more.length, lods.map((l) => l.visible)], [[ws.id], 3, [false, true]]);
    assert.ok(v.out.more.filter((b) => b.blast).length === 2 && v.out.more.every((b) => Math.hypot(b.x - ws.x, b.z - ws.z) < 6));
    assert.ok(v.out.more.every((b) => b.height <= 7.4 * built + 1e-9), 'no higher than it stood');
  }
});

test('structure view: a turret falls into its own ruin the same way, with its head; found later it is only the ruin; one whose ruin model is missing keeps the burnt look', async () => {
  for (const kind of ['gunTurret', 'rocketTurret']) {
    const s = building(kind, { id: 200003, turret: 1, length: 4, width: 4, height: 3 }), ruin = { ...s, ruin: true, hp: 0 }, v = await powerView();
    const lods = () => v.view.group.children.filter((o) => o.isLOD), rubble = () => v.view.group.children.filter((o) => o.type === 'Group' && !o.isLOD && o.visible).length;
    v.frame([s]);
    const before = rubble();
    v.view.onEvents([{ type: 'destroyed', id: s.id, side: 0, kind, x: s.x, z: s.z }]);
    for (let k = 0; k < 9; k++) v.frame([ruin]);
    assert.deepEqual([v.out.falls, lods().length], [[s.id], 2], kind);
    assert.ok(lods()[0].position.y < lods()[1].position.y, 'it goes down');
    for (let k = 0; k < 20; k++) v.frame([ruin]);
    assert.deepEqual(lods().map((l) => l.visible), [false, true]);
    assert.equal(lods()[1].rotation.x, 0, 'level');
    assert.deepEqual([v.movers.size, v.casters.size, v.view.animating, v.shown('head').length, rubble()], [0, 2, false, 0, before]);
    v.frame([]);
    assert.deepEqual([lods().length, v.casters.size], [0, 0]);
    const later = await powerView();
    for (let k = 0; k < 5; k++) later.frame([ruin]);
    assert.deepEqual([later.out.falls, later.view.animating, later.view.group.children.filter((o) => o.isLOD).map((l) => l.visible)], [[], false, [false, true]]);
  }
  const v = await powerView({ noRuin: true }), ws = building('workshop', { length: 14, width: 12, height: 5 });
  v.frame([ws]);
  v.view.onEvents([{ type: 'destroyed', id: ws.id, side: 0, kind: 'workshop', x: ws.x, z: ws.z }]);
  for (let k = 0; k < 30; k++) v.frame([{ ...ws, ruin: true, hp: 0 }]);
  assert.deepEqual([v.out.falls, v.view.group.children.filter((o) => o.isLOD).map((l) => l.visible)], [[], [true]]);
});

test('structure view: a Workshop shows its lit glass and green lamp with power only, the annex\'s from level 2; crane and flag move in every level; opening_repair may be missing', async () => {
  const { createStructureView } = await import('../src/render/structure_view.js');
  const names = ['base', 'lvl2', 'crane_arm', 'door_build', 'door_repair', 'lights', 'lights_lvl2', 'flag'];
  const loadModel = async (name) => ({ name, parts: names.map((n) => ({ name: n, geometry: box(1), matrix: new THREE.Matrix4() })) });
  const view = createStructureView(fixtureLevel(), null, null, { lod3: { units: [], buildings: ['workshop'] }, loadModel });
  await new Promise((r) => setTimeout(r, 20));
  const base = { id: 9, side: 0, kind: 'workshop', x: 100, z: 140, heading: 0, hp: 900, built: 1, ruin: false, level: 1, upgrade: 0, length: 14, width: 12, height: 5, powered: true };
  const meshes = (n) => { const out = []; view.group.traverse((o) => { if (o.isMesh && o.name === n) out.push(o); }); return out; };
  const shown = (n) => meshes(n).map((m) => m.visible);
  const lamps = (s, dt = 0.1) => { let l; view.update([s], null, dt); view.dress({ setChimneys() {}, collapse() {} }, null); l = [shown('lights'), shown('lights_lvl2'), shown('crane_arm'), shown('flag')].map((v) => (new Set(v).size === 1 && v.length === 3 ? v[0] : v)); return l; };
  assert.deepEqual(lamps(base), [true, false, false, true], 'level 1 with power');
  assert.deepEqual(lamps({ ...base, powered: false }), [false, false, false, true], 'no power');
  assert.deepEqual(lamps({ ...base, built: 0.5 }), [false, false, false, true], 'rising');
  assert.deepEqual(lamps({ ...base, upgrade: 0.5 }), [true, false, false, true], 'being upgraded: no arm until the mast stands');
  assert.deepEqual(lamps({ ...base, level: 2 }), [true, true, true, true], 'level 2');
  assert.deepEqual(lamps({ ...base, level: 2, upgrade: 0.5 }), [true, true, true, true], 'buying the Rocket rack');
  const turn = meshes('crane_arm').map((m) => m.quaternion.y);
  assert.ok(turn.every((y) => y !== 0 && y === turn[0]), 'the arm swings alike in every level while the rack is bought');
  assert.deepEqual(lamps({ ...base, level: 2, ruin: true, hp: 0 }), [false, false, true, false], 'a ruin');
});

test('cable feed: the mesh is built again for a new or longer run only, a changed state writes its piece', async () => {
  const { createCableFeed } = await import('../src/render/cable_feed.js');
  const calls = [], feed = createCableFeed({ set: (l) => calls.push(['set', l.map((c) => [c.id, [...c.states]])]), setState: (...a) => calls.push(a) });
  const run = (states, id = 400000) => ({ id: 1, side: 0, points: [{ x: 0, z: 0 }, { x: 10 * states.length, z: 0 }], pieces: states.map((s, k) => ({ id: id + k, hp: s === 'cut' ? 0 : 120, live: s === 'live' })) });
  const one = [run(['live', 'dead'])];
  feed.update(one); feed.update(one); feed.update([run(['live', 'dead'])]);
  assert.deepEqual(calls.splice(0), [['set', [[400000, ['live', 'dead']]]]]);
  feed.update([run(['cut', 'dead'])]);
  assert.deepEqual(calls.splice(0), [[400000, 0, 'cut']]);
  feed.update([run(['cut', 'dead', 'dead']), run(['live'], 400010)]);
  assert.deepEqual(calls.splice(0), [['set', [[400000, ['cut', 'dead', 'dead']], [400010, ['live']]]]]);
  feed.update([]);
  assert.deepEqual(calls, [['set', []]]);
});
