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
const { createBaseView, baseMaskNames } = await import('../src/render/base_view.js');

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
  const view = createBaseView(stage, level, models);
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
