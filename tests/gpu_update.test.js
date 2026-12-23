// #418: what changes while the graphics chip still draws with it (src/render/gpu_update.js): in WebKit, so on every iPhone, a change in place holds the
// frame up until the chip has finished all frames under way. The tests watch what goes up where; the time itself is measured with tools/first_times.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { fixtureLevel } from '../tools/level_fixture.js';

register('./helpers/three_loader.mjs', import.meta.url);
globalThis.document ??= { createElement: () => ({ width: 0, height: 0, getContext: () => new Proxy({}, { get: () => () => {}, set: () => true }) }) }; // the wear map paints its tread on a canvas
const THREE = await import('three');
const { TURNS, inTurn, createTexelPatch } = await import('../src/render/gpu_update.js');
const { createGroundMarks, createTankView } = await import('../src/render/tank_view.js');
const { createDecalsView } = await import('../src/render/decals_view.js');
const { createFogView } = await import('../src/render/fog_view.js');
const { createWearMap } = await import('../src/render/wear_map.js');
const { hazeUniforms } = await import('../src/render/stage.js');
const { createTrackLog } = await import('../src/sim/drive.js');

const UNDER_WAY = 3; // frames a browser lets the chip be behind

/** three.js drawing with `one`: a texture or an index buffer that has changed goes up, and says so. Returns true when it did. */
const drawn = new WeakMap();
function draw(one) {
  if (drawn.get(one) === one.version) return false;
  drawn.set(one, one.version);
  if (one.isTexture) one.onUpdate?.(one); else one.onUploadCallback();
  return true;
}

/** Plays `frames` frames: `change(f)` makes the change of frame f and returns what is drawn with. Nothing may go up into what a frame under way still draws with. */
function play(frames, change) {
  const used = [];
  for (let f = 0; f < frames; f++) {
    const one = change(f), last = used.lastIndexOf(one);
    if (draw(one) && last >= 0) assert.ok(f - last > UNDER_WAY, `frame ${f} changes what frame ${last} drew with`);
    used.push(one);
  }
  return used;
}

test('in turn: a change goes to the one that has rested longest, and more changes before the next frame go along with it', () => {
  assert.ok(TURNS > UNDER_WAY);
  const data = new Uint8Array(4), turns = inTurn(() => new THREE.DataTexture(data, 1, 1));
  assert.equal(turns.all.length, TURNS);
  assert.ok(turns.all.every((t) => t.image.data === data), 'the same data');
  const used = play(12, () => { turns.changed(); turns.changed(); return turns.changed(); });
  assert.equal(new Set(used).size, TURNS);
  assert.equal(turns.now, used.at(-1));
  assert.equal(draw(turns.now), false, 'nothing changed: nothing goes up');
  const still = turns.now;
  for (let f = 0; f < 3; f++) { draw(turns.now); assert.equal(turns.now, still, 'without a change it stays'); }
});

test('the selection, the routes and the range rings: the index buffer of a frame under way is left alone, and every quad is in the new one', () => {
  const marks = createGroundMarks({}, 4096), { geometry } = marks.mesh;
  play(12, (f) => {
    marks.builder.begin();
    for (let k = 0; k <= f % 3; k++) marks.builder.ring(10 * k, 5, 4 + f, 1, 1, '#ffffff', 1);
    marks.builder.end();
    const n = geometry.drawRange.count, { array, updateRanges } = geometry.index;
    assert.equal(n % 6, 0);
    assert.ok(n > 0);
    assert.deepEqual(updateRanges, [{ start: 0, count: n }], 'only what is drawn goes up');
    const highest = Math.max(...array.subarray(0, n)), centres = geometry.attributes.aCentreDir.array;
    assert.deepEqual([...new Set(Array.from({ length: highest + 1 }, (_, i) => centres[i * 4]))], Array.from({ length: f % 3 + 1 }, (_, k) => 10 * k), 'every ring');
    return geometry.index;
  });
});

