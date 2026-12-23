// What the hangar draws of a unit's file (src/journey/stage/models.js), loaded as the page loads it: the Mantis (#394) is complete,
// every mesh of its file at its place, as folded as it drives.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { readGlb } from './helpers/glb.js';

register('./helpers/three_loader.mjs', import.meta.url);
const THREE = await import('three');
const { UNITS, modelName } = await import('../src/render/model_files.js');

// the page's fetch, from the files. sizes.json lists the models only: a mask or the digits would need a browser's images
const root = new URL('../', import.meta.url);
globalThis.self ??= globalThis; // GLTFLoader
globalThis.fetch = async (url) => {
  const body = readFileSync(new URL(String(url), root));
  if (!String(url).endsWith('sizes.json')) return new Response(body);
  return Response.json({ files: Object.fromEntries(Object.entries(JSON.parse(body).files).filter(([f]) => f.endsWith('.glb'))) });
};
const { loadUnit } = await import('../src/journey/stage/models.js');

/** [{name, triangles, matrix}] of the file's meshes, each matrix in the model's frame. */
function inFile(name) {
  const { json } = readGlb(name), out = [];
  const walk = (i, parent) => {
    const n = json.nodes[i];
    const m = parent.clone().multiply(new THREE.Matrix4().compose(new THREE.Vector3(...n.translation ?? [0, 0, 0]), new THREE.Quaternion(...n.rotation ?? [0, 0, 0, 1]), new THREE.Vector3(...n.scale ?? [1, 1, 1])));
    if (n.mesh !== undefined) out.push({ name: n.name, triangles: json.meshes[n.mesh].primitives.reduce((s, p) => s + json.accessors[p.indices].count / 3, 0), matrix: m });
    for (const c of n.children ?? []) walk(c, m);
  };
  for (const i of json.scenes[json.scene ?? 0].nodes) walk(i, new THREE.Matrix4());
  return out;
}

/** The meshes hangar.js makeUnit makes of a model: [{geometry, matrix}]. */
function drawn(m) {
  const at = (v) => new THREE.Matrix4().setPosition(v);
  return [{ geometry: m.hull, matrix: m.hullMatrix },
    ...(m.turret ? [{ geometry: m.turret, matrix: at(m.turretAt) }, ...(m.gun ? [{ geometry: m.gun, matrix: at(m.turretAt.clone().add(m.gunAt)) }] : [])] : []),
    ...m.legs];
}

for (const lod of [0, 1]) test(`the Mantis stands complete on the stage, lod${lod}`, async () => {
  const model = await loadUnit('airdefence', lod);
  const meshes = drawn(model), file = inFile(modelName(UNITS, 'airdefence', lod));
  assert.equal(file.length, 17, 'the truck, the trailer with its legs and feet, the launcher and the radar');
  for (const part of file) {
    const i = meshes.findIndex((d) => d.geometry.getIndex().count / 3 === part.triangles && d.matrix.elements.every((e, k) => Math.abs(e - part.matrix.elements[k]) < 1e-5));
    assert.ok(i >= 0, `${part.name} is missing, or not at its place`);
    meshes.splice(i, 1);
  }
  assert.equal(meshes.length, 0, 'nothing twice');
  // a folded Mantis's launcher never turns (airdefence_pose.js: `aim` is 0): the stage turns a model's turret, so it has none
  assert.equal(model.turret, null);
});
