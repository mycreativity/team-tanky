// What the hangar draws of a unit's file (src/journey/stage/models.js and hangar.js makeUnit), loaded as the page loads it: every mesh of every
// unit's file is on the stage, once (#394, #440), at its place as the unit stands ready.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { readGlb } from './helpers/glb.js';

register('./helpers/three_loader.mjs', import.meta.url);
const THREE = await import('three');
const { UNITS, modelName } = await import('../src/render/model_files.js');
const { UNIT_KINDS, KINDS } = await import('../src/sim/kinds.js');

// the page's fetch, from the files. sizes.json lists the models only: a mask or the digits would need a browser's images
const root = new URL('../', import.meta.url);
const listed = Object.keys(JSON.parse(readFileSync(new URL('assets/sizes.json', root), 'utf8')).files).filter((f) => f.endsWith('.glb'));
globalThis.self ??= globalThis; // GLTFLoader
globalThis.fetch = async (url) => (String(url).endsWith('sizes.json')
  ? Response.json({ files: Object.fromEntries(listed.map((f) => [f, 1])) })
  : new Response(readFileSync(new URL(String(url), root))));
const { loadUnit, loadCard, shapeOf, lod0InMemory } = await import('../src/journey/stage/models.js');
const { makeUnit } = await import('../src/journey/stage/hangar.js');
const { createLightUniforms, createLookUniforms } = await import('../src/journey/stage/materials.js');
const { loadKitModel } = await import('../src/render/props_view.js');
const { atgmPose, HANGAR_STAND } = await import('../src/render/atgm_pose.js');

const MOVED = { uav: /^(bank|drone)_/, atgm: /^(arm|radar|turret|gun)$/, radar: /^(panel|wing_[lr])$/ }; // stand otherwise than the file holds them
const stage = () => ({ look: createLookUniforms(), light: createLightUniforms() });
/** The unit as makeUnit builds it, with its meshes by geometry; world matrices in the model's frame. */
function onStage(model) {
  const unit = makeUnit(model, stage()), meshes = [];
  const update = () => { unit.group.position.y = model.foot; unit.group.updateMatrixWorld(true); }; // makeUnit stands it on its foot
  unit.group.traverse((o) => { if (o.isMesh) meshes.push(o); });
  update();
  return { unit, meshes, update, of: (part) => meshes.filter((m) => m.geometry === part.geometry) };
}
const same = (a, b) => a.elements.every((e, k) => Math.abs(e - b.elements[k]) < 1e-5);

const players = UNIT_KINDS.filter((k) => KINDS[k].model !== false);
for (const kind of players) for (const lod of [0, 1]) {
  const name = modelName(UNITS, kind, lod);
  if (!listed.includes(`assets/models/${name}.glb`)) continue;
  test(`${kind} lod${lod}: every mesh of the file is on the stage, once`, async () => {
    const model = await loadUnit(kind, lod);
    assert.ok(model, 'it loads');
    const { parts } = await loadKitModel(name), { meshes, of, unit } = onStage(model);
    const { json } = readGlb(name);
    assert.equal(parts.length, json.nodes.filter((n) => n.mesh !== undefined).length, 'the loader drops no node');
    for (const part of parts) {
      if (kind === 'picket' && part.name === 'hull') continue; // the Armadillo's (#431) without its bank of earth: below
      assert.equal(of(part).length, parts.filter((p) => p.geometry === part.geometry).length, `${part.name} is drawn once`); // the Owl's two wings are one mesh
      if (!MOVED[kind]?.test(part.name)) assert.ok(same(of(part)[0].matrixWorld, part.matrix), `${part.name} is at its place`);
      assert.equal(of(part)[0].material, unit.material, `${part.name} has the unit's material`);
    }
    assert.equal(meshes.length, parts.length, 'and nothing else');
  });
}

