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
const { BUILDINGS, modelName, maskName } = await import('../src/render/model_files.js');
const { structureMaskNames } = await import('../src/render/structure_view.js');
const { createBaseView, baseMaskNames, baseModelNames } = await import('../src/render/base_view.js');

test('the building masks the views load (structureMaskNames, baseMaskNames) are exactly the building mask files there are', () => {
  const waiting = ['tank_works', 'plant']; // #240: their models are in the repository, the power task puts the two kinds in the game (then this line goes)
  const level = fixtureLevel();
  level.baseSites = [{ side: 0, x: 100, z: 140, heading: 0, length: 12, width: 16 }];
  const names = [...structureMaskNames(), ...baseMaskNames(level)].sort();
  const dir = new URL('../assets/models/buildings/', import.meta.url);
  const files = fs.readdirSync(dir).filter((id) => !waiting.includes(id)).flatMap((id) => fs.readdirSync(new URL(`${id}/`, dir)).filter((f) => f.endsWith('_lod1_mask.png')).map((f) => `buildings/${id}/${f.slice(0, -4)}`));
  assert.deepEqual(names, files.sort());
  assert.deepEqual(baseMaskNames({ ...level, baseSites: [] }), [], 'no base sites: no HQ mask');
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
  const level = fixtureLevel();
  level.baseSites = [{ side: 0, x: 100, z: 140, heading: 0, length: 12, width: 16 }];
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
  const stage = { shadows: 'off', staticCaster() {}, invalidateShadow() {} };
  const view = createBaseView(stage, level, models, { lod3: { units: [], buildings: [] } });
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
  // it turns and tips as before: aim at a world angle, a launch pitch; the kick eases back to the trunnion
  view.aim(0, Math.PI / 2, 0.5, true);
  view.update([1, 1], 0.05);
  const [yaw] = byGeometry(near.parts[1].geometry), [head] = byGeometry(near.parts[2].geometry);
  assert.ok(Math.abs(yaw.parent.rotation.y + Math.PI / 2) < 1e-6, `yaw ${yaw.parent.rotation.y}`);
  assert.ok(head.parent.rotation.z > 0.3, 'the head tips up');
  assert.ok(head.parent.position.x < trunnion.x - pivot.x, 'a launch kicks the head back');
  for (let k = 0; k < 40; k++) view.update([1, 1], 0.05);
  assert.ok(Math.abs(head.parent.position.x - (trunnion.x - pivot.x)) < 1e-6, 'the kick settles at the trunnion');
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
  level.baseSites = [{ side: 0, x: 100, z: 140, heading: 0, length: 12, width: 16 }];
  const lod3 = { units: [], buildings: ['base_hq'] };
  const model = (name) => ({ name, parts: [{ name: 'base', geometry: box(10), matrix: new THREE.Matrix4() }] });
  const names = baseModelNames(level, lod3);
  assert.deepEqual(names, [1, 2, 3].map((l) => modelName(BUILDINGS, 'base_hq', l)));
  const none = { units: [], buildings: [] };
  assert.deepEqual(baseModelNames(level, none), [1, 2].map((l) => modelName(BUILDINGS, 'base_hq', l)), 'no lod3 declared: the two files it has');
  assert.deepEqual(baseModelNames(level), names, 'the HQ declares one (#241)');
  const stage = { shadows: 'off', staticCaster() {}, invalidateShadow() {} };
  const view = createBaseView(stage, level, new Map(names.map((n) => [n, model(n)])), { lod3 });
  const lod = view.group.children.find((o) => o.isLOD);
  assert.deepEqual(lod.levels.map((l) => l.hysteresis), [0, 0.05, 0.05]);
  view.setLod3Distances(80, 140);
  assert.deepEqual(lod.levels.map((l) => l.distance), [0, 80, 140]);
  const asPhone = (w) => { const c = new THREE.PerspectiveCamera(30, 852 / 393, 1, 5000), h = new THREE.Vector3().setFromMatrixPosition(lod.matrixWorld); c.position.set(h.x, h.y + viewDistanceFor(w, 852 / 393), h.z + 0.01); c.lookAt(h); c.updateMatrixWorld(true); lod.update(c); return lod.getCurrentLevel(); };
  assert.deepEqual([50, 90, 130, 200].map(asPhone), [0, 0, 1, 2]);
  // without it (as today): two levels
  const two = createBaseView(stage, level, new Map(baseModelNames(level, none).map((n) => [n, model(n)])), { lod3: none });
  assert.deepEqual(two.group.children.find((o) => o.isLOD).levels.map((l) => l.distance), [0, 300]);
});