test('the decals in sight while the camera moves: likewise', () => {
  const level = fixtureLevel(), kinds = { bare_2: { x: 0.3, y: 0.2, w: 0.1, h: 0.07, strip: false, aspect: 1.47 } };
  level.decals = Array.from({ length: 12 }, (_, i) => ({ kind: 'bare_2', x: level.minX + 20 + 12 * i, z: level.minZ + 40, rot: 0.3 * i, w: 4, d: 2.5 }));
  const view = createDecalsView(level, { bitmap: {}, kinds, size: 1024 }, { geometry: 'screen' }, { uniforms: {} }), { mesh } = view;
  const camera = new THREE.PerspectiveCamera(30, 2, 1, 1000), all = mesh.geometry.index.array.length, seen = new Set();
  play(12, (f) => {
    camera.position.set(level.minX + 12 * f, 60, level.minZ + 80); camera.lookAt(level.minX + 12 * f, 0, level.minZ + 40); camera.updateMatrixWorld();
    mesh.onBeforeRender({}, null, camera);
    seen.add(mesh.geometry.drawRange.count);
    return mesh.geometry.index;
  });
  assert.ok(seen.size > 3 && Math.max(...seen) < all, 'the camera sees some of them at a time');
});

test('the fog of war: each picture into another texture, and the materials see the newest', () => {
  const level = fixtureLevel(), fog = createFogView(level), at = (x) => [{ id: 1, side: 0, kind: 'light', hp: 1, x, z: 0 }];
  let now = 0;
  const used = play(12, (f) => { fog.update(at(level.minX + 40 + 10 * f), 0, now += 0.3); return hazeUniforms.uFogTex.value; });
  assert.ok(used.every((t) => t.format === THREE.RGFormat && t.image.width === fog.grid.nx));
  const newest = hazeUniforms.uFogTex.value.image.data;
  assert.ok(fog.grid.data.every((v, i) => newest[2 * i + 1] === Math.trunc(v)), 'the vision of the last update');
  fog.update(at(0), 0, now += 0.01);
  assert.equal(hazeUniforms.uFogTex.value, used.at(-1), 'between two updates it stays');
  let gone = 0;
  for (const t of new Set(used)) t.addEventListener('dispose', () => { gone++; });
  fog.dispose();
  assert.equal(gone, TURNS);
  assert.equal(hazeUniforms.uFogTex.value, null);
});

test('the soot on the tanks: likewise, also when more tanks need a larger texture', () => {
  const level = fixtureLevel(), stage = { shadows: 'off', addMover: () => () => {}, invalidateShadow() {}, staticCaster() {} }, view = createTankView(stage, level, null, {});
  const x = level.minX + 60, z = level.minZ + 60, unit = (id) => ({ id, side: 0, kind: 'light', hp: 100, serial: id, x, z, prevX: x, prevZ: z, heading: 0, prevHeading: 0, turret: 0, prevTurret: 0 });
  view.update([unit(1), unit(2)], 1);
  const shader = { uniforms: {}, vertexShader: '', fragmentShader: '' };
  view.group.children.find((o) => o.isInstancedMesh && o.visible).material.onBeforeCompile(shader);
  const map = shader.uniforms.uSootMap, marks = () => map.value.image.data.filter((v, i) => i % 4 === 3 && v !== 0).length;
  play(6, () => { view.scorch(1, x, 1, z, 1, 0); view.scorch(2, x, 1, z, 0, 1); return map.value; });
  assert.equal(marks(), 12);
  view.clearSoot(1);
  draw(map.value);
  assert.equal(marks(), 6);
  const before = map.value, gone = [];
  before.addEventListener('dispose', () => gone.push(before));
  view.update(Array.from({ length: 70 }, (_, i) => unit(i + 1)), 1);
  assert.deepEqual(gone, [before], 'the small one is gone');
  assert.ok(map.value.image.height > before.image.height);
  assert.equal(marks(), 6, 'and what was on it is on the large one');
  play(6, () => { view.scorch(2, x, 1, z, 0, 1); return map.value; });
  view.update([unit(1)], 1);
  assert.ok(draw(map.value), 'the row of a unit that is gone goes up empty, for the next one');
  assert.equal(marks(), 0);
  view.dispose();
});

