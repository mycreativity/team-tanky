// Issue #437: the Vulture as it is drawn and heard: its bay on the wire, its lean, its fall, its bombs, its smoke and its sounds.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
register('./helpers/three_loader.mjs', import.meta.url);
const THREE = await import('three');
const { RULES } = await import('../src/sim/rules.js');
const { bayOf, flightsShown } = await import('../src/sim/airstrike.js');
const { AIRSTRIKE_BOMB, aircraftMatrix, bombAt, createAirstrikeView, stepLook } = await import('../src/render/airstrike_view.js');
const { modelName, UNITS } = await import('../src/render/model_files.js');
const { createBomberSounds } = await import('../src/audio/bomber_sound.js');
const { eventSound } = await import('../src/audio/mix.js');
const { createOnlineView } = await import('../src/net/online_view.js');
const A = RULES.airstrike;
const plane = (o = {}) => ({ id: 1, side: 0, x: 0, y: 40, z: 0, heading: 0, hits: A.hits, falling: false, bay: -1, ...o });
const fresh = () => ({ heading: 0, lean: 0, door: 0, falls: 0 });
const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) <= e, `${a} is not ${b}`);

test('the bay: shut, open a moment before the first bomb, then the bombs let go', () => {
  const f = { t0: 0, lead: A.leadTime, gap: A.gap, speed: A.speed, bombFall: A.bombFall, letGo: 0, phase: 'fly' }, first = A.leadTime - A.bombFall;
  assert.equal(bayOf(f, first - 3), -1); assert.equal(bayOf(f, first - 0.5), 0);
  assert.equal(bayOf({ ...f, letGo: 3 }, first + 1), 3); assert.equal(bayOf({ ...f, phase: 'fall' }, first - 0.5), -1);
  const m = { time: 0, flights: [{ ...f, id: 4, side: 1, prevX: 0, x: 10, prevY: 40, y: 40, prevZ: 0, z: 0, heading: 0, hits: 2 }, { phase: 'gone' }] }, out = [];
  flightsShown(m, 0.5, out, []);
  assert.deepEqual(out, [{ id: 4, side: 1, x: 5, y: 40, z: 0, heading: 0, hits: 2, falling: false, bay: -1 }]);
});

test('it leans into its turn, right wing down to the right, and levels out; its doors follow the bay', () => {
  const s = fresh();
  for (let i = 1; i <= 60; i++) stepLook(s, plane({ heading: (i / 60) * (A.speed / 30), bay: 0 }), 1 / 60);
  assert.ok(s.lean > 0.3 && s.lean <= 0.5); near(s.door, 1);
  const wing = new THREE.Vector3(0, 0, 15).applyMatrix4(aircraftMatrix(plane(), s, new THREE.Matrix4()));
  assert.ok(wing.y < 36, 'the wing on +z, its right, is the low one');
  for (let i = 0; i < 180; i++) stepLook(s, plane({ heading: s.heading, bay: A.bombs }), 1 / 60);
  assert.ok(Math.abs(s.lean) < 0.01); near(s.door, 0);
  const t = fresh(); stepLook({ ...t, heading: Math.PI - 0.01 }, plane({ heading: -Math.PI + 0.01 }), 1 / 60);
  for (let i = 0; i < 120; i++) stepLook(t, plane({ falling: true }), 1 / 60);
  assert.ok(new THREE.Vector3(11, 0, 0).applyMatrix4(aircraftMatrix(plane(), t, new THREE.Matrix4())).y < 36, 'the nose drops');
});

test('a bomb leaves under the aircraft and lands where the rules put it, bombFall later', () => {
  const b = { x: 0, y: 38, z: 0, vx: A.speed, vz: 0, floor: 3, age: 0 };
  near(bombAt(b).y, 38);
  b.age = A.bombFall / 2; const half = bombAt(b); assert.ok(half.y > 20.5 && half.y < 38 && half.nose > 0.5, 'faster and faster, nose down');
  b.age = A.bombFall; const end = bombAt(b); near(end.y, 3); near(end.x, A.speed * A.bombFall);
});