test('the Vulture (#437): the cart is its one model in the hall, whatever is asked; the aircraft is only for its card', async () => {
  const cart = await loadUnit('airstrike', 1), plane = await loadCard('airstrike');
  assert.ok(cart && plane, 'both load');
  assert.equal(await loadUnit('airstrike', 0), cart);
  assert.deepEqual([cart.lod, plane.lod], [0, 1], 'a cart with lod 0 is never changed for a finer model');
  assert.ok(!lod0InMemory().includes('airstrike'), 'and takes no place of the hub models');
  assert.equal(await loadCard('heavy'), await loadUnit('heavy', 1), 'a unit has the same model for both');
  const wide = (g) => { g.computeBoundingBox(); return g.boundingBox.max.z - g.boundingBox.min.z; };
  assert.ok(wide(await shapeOf('airstrike')) < 6, 'its shadow is the cart\'s, not the wings\'');
});

test('the Armadillo (#431): in the hangar its hull has no bank of earth, in either model', async () => {
  for (const lod of [0, 1]) {
    const all = (await loadKitModel(modelName(UNITS, 'picket', lod))).parts.find((p) => p.name === 'hull').geometry, { meshes } = onStage(await loadUnit('picket', lod));
    const tags = (g) => new Set(Array.from({ length: g.getAttribute('_part').count }, (_, i) => Math.round(g.getAttribute('_part').getX(i))));
    assert.equal(tags(all).has(17), lod === 1, 'the battle\'s file has it, the hangar\'s finer one never had');
    for (const mesh of meshes) assert.ok(!tags(mesh.geometry).has(17), `lod${lod}: ${mesh.name}`);
    const low = (g) => { g.computeBoundingBox(); return g.boundingBox.min.y; };
    assert.ok((lod === 0 || low(all) < -0.5) && meshes.every((mesh) => low(mesh.geometry) > -0.5), 'so nothing hangs under the floor');
  }
});

const part = async (kind, name) => (await loadKitModel(modelName(UNITS, kind, 1))).parts.find((p) => p.name === name);

test("the Rhino's barrel turns with its turret, its ram stays on the hull", async () => {
  const { unit, of, update } = onStage(await loadUnit('breaker', 1));
  const [barrel, gun, blade] = await Promise.all(['barrel', 'gun', 'blade'].map((n) => part('breaker', n)));
  const where = (p) => of(p)[0].matrixWorld.clone(), was = [where(barrel), where(gun), where(blade)];
  unit.turret.rotation.y = -0.25;
  update();
  assert.ok(!same(where(barrel), was[0]), 'the barrel turned');
  assert.ok(same(where(barrel).premultiply(where(gun).invert()), was[0].clone().premultiply(was[1].clone().invert())), 'with the gun');
  assert.ok(same(where(blade), was[2]));
});

test('a turret that is held where it stands has none to turn: the folded Mantis, the Heron with its gun in the travel lock', async () => {
  for (const kind of ['airdefence', 'howitzer']) assert.equal((await loadUnit(kind, 1)).turret, null, kind);
});

test('the Kestrel stands with its rack open and four drones in it (sim/uav.js opens it where it stands)', async () => {
  const { of } = onStage(await loadUnit('uav', 1));
  for (const [name, way] of [['bank_l', -1], ['bank_r', 1]]) {
    const bank = await part('uav', name), open = new THREE.Euler().setFromRotationMatrix(of(bank)[0].matrixWorld);
    assert.ok(Math.abs(open.x - way * 76 * Math.PI / 180) < 1e-5, `${name} ${open.x}`);
  }
});

test("the Viper's arm, radar and launcher stand raised, as before", async () => {
  const { of } = onStage(await loadUnit('atgm', 1)), p = atgmPose({ unfold: HANGAR_STAND.unfold });
  for (const name of ['arm', 'radar']) {
    const it = await part('atgm', name);
    assert.ok(same(of(it)[0].matrixWorld, it.matrix.clone().multiply(new THREE.Matrix4().makeRotationZ(p[name].z))), name);
  }
});

/** The two shaders of a unit's material as three.js would hand them to the graphics card (before its own #includes). */
function shadersOf(material) {
  const shader = { uniforms: {}, vertexShader: THREE.ShaderLib.lambert.vertexShader, fragmentShader: THREE.ShaderLib.lambert.fragmentShader };
  material.onBeforeCompile(shader, {});
  return shader;
}

