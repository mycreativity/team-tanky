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
const { BUILDINGS, RETIRED, modelName, maskName, ruinMaskName, ruinName } = await import('../src/render/model_files.js');
const { structureMaskNames } = await import('../src/render/structure_view.js');
const { createBaseView, baseMaskNames, baseModelNames } = await import('../src/render/base_view.js');

test('the building masks the views load (structureMaskNames, baseMaskNames) are exactly the building mask files there are', () => {
  const names = [...structureMaskNames(), ...baseMaskNames()].sort();
  const dir = new URL('../assets/models/buildings/', import.meta.url);
  const files = fs.readdirSync(dir).filter((id) => !RETIRED[BUILDINGS].includes(id)).flatMap((id) => fs.readdirSync(new URL(`${id}/`, dir)) // retired models stay on disk, unused (#294, #295)
   .filter((f) => f.endsWith('_lod1_mask.png')).map((f) => `buildings/${id}/${f.slice(0, -4)}`));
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

test('an HQ\'s ruin has a stand-in outside the scene for the shader prewarm (#355), made as the real one: its shader is not first compiled in the frame of the big blast', () => {
  const level = fixtureLevel(), hq = { id: 200000, side: 1, kind: 'hq', x: 100, z: 140, dir: 0, heading: 0, length: 12, width: 16, height: 3.6, hp: 1500, built: 1, ruin: false };
  const model = (name) => ({ name, parts: [{ name: 'base', geometry: box(10), matrix: new THREE.Matrix4() }] }), mask = new THREE.Texture();
  const models = new Map([...baseModelNames().map((n) => [n, model(n)]), [ruinMaskName('base_hq'), mask]]);
  const stage = { shadows: 'high', staticCaster() {}, invalidateShadow() {}, dropCaster() {}, addMover: () => () => {} };
  const view = createBaseView(stage, level, models), meshesOf = (root) => { const list = []; root.traverse((o) => { if (o.isMesh) list.push(o); }); return list; };
  const warm = view.prewarmRoot();
  assert.equal(view.prewarmRoot(), warm, 'one');
  assert.equal(warm.parent, null, 'in no frame of the page');
  assert.deepEqual(view.prewarmTextures(), [mask], 'its paint mask goes up with it');
  view.update([hq], 0.05);
  view.update([{ ...hq, hp: 0, ruin: true }], 0.05); // known as a ruin at once, or after its blasts
  for (let t = 0; t < 4; t += 0.05) view.update([{ ...hq, hp: 0, ruin: true }], 0.05);
  const real = view.group.getObjectByName('ruin 1');
  assert.ok(real, 'the ruin stands');
  const look = (m) => [m.geometry, m.castShadow, m.receiveShadow, m.material.type, m.material.vertexColors, m.material.side, (m.material.clippingPlanes ?? []).length, m.material.customProgramCacheKey(), m.material.userData.own.uMask.value];
  assert.deepEqual(meshesOf(warm).map(look), meshesOf(real).map(look));
  view.dispose();
  const bare = createBaseView(stage, level, new Map(baseModelNames().slice(0, 3).map((n) => [n, model(n)])));
  assert.deepEqual([bare.prewarmRoot(), bare.prewarmTextures()], [null, []], 'no model of the ruin: nothing to make ready');
});

// Issue #234: the power buildings (the Plant; the HQ extensions since #295) with their own models, what shows that they work, and their ruin.
async function powerView({ noRuin = false, renderer = null, loadMasks } = {}) {
  const { createStructureView } = await import('../src/render/structure_view.js');
  const part = (name, y = 0) => ({ name, geometry: box(1), matrix: new THREE.Matrix4().makeTranslation(0, y, 0) });
  const loadModel = async (name) => (noRuin && name.includes('_ruin_') ? Promise.reject(new Error('missing')) : { name, parts: name.includes('_ruin_') ? [part('base')] : name.includes('/turret_') ? [part('base'), part('head', 2)]
    : ['base', 'lights', ...(name.includes('/plant') ? ['flag'] : []), ...(name.includes('/ext_') ? ['door_build'] : [])].map((n) => part(n, 2)) });
  const casters = new Set(), movers = new Set();
  const stage = { renderer, shadows: 'high', staticCaster: (m) => casters.add(m), dropCaster: (m) => casters.delete(m), invalidateShadow() {}, addMover: (o) => { movers.add(o); return () => movers.delete(o); } };
  const view = createStructureView(fixtureLevel(), stage, null, { loadModel, loadMasks });
  await new Promise((r) => setTimeout(r, 20));
  const out = { chimneys: [], falls: [], more: [] };
  const combat = { setChimneys: (l) => { out.chimneys = l.map((c) => ({ ...c })); }, collapse: (s) => (s.id === undefined ? out.more : out.falls).push(s.id ?? s) };
  const frame = (list, dt = 0.05) => { view.update(list, null, dt); view.dress(combat, null); };
  const shown = (name) => { const list = []; view.group.traverseVisible((o) => { if (o.isMesh && o.userData.q0 && nameOf(o) === name) list.push(o); }); return list; };
  const nameOf = (o) => o.name;
  return { view, frame, out, casters, movers, shown };
}
const building = (kind, over = {}) => ({ id: kind === 'plant' ? 200001 : 200002, side: 0, kind, x: 100, z: 140, dir: 0, heading: 0, hp: 500, built: 1, ruin: false, level: 1, upgrade: 0, powered: true, feeds: 0, length: 10, width: 10, height: 9.8, ...over });

test('structure view: a Plant shows its lights, steam and lamp only while it feeds a building; an HQ extension while it has power (#295)', async () => {
  const v = await powerView(), plant = building('plant'), works = building('extTracked', { x: 140, length: 10, width: 8, height: 6 });
  v.frame([plant, works]);
  assert.equal(v.shown('lights').length, 3, 'the extension at every level');
  assert.deepEqual(v.out.chimneys.map((c) => c.tone), ['stack']);
  v.frame([{ ...plant, feeds: 2 }, { ...works, powered: false }]);
  assert.deepEqual(v.out.chimneys.map((c) => c.tone), ['steam']);
  assert.ok(Math.abs(v.out.chimneys[0].x - 97.25) < 1e-6, 'at the dome');
  v.frame([{ ...plant, feeds: 2, memory: true }]);
  assert.deepEqual([v.out.chimneys.length, v.shown('lights').length], [0, 3], 'remembered: lit as last seen, no steam');
  v.frame([{ ...plant, feeds: 2, built: 0.5 }]);
  assert.equal(v.shown('lights').length, 0, 'not while it rises');
});

test('structure view: the old loose rubble lies only round a ruin without a model of its own, not round the HQ\'s (base_view.js draws that ruin)', async () => {
  const added = async (b, o) => { const v = await powerView(o), rubble = () => v.view.group.children.filter((c) => c.type === 'Group' && !c.isLOD).length; v.frame([b]); const n = rubble(); v.frame([{ ...b, ruin: true, hp: 0 }]); return rubble() - n; };
  const ws = building('extWheeled', { length: 10, width: 8, height: 5.6 });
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

test('structure view: the paint mask of a ruin goes to the graphics card while its building still stands, once, not in the frame in which it blows up (#359)', async () => {
  const up = [], masks = async (names) => new Map(names.map((name) => [name, Object.assign(new THREE.Texture(), { name })]));
  const v = await powerView({ renderer: { initTexture: (t) => up.push(t.name) }, loadMasks: masks }), plant = building('plant'), works = building('extTracked', { x: 140, length: 10, width: 8, height: 6, built: 0.3 });
  const wanted = ['plant', 'ext_tracked'].map((name) => ruinMaskName(name));
  v.frame([plant]);
  assert.deepEqual(up, wanted.slice(0, 1), 'with its first frame');
  for (let k = 0; k < 5; k++) v.frame([plant, works]);
  assert.deepEqual(up, wanted, 'each its own, once; also of one that is still being built');
  assert.deepEqual(v.view.prewarmTextures().map((t) => t.name), wanted, 'and these go up again after a lost WebGL context (main.js)');
  v.view.onEvents([{ type: 'destroyed', id: plant.id, side: 0, kind: 'plant', x: plant.x, z: plant.z }]);
  for (let k = 0; k < 30; k++) v.frame([{ ...plant, ruin: true, hp: 0 }, works]);
  const ruin = v.view.group.children.filter((o) => o.isLOD && o.visible).flatMap((o) => { const list = []; o.traverse((m) => { if (m.isMesh) list.push(m.material.userData.own?.uMask?.value?.name); }); return list; });
  assert.ok(ruin.includes(wanted[0]), 'the ruin that stands there now wears it');
  assert.deepEqual(up, wanted, 'nothing more while it fell');
  v.view.reset();
  assert.deepEqual(v.view.prewarmTextures(), [], 'a new match has none yet');
});

test('structure view: an HQ extension falls into its own ruin (#295), also a half-built one', async () => {
  for (const kind of ['extWheeled', 'extTracked']) for (const built of [1, 0.4]) {
    const v = await powerView(), ws = building(kind, { length: 10, width: 8, height: 5.6, built }), ruin = { ...ws, ruin: true, hp: 0 };
    v.frame([ws]);
    v.view.onEvents([{ type: 'destroyed', id: ws.id, side: 0, kind, x: ws.x, z: ws.z }]);
    for (let k = 0; k < 60; k++) v.frame([ruin]);
    const lods = v.view.group.children.filter((o) => o.isLOD);
    assert.deepEqual([v.out.falls, lods.map((l) => l.visible)], [[ws.id], [false, true]], `${kind} built ${built}`);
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
  const v = await powerView({ noRuin: true }), ws = building('extWheeled', { length: 10, width: 8, height: 5.6 });
  v.frame([ws]);
  v.view.onEvents([{ type: 'destroyed', id: ws.id, side: 0, kind: 'extWheeled', x: ws.x, z: ws.z }]);
  for (let k = 0; k < 30; k++) v.frame([{ ...ws, ruin: true, hp: 0 }]);
  assert.deepEqual([v.out.falls, v.view.group.children.filter((o) => o.isLOD).map((l) => l.visible)], [[], [true]]);
});

test('structure view: an HQ extension shows its lit glass with power only, not while it rises (#295)', async () => {
  const { createStructureView } = await import('../src/render/structure_view.js');
  const names = ['base', 'door_build', 'lights'];
  const loadModel = async (name) => ({ name, parts: names.map((n) => ({ name: n, geometry: box(1), matrix: new THREE.Matrix4() })) });
  const view = createStructureView(fixtureLevel(), null, null, { lod3: { units: [], buildings: ['ext_wheeled'] }, loadModel });
  await new Promise((r) => setTimeout(r, 20));
  const base = { id: 9, side: 0, kind: 'extWheeled', x: 100, z: 140, heading: 0, hp: 800, built: 1, ruin: false, length: 10, width: 8, height: 5.6, powered: true };
  const meshes = (n) => { const out = []; view.group.traverse((o) => { if (o.isMesh && o.name === n) out.push(o); }); return out; };
  const lit = (s) => { view.update([s], null, 0.1); view.dress({ setChimneys() {}, collapse() {} }, null); const v = meshes('lights').map((m) => m.visible); return new Set(v).size === 1 ? v[0] : v; };
  assert.equal(lit(base), true, 'with power');
  assert.equal(lit({ ...base, powered: false }), false, 'no power');
  assert.equal(lit({ ...base, built: 0.5 }), false, 'rising');
  assert.ok(meshes('door_build').length > 0, 'its door is drawn');
});