const part = (name, x = 0) => ({ name, geometry: new THREE.BoxGeometry(1, 1, 1), matrix: new THREE.Matrix4().makeTranslation(x, 0, 0) });
const models = () => new Map([
  [modelName(UNITS, 'airstrike', 1), { parts: ['body', 'door_left', 'door_right', 'fan_1', 'fan_2', 'fan_3', 'fan_4'].map((n) => part(n)) }],
  [modelName(UNITS, 'airstrike', 2), { parts: [part('body')] }], [modelName(UNITS, 'airstrike', 3), { parts: [part('body')] }], [AIRSTRIKE_BOMB, { parts: [part('airstrike_bomb')] }],
]);
test('the view: a mesh a level, doors and fans only near, bombs once each, nothing left behind', () => {
  const stage = { scene: new THREE.Scene() }, v = createAirstrikeView(stage, models(), () => 0), camera = new THREE.PerspectiveCamera();
  const count = (n) => v.meshes.find((m) => m.name === n).count, at = (y) => camera.position.set(0, 40 + y, 0);
  assert.ok(v.prewarm().length === v.meshes.length && v.meshes.every((m) => !m.visible) && !v.animating);
  at(50); v.update([plane({ side: 1 })], 0, 0.016, camera);
  assert.equal(count('airstrike 1 near'), 1); assert.equal(count('airstrike 1 doors'), 2); assert.equal(count('airstrike 1 fans'), 4); assert.equal(count('airstrike 0 near'), 0);
  at(100); v.update([plane({ side: 1 })], 0, 0.016, camera); assert.equal(count('airstrike 1 mid'), 1); assert.equal(count('airstrike 1 fans'), 0);
  at(200); v.update([plane({ side: 1 })], 0, 0.016, camera); assert.equal(count('airstrike 1 far'), 1);
  at(5); v.update([plane({ side: 1 })], 0, 0.016, camera); assert.equal(count('airstrike 1 near'), 0, 'not in the camera');
  at(50); v.update([plane({ side: 1, bay: 2 })], 0, 0.016, camera); assert.equal(v.bombs.length, 2); assert.equal(count('airstrike bombs'), 2);
  v.update([], 0, 0.016, camera); assert.ok(v.animating && v.bombs.length === 2, 'let go lands, whatever happens to the aircraft');
  for (let i = 0; i < 60; i++) v.update([], 0, 0.016, camera);
  assert.ok(!v.animating && v.meshes.every((m) => m.count === 0 && !m.visible));
  v.update([plane({ id: 9, bay: 5 })], 0, 0.016, camera); assert.equal(v.bombs.length, 0, 'who reconnects sees no bombs again');
  v.update(Array.from({ length: 6 }, (_, i) => plane({ id: 20 + i })), 0, 0.016, camera); assert.equal(count('airstrike 0 near'), 6); assert.equal(count('airstrike 0 fans'), 24);
  v.reset(); assert.ok(!v.animating); v.dispose(); assert.equal(stage.scene.children.length, 0);
});

test('online: the aircraft is interpolated, its bay and hits are the snapshot\'s', () => {
  const view = createOnlineView({ delay: 0.1, adapt: false }), f = (x, bay) => [[3, 1, x, 40, 0, 0, 2, 0, bay]];
  const base = { type: 'full', level: 'x', tanks: [], shells: [], craters: [], soot: [], felled: [], ghosts: [], routes: {}, stamps: { from: 0, data: [] }, structures: [] };
  view.applyFull({ ...base, t: 1, flights: f(0, -1) }, 1);
  view.applySnap({ type: 'snap', t: 1.1, tanks: [], shells: [], stamps: [], flights: f(10, 0) }, 1.1);
  const a = view.frame(1.15).aircraft; // drawn 0.1 s back
  assert.equal(a.length, 1); near(a[0].x, 5, 0.01); near(a[0].y, 40); assert.equal(a[0].hits, 2); assert.equal(a[0].side, 1); assert.equal(a[0].falling, false);
});

test('its sounds: the jets for as long as it flies, never silent, one whistle, and the bang where it comes down', () => {
  const played = [], loops = [];
  const audio = { play: (n, at) => played.push([n, at.x]), loop: (name) => { const l = { name, gain: 0, live: true, setGain(g) { l.gain = g; }, setRate() {}, setSpot() {}, stop() { l.live = false; } }; loops.push(l); return l; } };
  const s = createBomberSounds({ audio }), far = (x, z, out) => { out.gain = 0; out.pan = 0; out.cutoff = 900; out.rate = 1; }, step = (...flights) => s.update({ units: [], drones: [], flights }, far, true);
  step(plane()); assert.equal(loops[0].name, 'vulture_jets'); assert.ok(loops[0].gain > 0.1, 'heard from anywhere');
  for (const bay of [0, 1, 2, 3]) step(plane({ bay }));
  assert.deepEqual(played.map((p) => p[0]), ['vulture_whistle']);
  step(plane({ bay: 3, falling: true, x: 12 })); step(); assert.deepEqual(played.at(-1), ['destroyed', 12]); assert.equal(loops[0].live, false);
  step(plane({ id: 2 })); step(); assert.equal(played.length, 2, 'one that flew home makes no bang');
  const out = {}; for (const [type, name] of [['strikeBomb', 'bomb_blast'], ['strikeHit', 'hit_armour'], ['strikeDown', 'destroyed']]) { assert.ok(eventSound([{ type, x: 1, z: 2 }], 0, () => 'light', out)); assert.equal(out.name, name); }
  const { sounds } = JSON.parse(readFileSync(new URL('../assets/audio/manifest.json', import.meta.url)));
  for (const n of ['vulture_jets', 'vulture_whistle']) assert.ok(sounds.some((q) => q.name === n), n);
});
