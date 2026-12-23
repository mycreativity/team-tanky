// The shader programs of the hangar's first picture (#416, src/journey/stage/programs.js): asked for early, drawn once out of sight,
// whichever is there first; and the stand-ins they are made with have what the files have. What the hangar does with it is in
// journey_stage_live.test.js; that no program is made after the hangar has opened, in a real browser: tools/first_times.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { readGlb } from './helpers/glb.js';

register('./helpers/three_loader.mjs', import.meta.url);
const THREE = await import('three');
const { askPrograms, rehearse, only } = await import('../src/journey/stage/programs.js');
const { UNIT_BARE } = await import('../src/journey/stage/hangar.js');
const { HALL_BARE } = await import('../src/journey/stage/hall.js');
const { UNITS, modelName } = await import('../src/render/model_files.js');
const { UNIT_KINDS } = await import('../src/sim/kinds.js');

/** A renderer that makes a program per material and kind of target, and remembers what it was asked. */
function fakeRenderer() {
  const made = new Map(), r = {
    target: null, asked: [], made,
    getRenderTarget: () => r.target,
    setRenderTarget(t) { r.target = t; },
    compile(root, camera, lights) {
      if (root.bad) throw new Error('a bad shader');
      const materials = new Set();
      root.traverse((o) => { if (o.material) materials.add(o.material); });
      for (const m of materials) r.asked.push({ material: m, camera, lights, target: r.target });
      return materials;
    },
    properties: { get: (m) => { const key = `${m.uuid}/${r.target?.name ?? 'canvas'}`; if (!made.has(key)) made.set(key, { key }); return { currentProgram: made.get(key) }; } },
  };
  return r;
}
const mesh = (material = new THREE.MeshBasicMaterial()) => new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), material);
const turns = async (n = 1) => { for (let i = 0; i < n; i++) await new Promise((done) => setTimeout(done, 12)); };

test('askPrograms: each job for its own target and lights, hidden things too; the target stays as it was, also when it goes wrong', () => {
  const r = fakeRenderer(), a = mesh(), b = mesh(), hidden = mesh(), camera = new THREE.Camera(), lights = new THREE.Scene(), into = { name: 'hall' }, before = { name: 'before' };
  a.add(hidden); hidden.visible = false;
  r.target = before;
  const programs = askPrograms(r, [{ root: a, camera, target: into, lights }, { root: b, camera }]);
  assert.deepEqual(r.asked.map((e) => [e.material, e.target, e.lights]), [[a.material, into, lights], [hidden.material, into, lights], [b.material, null, null]]);
  assert.deepEqual(programs.map((p) => p.key), [`${a.material.uuid}/hall`, `${hidden.material.uuid}/hall`, `${b.material.uuid}/canvas`]);
  assert.equal(r.target, before);
  assert.deepEqual(askPrograms(r, [{ root: a, camera, target: into, lights }]), programs.slice(0, 2), 'what is there already is told as well');
  assert.throws(() => askPrograms(r, [{ root: { bad: true }, camera, target: into }]), /a bad shader/);
  assert.equal(r.target, before);
});

test('rehearse: whichever has its programs first is drawn first, nothing before its programs are there; the target goes back', async () => {
  const r = fakeRenderer(), drawn = [], program = () => ({ ready: false, isReady() { return this.ready; } }), [p, q] = [program(), program()];
  const step = (name, programs) => ({ programs, draw() { drawn.push(name); r.target = { name }; } });
  const done = rehearse(r, [step('both', [p, q]), step('first', [p]), step('second', [q]), step('none', [])]);
  await turns(2);
  assert.deepEqual(drawn, ['none']);
  q.ready = true;
  await turns(2);
  assert.deepEqual(drawn, ['none', 'second']);
  p.ready = true;
  await done;
  assert.deepEqual(drawn, ['none', 'second', 'both', 'first']);
  assert.equal(r.target, null);
});