test('a unit that is all there is drawn without a discard, one that fades with it (#495)', async () => {
  const model = await loadUnit('light', 1), fade = { value: 1 };
  for (const fine of [true, false]) {
    fade.value = 1;
    const unit = makeUnit(model, { ...stage(), fade, fine }), whole = unit.material, a = shadersOf(whole);
    assert.doesNotMatch(a.fragmentShader, /\bdiscard\b/);
    assert.match(a.vertexShader, /vTankPlate\.x > -0\.5\) gl_Position/, 'its silent plates fold away instead');
    fade.value = 0.5;
    unit.settle();
    const b = shadersOf(unit.material);
    assert.notEqual(unit.material, whole);
    assert.match(b.fragmentShader, /\bdiscard\b/);
    assert.doesNotMatch(b.vertexShader, /gl_Position = vec4\(0\.0/);
    unit.group.traverse((o) => { if (o.isMesh) assert.equal(o.material, unit.material); });
    assert.equal(a.uniforms.uNumber.value, b.uniforms.uNumber.value);
    assert.notEqual(whole.customProgramCacheKey(), unit.material.customProgramCacheKey());
    fade.value = 1;
    unit.settle();
    assert.equal(unit.material, whole);
  }
});

test('the cart of the Vulture (#437): only its sticker plates are drawn with a discard, and every triangle once', async () => {
  const model = await loadUnit('airstrike', 0), sorted = (g) => { const i = [...g.getIndex().array]; return i.map((_, k) => (k % 3 ? null : i.slice(k, k + 3).join())).filter(Boolean).sort(); };
  const before = sorted(model.hull), fade = { value: 1 }, unit = makeUnit(model, { ...stage(), fade }), g = model.hull, uv1 = g.getAttribute('uv1');
  assert.deepEqual(sorted(g), before);
  assert.deepEqual(g.groups.map((x) => x.materialIndex), [0, 1]);
  for (const { start, count, materialIndex } of g.groups) for (let i = start; i < start + count; i++) assert.equal(uv1.getX(g.getIndex().getX(i)) > -0.5, materialIndex === 1);
  assert.ok(g.groups[1].count < g.groups[0].count / 20, 'a few triangles');
  const drawn = [];
  unit.group.traverse((o) => { if (o.isMesh) drawn.push(o.material); });
  for (const [body, plates] of drawn) assert.deepEqual([body, plates].map((m) => /\bdiscard\b/.test(shadersOf(m).fragmentShader)), [false, true]);
  fade.value = 0.5; unit.settle();
  unit.group.traverse((o) => { if (o.isMesh) assert.ok(!Array.isArray(o.material), 'fading: all of it with the one that can'); });
});

test("on a phone the lamps' light on a unit is worked out per corner, on the laptop per pixel (#495)", async () => {
  const model = await loadUnit('light', 1);
  const phone = shadersOf(makeUnit(model, { ...stage(), fine: false }).material), laptop = shadersOf(makeUnit(model, stage()).material);
  const main = (glsl) => glsl.slice(glsl.indexOf('vec3 hangarDiffuse('));
  assert.doesNotMatch(main(phone.fragmentShader), /hangarQuad\(/);
  assert.equal(phone.vertexShader.match(/hangarQuad\(vTankP/g).length, 4);
  assert.equal(main(laptop.fragmentShader).match(/hangarQuad\(P/g).length, 4);
  assert.doesNotMatch(laptop.vertexShader, /hangarQuad/);
});

test("a unit's plates are triangles of their own: folding them away bends no other (#495)", async () => {
  let plates = 0;
  for (const kind of players) for (const lod of [0, 1]) {
    const name = modelName(UNITS, kind, lod);
    if (!listed.includes(`assets/models/${name}.glb`)) continue;
    for (const { name: part, geometry } of (await loadKitModel(name)).parts) {
      const uv = geometry.getAttribute('uv1'), index = geometry.getIndex();
      if (!uv) continue;
      for (let i = 0; i < (index?.count ?? uv.count); i += 3) {
        const on = [0, 1, 2].filter((k) => uv.getX(index ? index.getX(i + k) : i + k) > -0.5).length;
        assert.ok(on === 0 || on === 3, `${name} ${part}: triangle ${i / 3} is half a plate`);
        plates += on === 3;
      }
    }
  }
  assert.ok(plates > 0);
});