/** A renderer whose graphics card remembers what was copied into textures: `log` [what, ...]. A copy from memory is refused with a buffer bound, as WebGL does. */
function card() {
  const log = [];
  let bound = null, held = null, made = 0;
  const gl = {
    PIXEL_UNPACK_BUFFER: 'unpack', STREAM_DRAW: 'stream',
    createBuffer: () => ({ n: ++made }),
    bindBuffer(target, b) { assert.equal(target, 'unpack'); bound = b; },
    bufferData(target, data, usage, from, length) { assert.ok(bound); held = data.slice(from, from + length); log.push(['buffer', bound.n]); },
  };
  return {
    log, get bound() { return bound; },
    capabilities: { maxTextureSize: 4096 },
    getContext: () => gl,
    initTexture(t) { if (t.image.data) { assert.equal(bound, null); log.push(['whole', t]); t.onUpdate(t); } },
    copyTextureToTexture(at, from, to) {
      this.initTexture(to);
      const { width, height, data } = from.image, bytes = data === 0 ? held : data;
      assert.ok(data === 0 ? bound : !bound, 'a place in a buffer needs one, bytes from memory go without');
      log.push([data === 0 ? 'from the buffer' : 'from memory', at.x, at.y, width, height, Array.from(bytes.subarray(0, width * height * 4))]);
    },
  };
}

test('a part of a large texture: in WebKit through a buffer, which the chip copies in its turn; elsewhere as it was', () => {
  for (const webkit of [true, false]) {
    const renderer = card(), patch = createTexelPatch(renderer, 4, { webkit }), texture = new THREE.DataTexture(new Uint8Array(400), 10, 10);
    texture.onUpdate = () => { texture.image.data = null; };
    for (const [x, y, w, h] of [[2, 3, 2, 1], [0, 0, 4, 4], [5, 5, 1, 2]]) {
      patch.bytes.fill(0);
      for (let i = 0; i < w * h * 4; i++) patch.bytes[i] = x * 16 + i;
      patch.put(texture, x, y, w, h);
      const [how, ...what] = renderer.log.at(-1);
      assert.equal(how, webkit ? 'from the buffer' : 'from memory');
      assert.deepEqual(what, [x, y, w, h, Array.from({ length: w * h * 4 }, (_, i) => x * 16 + i)]);
      assert.equal(renderer.bound, null, 'three.js does not know of the buffer');
    }
    assert.equal(renderer.log.filter(([w]) => w === 'whole').length, 1, 'the texture itself went up once, before its first part');
    assert.deepEqual([...new Set(renderer.log.filter(([w]) => w === 'buffer').map(([, n]) => n))], webkit ? [1] : [], 'one buffer');
    patch.reset();
    patch.put(texture, 0, 0, 1, 1);
    assert.deepEqual([...new Set(renderer.log.filter(([w]) => w === 'buffer').map(([, n]) => n))], webkit ? [1, 2] : [], 'a lost context took it along: another');
  }
});

test('tracks, craters and soot in WebKit: all of them through the buffer, soot in turn, and after a lost context everything again', () => {
  const level = fixtureLevel(), renderer = card(), wear = createWearMap(level, { renderer, cell: 0.5, webkit: true });
  const tracks = createTrackLog(), x = level.minX + 40, z = level.minZ + 40;
  for (let k = 0; k < 5; k++) tracks.data.set([x + k, z, 0, 0, 0], 5 * tracks.count++);
  assert.equal(wear.stampNew(tracks), 5);
  wear.stampCrater(x + 10, z + 10, 4);
  assert.ok(renderer.log.some(([w]) => w === 'from the buffer'));
  assert.ok(!renderer.log.some(([w]) => w === 'from memory'));
  play(8, (f) => { wear.stampSoot(x + 8 * f, z, 3); return wear.uniforms.uSoot.value; });
  const buffers = () => new Set(renderer.log.filter(([w]) => w === 'buffer').map(([, n]) => n)).size, before = wear.stats().uploads;
  assert.equal(buffers(), 1);
  wear.restampAll(tracks);
  assert.equal(buffers(), 2);
  assert.ok(wear.stats().uploads > before);
  assert.equal(renderer.bound, null);
  draw(wear.uniforms.uSoot.value);
  wear.clear(); // a rematch
  assert.ok(draw(wear.uniforms.uSoot.value), 'the empty soot goes up too');
  assert.ok(wear.uniforms.uSoot.value.image.data.every((v) => v === 0));
});