test('rehearse: one a turn while the graphics card has something to make, twice as many after a quick one; it stops when it is told to; a lost context has nothing to wait for', async () => {
  const real = performance.now, clock = { t: 0 }; // each look at the graphics card takes 5 ms on it
  Object.defineProperty(performance, 'now', { value: () => clock.t, configurable: true });
  try {
    const r = fakeRenderer(), turnsOf = [], names = [...'abcdefgh'], step = (name) => ({ programs: [], draw() { turnsOf[turnsOf.length - 1] += name; } });
    const gl = { SYNC_GPU_COMMANDS_COMPLETE: 1, SYNC_STATUS: 2, SIGNALED: 3, takes: 0, lost: false, open: 0, since: 0, fenceSync() { gl.open++; gl.since = clock.t; turnsOf.push(''); return {}; }, deleteSync() { gl.open--; }, flush() {}, isContextLost: () => gl.lost,
      getSyncParameter() { clock.t += 5; return clock.t - gl.since >= gl.takes ? gl.SIGNALED : 0; } };
    r.getContext = () => gl;
    const play = async (takes, ...more) => { gl.takes = takes; turnsOf.splice(0, Infinity, ''); await rehearse(r, names.map(step), ...more); assert.equal(gl.open, 0, 'no fence stays'); return turnsOf.filter(Boolean); };
    assert.deepEqual(await play(25), names, 'every one has the graphics card for itself');
    assert.deepEqual(await play(5), ['a', 'bc', 'defg', 'h']);
    let asked = 0;
    assert.deepEqual(await play(25, () => asked++ < 3), ['a', 'b', 'c'], 'told to stop after three');
    gl.lost = true;
    assert.equal((await play(1e9)).join(''), 'abcdefgh');
  } finally { Object.defineProperty(performance, 'now', { value: real, configurable: true }); }
});

test('only: one thing with what it is part of and the lights; then all is as it was', () => {
  const scene = new THREE.Scene(), hall = new THREE.Group(), floor = mesh(), shaft = mesh(), glow = mesh(), flag = mesh(), sun = new THREE.DirectionalLight(), off = new THREE.Group();
  shaft.add(glow); shaft.visible = glow.visible = false; flag.frustumCulled = false;
  hall.add(floor, shaft); hall.visible = false;
  scene.add(hall, flag, sun, sun.target, off);
  off.visible = false;
  const all = [scene, hall, floor, shaft, glow, flag, sun, off], state = () => all.map((o) => [o.visible, o.frustumCulled]), before = state();
  const seen = () => { const l = []; scene.traverseVisible((o) => { if (o.isMesh || o.isLight) l.push(o); }); return l; };
  const back = only(scene, shaft);
  assert.deepEqual(seen(), [shaft, glow, sun]);
  assert.ok(!shaft.frustumCulled && !glow.frustumCulled, 'drawn wherever the camera looks');
  back();
  assert.deepEqual(state(), before);
  const top = only(scene, flag);
  assert.deepEqual(seen(), [flag, sun]);
  top();
  assert.deepEqual(state(), before);
});

// ---- the stand-ins and the files. three.js names glTF's attributes so (GLTFLoader).
const NAMES = { POSITION: 'position', NORMAL: 'normal', TANGENT: 'tangent', TEXCOORD_0: 'uv', TEXCOORD_1: 'uv1', COLOR_0: 'color' };
const SIZES = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }, FLOAT = 5126;
/** [{mesh, attributes: {name: size}, floats, more}] of a model's meshes. */
const meshesOf = (name) => { const { json } = readGlb(name); return json.meshes.flatMap((m) => m.primitives.map((p) => ({ mesh: `${name} ${m.name}`,
  attributes: Object.fromEntries(Object.entries(p.attributes).map(([k, a]) => [NAMES[k] ?? k.toLowerCase(), SIZES[json.accessors[a].type]])),
  floats: Object.values(p.attributes).every((a) => json.accessors[a].componentType === FLOAT && !json.bufferViews[json.accessors[a].bufferView].byteStride), more: !!p.targets || (json.skins?.length ?? 0) > 0 }))); };

test("a unit's stand-in has what every unit's meshes have: its programs and what the graphics card makes of them are theirs", () => {
  const files = JSON.parse(readFileSync(new URL('../assets/sizes.json', import.meta.url), 'utf8')).files; // models.js goes by it: a hub model (lod0) not every unit has
  let n = 0;
  for (const name of UNIT_KINDS.flatMap((kind) => [0, 1].map((lod) => modelName(UNITS, kind, lod))).filter((f) => `assets/models/${f}.glb` in files)) for (const m of meshesOf(name)) {
    n++;
    assert.deepEqual(m.attributes, { ...m.attributes, ...UNIT_BARE }, m.mesh);
    assert.deepEqual(Object.keys(m.attributes).sort(), Object.keys(UNIT_BARE).sort(), m.mesh);
    assert.ok(m.floats && !m.more, `${m.mesh}: whole floats side by side, no morphs or bones`);
  }
  assert.ok(n > UNIT_KINDS.length * 2, `${n} meshes`);
});

test("the hall's stand-ins have what its meshes have that counts for a program", () => {
  const meshes = meshesOf('hangar/hall');
  assert.ok(meshes.length >= 9);
  for (const m of meshes) {
    if ('color' in m.attributes) assert.equal(m.attributes.color, HALL_BARE.color, m.mesh);
    for (const other of ['tangent', 'uv1']) assert.ok(!(other in m.attributes), `${m.mesh}: ${other}`);
    assert.ok(!m.more, m.mesh);
  }
});
