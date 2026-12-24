// The live hangar's state machine without a GPU (#272): createStage with a renderer that draws nothing, units from a box, and a clock
// and animation frames the test turns by hand. What it checks is where the unit stands and what moves, not pixels.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

register('./helpers/three_loader.mjs', import.meta.url);

// ---- a small stand-in for the browser
const noop = () => {};
const quiet = new Proxy({}, { get: (_, k) => (k === 'canvas' ? null : k === 'getImageData' || k === 'createImageData' ? () => ({ data: new Uint8ClampedArray(64 * 64 * 4) }) : noop) });
class El {
  constructor(tag) { this.tag = tag; this.children = []; this.style = {}; this.dataset = {}; this.classList = { toggle: noop, add: noop }; this.hidden = false; this.width = 1; this.height = 1; this.clientWidth = 844; this.clientHeight = 390; }
  setAttribute(k, v) { this[k] = v; }
  addEventListener(type, fn) { if (this.tag === 'img' && type === 'error') queueMicrotask(() => fn({})); } removeEventListener() {} // no picture loads here, and it says so
  append(...c) { this.children.push(...c); }
  remove() {}
  getContext() { return quiet; }
}
let clock = 1000;
let frames = [];
const media = { matches: false, listeners: new Set(), addEventListener(_, fn) { this.listeners.add(fn); }, removeEventListener(_, fn) { this.listeners.delete(fn); } };
Object.defineProperty(performance, 'now', { value: () => clock, configurable: true });
Object.assign(globalThis, {
  document: { createElement: (t) => new El(t), createElementNS: (_, t) => new El(t) },
  requestAnimationFrame: (fn) => { frames.push(fn); return frames.length; },
  cancelAnimationFrame: () => { frames = []; },
  addEventListener: noop, removeEventListener: noop, devicePixelRatio: 1, innerWidth: 844, innerHeight: 390,
  matchMedia: () => media, fetch: async () => ({ ok: false, status: 404 }),
});
/** Runs the animation frames for `ms` at 60 a second. */
async function run(ms) {
  for (const end = clock + ms; clock < end;) {
    clock += 1000 / 60;
    const due = frames; frames = [];
    for (const fn of due) fn(clock);
    await new Promise((r) => setImmediate(r)); // the model promises
  }
}

const THREE = await import('three');
const { UNIT_KINDS } = await import('../src/sim/kinds.js');
const [A, B, C, D] = UNIT_KINDS; // any four units of the game
const { createStage } = await import('../src/journey/stage/hangar.js');

const renderer = new Proxy({ domElement: new El('canvas'), shadowMap: {}, readRenderTargetPixels: (t, x, y, w, h, bytes) => bytes.fill(255), getClearColor: (c) => c, getClearAlpha: () => 1 }, { get: (o, k) => (k in o ? o[k] : noop) });
function boxModel(kind) {
  return { kind, lod: 1, name: `${kind}_lod1`, hull: new THREE.BoxGeometry(4, 2, 2), hullMatrix: new THREE.Matrix4(), turret: null, gun: null, turretAt: new THREE.Vector3(), gunAt: new THREE.Vector3(), legs: [], foot: -1, mask: null, digits: null, back: 0, xz: [] };
}
function stageWith(opts = {}) {
  const asked = [];
  const load = async (kind, lod) => { asked.push(`${kind}/${lod}`); return lod === 1 ? boxModel(kind) : null; };
  const stage = createStage({ root: new El('div'), renderer, load, card: (kind) => (opts.load ?? load)(kind, 1), shape: async () => null, hall: async () => { throw new Error('no hall in this test'); }, ...opts });
  return { stage, asked };
}
const atRest = (stage) => stage.debug.pose.every((v) => Math.abs(v) < 1e-9);

test('a lift that takes over a drive-in: the unit stands in the middle, nothing drives on (#272 review)', async () => {
  const { stage } = stageWith();
  await stage.show(A);
  assert.ok(atRest(stage));
  const drive = stage.show(A, { by: 'drive' });
  await run(900);
  assert.equal(stage.debug.move?.by, 'drive');
  assert.ok(!atRest(stage), 'the drive has moved the unit off the middle');
  const lift = stage.show(B, { by: 'lift' });
  assert.equal(await drive, 'replaced');
  assert.ok(atRest(stage), 'at once back in the middle');
  assert.equal(stage.debug.move?.by, 'lift');
  await run(1200);
  assert.equal(await lift, 'done');
  assert.equal(stage.kind, B);
  assert.equal(stage.debug.move, null);
  assert.ok(atRest(stage));
  assert.equal(stage.debug.onTable, 1);
  await run(100);
  assert.equal(frames.length, 0, 'nothing moves, no frame is asked for');
  stage.dispose();
});

test('a stand and a missing model that take over a drive-in leave the unit in the middle too', async () => {
  const { stage } = stageWith();
  stage.show(A, { by: 'drive' });
  await run(600);
  const stand = stage.show(B);
  assert.ok(atRest(stage));
  await run(50);
  assert.equal(await stand, 'done');
  assert.ok(atRest(stage));
  stage.show(C, { by: 'drive' });
  await run(600);
  assert.equal(await stage.show('not-a-unit'), 'missing');
  stage.dispose();
});

test('fast taps during a lift ask for the lod0 of the last one only, at the bottom', async () => {
  const { stage, asked } = stageWith();
  await stage.show(A);
  asked.length = 0;
  for (const k of [B, C, D]) { stage.show(k, { by: 'lift' }); await run(60); }
  await run(1500);
  assert.equal(stage.kind, D);
  assert.deepEqual([...new Set(asked.filter((a) => a.endsWith('/0')))], [`${D}/0`]); // the real loader keeps one promise per file
  stage.dispose();
});

test('reduced motion: a cross-fade cut short goes on from where it was, no pop; the system setting is followed', async () => {
  const { stage } = stageWith({ reduced: true });
  await stage.show(A);
  await stage.show(B, { by: 'lift' });
  await run(60); // the mortar is partly in
  const partly = stage.debug.fade;
  assert.ok(partly > 0 && partly < 1, `partly in: ${partly}`);
  await stage.show(C, { by: 'lift' });
  await run(1);
  assert.ok(stage.debug.fades.some((f) => Math.abs(f - partly) < 0.15), `the mortar fades out from ${partly}: ${stage.debug.fades}`);
  await run(400);
  assert.equal(stage.debug.fade, 1);
  assert.equal(stage.debug.fades.length, 0);
  stage.dispose();

  media.matches = false;
  const { stage: s2 } = stageWith();
  assert.equal(media.listeners.size, 1);
  media.matches = true;
  for (const fn of media.listeners) fn();
  await s2.show(A);
  await s2.show(B, { by: 'lift' }); // reduced now: a cross-fade, no lift
  assert.equal(s2.debug.move, null);
  s2.dispose();
  assert.equal(media.listeners.size, 0);
  media.matches = false;
});

test('a frame that throws is logged, asks for no more frames, and the next wake draws again', async () => {
  let broken = false, drawn = 0;
  const flaky = new Proxy(renderer, { get: (o, k) => (k === 'render' ? () => { if (broken) throw new Error('lost'); drawn++; } : o[k]) });
  const { stage } = stageWith({ renderer: flaky });
  await stage.show(A);
  await run(100);
  const warn = console.warn; let warned = 0; console.warn = () => { warned++; };
  broken = true;
  stage.setAngle(10);
  await run(100);
  assert.equal(warned, 1, 'one warning, no loop of errors');
  assert.equal(frames.length, 0);
  broken = false;
  const before = drawn;
  stage.setAngle(20);
  await run(50);
  assert.ok(drawn > before, 'drawn again');
  console.warn = warn;
  stage.dispose();
});

test('a model that did not load is tried again by a later show', async () => {
  let fetched = 0;
  globalThis.fetch = async () => { fetched++; return { ok: false, status: 404 }; };
  const { loadUnit, shapeOf } = await import('../src/journey/stage/models.js');
  const warn = console.warn; console.warn = noop;
  assert.equal(await loadUnit(A, 1), null);
  const first = fetched;
  assert.equal(await loadUnit(A, 1), null);
  assert.ok(fetched > first, 'asked again');
  const f2 = fetched;
  assert.equal(await shapeOf(A), null);
  assert.equal(await shapeOf(A), null);
  assert.equal(fetched, f2 + 2, 'the shape too');
  console.warn = warn;
});

// ---- the unit cards (#322)
const { cardCut, toPicture, CARD_W, CARD_H } = await import('../src/journey/stage/cards.js');

test('a card: the unit fills it, stands at its foot and keeps its shape', () => {
  for (const box of [[100, 100, 500, 200], [100, 100, 200, 500]]) { // a wide one, a high one
    const [x, y, w, h] = cardCut(box);
    assert.ok(Math.abs(w / h - CARD_W / CARD_H) < 1e-9);
    assert.ok(x < box[0] && y < box[1] && x + w > box[2] && y + h > box[3], 'all of it is in the cut');
    assert.ok(Math.abs((y + h - box[3]) / h - 0.02) < 1e-9, 'at the foot');
    assert.ok(Math.abs((x + w / 2) - (box[0] + box[2]) / 2) < 1e-9, 'in the middle');
  }
});

test('a card: the bytes turned over, and an edge keeps its colour', () => {
  const out = toPicture(new Uint8Array([100, 50, 25, 128, 0, 0, 0, 0, /* top */ 200, 100, 50, 255, 0, 0, 0, 0]), 2, 2);
  assert.deepEqual([...out.slice(0, 4)], [200, 100, 50, 255]);
  assert.deepEqual([...out.slice(8, 12)], [199, 100, 50, 128], 'half covered: the colour is not darker');
  assert.deepEqual([...out.slice(4, 8)], [0, 0, 0, 0]);
});

test('cards: one a frame, kept for the same look, none while the battle has the renderer, none after stop', async () => {
  globalThis.ImageData = class {};
  El.prototype.toDataURL = () => 'data:card';
  THREE.TextureLoader.prototype.loadAsync = async () => new THREE.Texture(); // the stickers' atlas
  const { stage } = stageWith();
  const look = { sticker: 'wolf', camo: 'desert' };
  const got = [];
  stage.cards([A, B, 'nope'], look, (kind, src) => got.push([kind, src]));
  await run(200);
  assert.deepEqual(got, [[A, 'data:card'], [B, 'data:card']]);
  got.length = 0;
  stage.cards([A, B], look, (kind) => got.push(kind));
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(got, [A, B], 'drawn before: at once, without a frame');
  got.length = 0;
  stage.suspend();
  stage.cards([A], { ...look, camo: 'woodland' }, (kind) => got.push(kind));
  await run(300);
  assert.deepEqual(got, [], 'the battle draws');
  stage.resume();
  await run(100);
  assert.deepEqual(got, [A]);
  got.length = 0;
  stage.cards([C], look, (kind) => got.push(kind))();
  await run(100);
  assert.deepEqual(got, [], 'stopped');
  stage.dispose();
});

// ---- the camera, the empty hall and the roller door (#407, #408)

/** An element that keeps its listeners, for turnable(). */
function surface() {
  const on = {};
  return { style: {}, contains: () => true, setPointerCapture() {}, addEventListener(t, fn) { on[t] = fn; }, removeEventListener(t) { delete on[t]; }, on,
    fire(type, id, x, y, more = {}) { on[type]({ pointerId: id, clientX: x, clientY: y, timeStamp: clock, target: null, preventDefault() {}, ...more }); } };
}

test('a drag takes the camera round and up while the hall empties: the empty hall and the frame still arrive (#408)', async () => {
  const { stage } = stageWith();
  await stage.show(A);
  await run(100);
  const el = surface(), off = stage.turnable(el);
  stage.frame('unit');
  await run(200);
  const before = stage.debug.view;
  el.fire('pointerdown', 1, 300, 200);
  el.fire('pointermove', 1, 200, 240);
  assert.ok(stage.debug.view.az > before.az + 20 && stage.debug.view.el > before.el, 'left: round to the right; down: up');
  await run(200); // the finger rests: no run-out
  el.fire('pointerup', 1, 200, 240);
  await run(900);
  assert.equal(stage.debug.hall.state.gear.value, 0, 'the equipment is gone, not half faded');
  assert.deepEqual(stage.debug.view.at, stage.debug.home.at, 'the unit stands where the frame has it');
  assert.ok(Math.abs(stage.debug.view.az - (stage.debug.home.az + 32)) < 1);
  stage.home();
  await run(900);
  assert.ok(Math.abs(stage.debug.view.az - stage.debug.home.az) < 1e-6);
  off();
  assert.deepEqual(Object.keys(el.on), [], 'nothing left behind');
  stage.dispose();
});

test('two fingers come closer on the unit page, not in the hub', async () => {
  const { stage } = stageWith();
  await stage.show(A);
  const el = surface(), off = stage.turnable(el);
  const pinch = () => { el.fire('pointerdown', 1, 300, 200); el.fire('pointerdown', 2, 400, 200); el.fire('pointermove', 2, 500, 200); el.fire('pointerup', 1, 300, 200); el.fire('pointerup', 2, 500, 200); };
  const hub = stage.debug.view.dist;
  pinch();
  assert.equal(stage.debug.view.dist, hub);
  stage.frame('unit', { now: true });
  const far = stage.debug.view.dist;
  pinch();
  assert.ok(stage.debug.view.dist < far * 0.8, `${stage.debug.view.dist} of ${far}`);
  off();
  stage.dispose();
});

test('the full screen strolls round by itself until a finger takes it; elsewhere nothing is drawn at rest', async () => {
  const { stage } = stageWith();
  await stage.show(A);
  stage.frame('unit', { now: true });
  await run(4000); // the flag settles
  const still = stage.debug.frames;
  await run(1000);
  assert.equal(stage.debug.frames, still, 'at rest: no frames');
  stage.frame('full');
  await run(1500);
  const az = stage.debug.view.az;
  await run(5000);
  assert.ok(stage.debug.view.az > az + 5, 'it goes round');
  media.matches = true; for (const fn of media.listeners) fn();
  await run(100);
  const calm = stage.debug.view.az;
  await run(3000);
  assert.equal(stage.debug.view.az, calm, 'not with reduced motion');
  media.matches = false; for (const fn of media.listeners) fn();
  stage.dispose();
});

test('the roller door: down and up in its time, told to who listens; a drive-in opens a shut one first', async () => {
  const { stage } = stageWith();
  await stage.show(A);
  const said = [];
  stage.on('door', (open) => said.push(open));
  stage.door(true, { now: true });
  stage.door(false);
  await run(1000);
  assert.ok(stage.debug.door > 0 && stage.debug.door < 1, 'on its way');
  await run(1200);
  assert.equal(stage.debug.door, 0);
  const drive = stage.show(B, { by: 'drive' });
  await run(500);
  assert.ok(stage.doorOpen && stage.debug.door > 0);
  assert.equal(stage.debug.move?.by, 'drive');
  await run(4000);
  assert.equal(await drive, 'done');
  assert.equal(stage.kind, B);
  assert.equal(stage.debug.door, 1);
  assert.deepEqual(said, [true, false, true]);
  stage.dispose();
});

test('a search holds the door: a drive-in that was still loading leaves it shut and the unit stands; doorBack gives it back (#407)', async () => {
  const { stage } = stageWith();
  const drive = stage.show(A, { by: 'drive' }); // still loading
  stage.skip();
  stage.door(false, { now: true, hold: true });
  await run(600);
  assert.equal(await drive, 'done');
  assert.ok(atRest(stage) && stage.kind === A);
  assert.equal(stage.debug.door, 0);
  assert.equal(stage.doorOpen, false);
  stage.door(true, { hold: true }); // found
  await run(1700);
  assert.equal(stage.debug.door, 1);
  stage.door(false, { now: true, hold: true });
  stage.doorBack();
  await run(1700);
  assert.equal(stage.debug.door, 1, 'open, as for a player who never shut it');
  stage.dispose();
});

test('the finer model arrives in the middle of the glide to the first view: the glide still ends there', async () => {
  let give;
  const long = (kind, lod, by) => { const m = boxModel(kind); return { ...m, lod, xz: new Float32Array([by, 1.5, -by, -1.5]), back: 0, height: 2.4 }; };
  const { stage } = stageWith({ load: (kind, lod) => (lod === 1 ? Promise.resolve(long(kind, 1, 3)) : kind === B ? new Promise((ok) => { give = () => ok(long(kind, 0, 3.4)); }) : Promise.resolve(null)) });
  await stage.show(A);
  stage.frame('unit', { now: true });
  stage.look({ az: 60, el: 20 });
  stage.show(B, { by: 'lift' });
  for (let i = 0; i < 60 && !(stage.debug.glide >= 0 || stage.debug.move?.phase === 'up'); i++) await run(17);
  await run(200);
  give();
  await run(1500);
  assert.equal(stage.debug.current.lod, 0);
  assert.ok(Math.abs(stage.debug.view.az - stage.debug.home.az) < 1e-6, `${stage.debug.view.az}`);
  assert.ok(Math.abs(stage.debug.view.dist - stage.debug.home.dist) < 1e-6);
  stage.dispose();
});

test('a finger whose end was never told does not make the next drag a pinch', async () => {
  const { stage } = stageWith();
  await stage.show(A);
  const el = surface(), off = stage.turnable(el);
  el.fire('pointerdown', 1, 300, 200, { isPrimary: true }); // a dialog comes over it: no pointerup
  const az = stage.debug.view.az;
  el.fire('pointerdown', 7, 300, 200, { isPrimary: true });
  el.fire('pointermove', 7, 250, 200, { isPrimary: true });
  assert.ok(stage.debug.view.az > az + 10);
  el.fire('lostpointercapture', 7, 250, 200);
  off();
  stage.dispose();
});

test('a drive-in of a player who keeps the door shut: one drawing a frame while it rolls down again, none at rest (#407)', async () => {
  const { stage } = stageWith();
  stage.door(false, { now: true });
  const before = globalThis.localStorage;
  Object.defineProperty(globalThis, 'localStorage', { value: { getItem: () => '0', setItem() {} }, configurable: true });
  try {
    const drive = stage.show(A, { by: 'drive' });
    for (let i = 0; i < 400 && stage.debug.move?.by !== 'drive'; i++) await run(16);
    for (let i = 0; i < 400 && stage.debug.move; i++) await run(16);
    assert.equal(await drive, 'done');
    assert.equal(stage.doorOpen, false);
    assert.ok(stage.debug.door > 0, 'on its way down');
    const n = stage.debug.frames;
    await run(300);
    assert.ok(stage.debug.frames - n <= 19, `${stage.debug.frames - n} drawings in 18 frames`);
    await run(6000);
    const rest = stage.debug.frames;
    await run(500);
    assert.equal(stage.debug.frames, rest);
  } finally { Object.defineProperty(globalThis, 'localStorage', { value: before, configurable: true, writable: true }); }
  stage.dispose();
});

test('a door that goes down during the drive-in: the unit stands inside at once (#407)', async () => {
  const { stage } = stageWith();
  stage.door(true, { now: true });
  const drive = stage.show(A, { by: 'drive' });
  for (let i = 0; i < 400 && stage.debug.move?.by !== 'drive'; i++) await run(16);
  await run(200);
  stage.door(false, { hold: true });
  assert.equal(stage.debug.move, null);
  assert.equal(await drive, 'done');
  assert.ok(atRest(stage));
  await run(2500);
  assert.equal(stage.debug.door, 0);
  stage.dispose();
});

test('a search that shuts the door on a loading drive-in: the finer model still comes (#407)', async () => {
  let go; const late = new Promise((ok) => { go = ok; });
  const { stage } = stageWith({ load: async (kind, lod) => { if (lod === 0) { await late; return { ...boxModel(kind), lod: 0 }; } return boxModel(kind); } });
  const drive = stage.show(A, { by: 'drive' });
  stage.door(false, { now: true, hold: true });
  await run(600);
  assert.equal(await drive, 'done');
  go();
  await run(500);
  assert.equal(stage.debug.current?.lod, 0);
  stage.dispose();
});

test('the Owl stands in the hangar with its antenna tilted back round its pin; the parts it shares with the battle stay as they were (#404)', async () => {
  const { standing } = await import('../src/journey/stage/models.js');
  const part = (name, x, y, z) => ({ name, geometry: null, matrix: new THREE.Matrix4().makeTranslation(x, y, z) });
  const parts = [part('hull', 0, 0, 0), part('mast_4', 0.03, 3.19, 0), part('panel', 0.03, 3.42, 0), part('wing_l', 0.39, 3.42, -0.84), part('wing_r', 0.39, 3.42, 0.84)];
  const shown = standing('radar', parts), at = (p, x, y, z) => new THREE.Vector3(x, y, z).applyMatrix4(p.matrix);
  assert.equal(shown[0], parts[0]);
  assert.equal(shown[1], parts[1], 'the mast stays');
  assert.ok(at(shown[2], 0, 0, 0).distanceTo(new THREE.Vector3(0.03, 3.42, 0)) < 1e-9, 'the pin stays');
  const top = at(shown[2], 0, 1, 0); // the panel's upper edge goes back and down
  assert.ok(Math.abs(top.x - 0.03 + Math.sin(Math.PI / 12)) < 1e-9 && Math.abs(top.y - 3.42 - Math.cos(Math.PI / 12)) < 1e-9, `${top.x}, ${top.y}`);
  for (const [i, z] of [[3, -0.84], [4, 0.84]]) assert.ok(at(shown[i], 0, 0, 0).distanceTo(at(shown[2], 0.36, 0, z)) < 1e-9, `${shown[i].name} stays on its hinge`);
  assert.ok(at(parts[2], 0, 1, 0).distanceTo(new THREE.Vector3(0.03, 4.42, 0)) < 1e-9, 'the file\'s own part');
  assert.equal(standing('heavy', parts), parts);
});

test('a drive-in waits for the hub model, the hall and the parked units; nothing is exchanged during it or after it (#426)', async () => {
  const gate = () => { let go; const p = new Promise((ok) => { go = ok; }); return [p, go]; };
  const [fine, fineIn] = gate(), [hall, hallIn] = gate(), [bay, bayIn] = gate();
  const { stage } = stageWith({
    load: async (kind, lod) => { if (lod === 0) { await fine; return { ...boxModel(kind), lod: 0 }; } if (kind === B) await bay; return boxModel(kind); },
    hall: async () => { await hall; throw new Error('no hall in this test'); },
  });
  stage.setParked([B]);
  const drive = stage.show(A, { by: 'drive' });
  const still = async (why) => { await run(300); assert.equal(stage.debug.move, null, why); assert.equal(stage.kind, null, why); };
  await still('nothing is there');
  fineIn(); await still('the hall is not there');
  hallIn(); await still('the parked unit is not there');
  bayIn();
  await run(100);
  assert.equal(stage.debug.move?.by, 'drive');
  const seen = new Set();
  for (let i = 0; i < 300; i++) { await run(16); seen.add(`${stage.debug.current?.lod}/${stage.debug.onTable}`); }
  assert.equal(await drive, 'done');
  assert.deepEqual([...seen], ['0/1'], 'one model all the way');
  stage.dispose();
});

test('a finer model that comes later comes in over the other one, which stays until it is hidden (#426)', async () => {
  let go; const late = new Promise((ok) => { go = ok; });
  const { stage } = stageWith({ load: async (kind, lod) => { if (lod === 0) { if (kind === B) await late; else return null; return { ...boxModel(kind), lod: 0 }; } return boxModel(kind); } });
  await stage.show(A);
  await run(100);
  await stage.show(B);
  await run(500);
  assert.equal(stage.debug.current.lod, 1);
  go();
  await run(50);
  assert.equal(stage.debug.current.lod, 0);
  assert.ok(stage.debug.fade < 1, 'on its way in');
  assert.deepEqual(stage.debug.fades, [1], 'the other one is whole under it');
  await run(1000);
  assert.equal(stage.debug.fade, 1);
  assert.equal(stage.debug.onTable, 1);
  stage.dispose();
});

test('the cards leave the line to the hangar in sight: no other unit is fetched before it is there (#426)', async () => {
  let go; const hall = new Promise((ok) => { go = ok; });
  const { stage, asked } = stageWith({ hall: async () => { await hall; throw new Error('no hall in this test'); } });
  stage.show(A, { by: 'drive' });
  const stop = stage.cards([A, B, C], { sticker: null, camo: null }, () => {});
  await run(300);
  assert.ok(!asked.some((a) => a.startsWith(B) || a.startsWith(C)), asked.join());
  go();
  await run(200);
  assert.ok(!asked.some((a) => a.startsWith(B)), 'the unit drives in first');
  await run(5000);
  assert.ok(asked.includes(`${B}/1`));
  stop();
  stage.dispose();
});

/** A renderer that makes a program for each kind of material and target, as three.js does, and notes every drawing: `late` are the programs a drawing had to wait for. */
function programRenderer() {
  const kindOf = (m) => [m.type, m.side, m.vertexColors, m.depthPacking, m.vertexShader, m.fragmentShader, JSON.stringify(m.defines), m.customProgramCacheKey(), r.target === null || !!r.target.isXRRenderTarget].join('|');
  const program = (m) => { const k = kindOf(m); if (!r.made.has(k)) r.made.set(k, { isReady: () => r.linked }); return r.made.get(k); };
  const r = {
    made: new Map(), linked: false, asks: 0, draws: [], late: [], target: null, domElement: new El('canvas'), shadowMap: {},
    readRenderTargetPixels: (t, x, y, w, h, bytes) => bytes.fill(255), getClearColor: (c) => c, getClearAlpha: () => 1,
    getRenderTarget: () => r.target, setRenderTarget(t) { r.target = t; },
    compile(root) { r.asks++; const all = new Set(); root.traverse((o) => { if (o.material) { all.add(o.material); program(o.material); } }); return all; },
    properties: { get: (m) => ({ currentProgram: program(m) }) },
    render(scene) {
      const seen = [];
      scene.traverseVisible((o) => { if (o.material) seen.push(o); });
      for (const o of seen) { if (!r.made.has(kindOf(o.material))) r.late.push(o.material.type); program(o.material); }
      r.draws.push({ scene, seen, shades: !!r.shadowMap.needsUpdate, small: r.target?.width === 1 });
      r.shadowMap.needsUpdate = false;
    },
  };
  return new Proxy(r, { get: (o, k) => (k in o ? o[k] : noop) });
}

const PARTS = ['floor', 'shell', 'steel', 'gear', 'curtain', 'platform', 'rim', 'shaft', 'glow'];
/** The hall's model once `files` is there. */
const hallAfter = (files) => async () => { await files; const scene = new THREE.Group(); for (const name of PARTS) scene.add(Object.assign(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1)), { name })); return { scene }; };
const real = () => new Promise((ok) => { setTimeout(ok, 15); }); // rehearse() looks again after some real time

test('the first picture: nothing is drawn while a file or a program is on its way, then each thing once under the painted picture, and no program is made later (#416)', async () => {
  const image = globalThis.Image, r = programRenderer(), parts = PARTS;
  globalThis.Image = class { width = 4; height = 4; set src(_) { queueMicrotask(() => this.onload()); } };
  globalThis.ImageData ??= class {}; El.prototype.toDataURL ??= () => 'data:card';
  let filesIn; const files = new Promise((ok) => { filesIn = ok; });
  try {
    const { stage } = stageWith({ renderer: r, hall: hallAfter(files) });
    const { scene, hall } = stage.debug;
    stage.setParked([B]);
    stage.show(A, { by: 'drive' });
    await run(300);
    const asked = r.made.size;
    assert.equal(asked, 18, 'the programs of all that may come are asked for at once: the hall, the flag, a unit (one that is all there and one that fades, #495), the shadows, the copy');
    filesIn();
    for (let i = 0; i < 4; i++) { await run(100); await real(); }
    assert.ok(hall.parts.floor, 'the files are there');
    assert.equal(r.draws.length, 0, 'but no program is');
    r.linked = true;
    for (let i = 0; i < 40 && !stage.debug.frames; i++) { await real(); await run(17); }
    const first = r.draws.findIndex((d) => d.scene === scene && d.seen.length > 12), before = r.draws.slice(0, first).filter((d) => d.scene === scene);
    assert.ok(first > 0, 'a whole picture at last');
    for (const name of [...parts, 'outside', 'halos']) assert.deepEqual(before.filter((d) => d.seen.includes(hall.parts[name])).map((d) => d.seen.length), [1], `${name}: once, alone`);
    assert.ok(before.length >= parts.length + 5, 'a unit, its shade, the flag and the parked unit too');
    assert.deepEqual(before.filter((d) => d.shades).map((d) => d.seen.length), [2], "the lights' shadow maps once, before a card can be the first to draw them");
    const rehearsed = r.draws.findLastIndex((d) => d.small);
    assert.ok(r.draws.slice(rehearsed + 1, first).filter((d) => d.seen[0]?.material.uniforms?.uStep).length >= 3 * 3, "the floor's shadow once in the rehearsal, besides the two of the first picture (three blurs each)");
    assert.deepEqual([hall.parts.shaft.visible, hall.parts.outside.visible, hall.parts.floor.frustumCulled], [false, stage.debug.door > 0, true], 'and all is as it was: no shaft while the lift is up, the view only through an open door');
    assert.ok(r.draws[first].seen.every((o) => scene.getObjectById(o.id)), 'no stand-in stays');
    await run(6000); // it drives in
    assert.equal(stage.kind, A);
    stage.show(C, { by: 'lift' });
    await run(3000);
    stage.frame('full'); stage.door(false);
    await run(1500);
    const cards = [], stop = stage.cards([A, D], { sticker: null, camo: null }, (kind) => cards.push(kind));
    await run(1000);
    assert.deepEqual([stage.kind, cards], [C, [A, D]]);
    assert.deepEqual([r.late, r.made.size], [[], asked], 'nothing was made at a drawing, or for a target nobody draws into');
    stop();
    stage.dispose();
  } finally { globalThis.Image = image; }
});

test('a hangar that took longer than its wait opens, and what was not drawn before is not drawn between the pictures (#416)', async () => {
  const image = globalThis.Image, wait = globalThis.setTimeout, r = programRenderer();
  globalThis.Image = class { width = 4; height = 4; set src(_) { queueMicrotask(() => this.onload()); } };
  let over; globalThis.setTimeout = (fn, ms, ...x) => { if (ms === 15000) { over = fn; return 0; } return wait(fn, ms, ...x); };
  try {
    const { stage } = stageWith({ renderer: r, hall: hallAfter(Promise.resolve()) });
    stage.show(A, { by: 'stand' });
    for (let i = 0; i < 4; i++) { await run(100); await real(); }
    assert.deepEqual([stage.debug.frames, r.draws.length], [0, 0], 'the programs are not there');
    over();
    await run(100);
    assert.ok(stage.debug.frames > 0, 'it opens');
    r.linked = true;
    for (let i = 0; i < 4; i++) { await real(); await run(50); }
    assert.equal(r.draws.filter((d) => d.small).length, 0, 'no rehearsal in sight');
    stage.dispose();
  } finally { globalThis.Image = image; globalThis.setTimeout = wait; }
});

test('a battle that comes during the first picture: nothing is drawn or asked for with its renderer, and the hangar is there afterwards (#416)', async () => {
  const image = globalThis.Image, r = programRenderer();
  let pictures; globalThis.Image = class { width = 4; height = 4; set src(_) { pictures.then(() => this.onload()); } };
  try {
    for (const early of [true, false]) { // before the files, or while the programs are made
      Object.assign(r, { linked: false, draws: [], sent: 0, initTexture: () => { r.sent++; } });
      let filesIn; const files = pictures = new Promise((ok) => { filesIn = ok; });
      const { stage } = stageWith({ renderer: r, hall: hallAfter(files) });
      stage.show(A, { by: 'stand' });
      await run(100);
      const placed = r.asks;
      stage.show(B, { by: 'stand' });
      await run(100);
      assert.ok(r.asks > placed, 'a unit that comes: its programs are asked for');
      if (!early) { filesIn(); for (let i = 0; i < 4; i++) { await run(50); await real(); } }
      stage.suspend();
      const asks = r.asks;
      if (early) filesIn();
      r.linked = true;
      stage.show(C, { by: 'stand' });
      for (let i = 0; i < 4; i++) { await run(50); await real(); }
      assert.equal(stage.kind, C);
      assert.equal(r.sent > 0, !early, 'its pictures go to the graphics card only while the hangar has it');
      assert.deepEqual([r.draws.length, r.asks], [0, asks], early ? 'before the files' : 'while the programs are made');
      stage.resume();
      await run(200);
      assert.ok(stage.debug.frames > 0, 'after the battle it is drawn');
      stage.dispose();
    }
  } finally { globalThis.Image = image; }
});

/** Draws the strolling full screen for `ms` with `each` ms a frame. */
async function stroll(ms, each) {
  for (const end = clock + ms; clock < end;) {
    clock += each;
    const due = frames; frames = [];
    for (const fn of due) fn(clock);
    await new Promise((r) => setImmediate(r));
  }
}

test('a hangar that misses 30 frames a second lowers its ratio in steps, down to 1, and never raises it (#447)', async () => {
  globalThis.devicePixelRatio = 2.625;
  const set = [], own = new Proxy(renderer, { get: (o, k) => (k === 'setPixelRatio' ? (v) => set.push(v) : o[k]) });
  const { stage } = stageWith({ renderer: own, maxRatio: 1.5 });
  try {
    await stage.show(A);
    stage.frame('full');
    await stroll(12000, 1000 / 60);
    assert.equal(stage.debug.ratio, 1.5, 'fast enough: as sharp as the preset allows');
    await stroll(1300, 40);
    assert.equal(stage.debug.ratio, 1.25, 'one step after some thirty slow frames');
    await stroll(6000, 40);
    assert.equal(stage.debug.ratio, 1, 'the lowest step');
    await stroll(20000, 1000 / 144);
    assert.equal(stage.debug.ratio, 1, 'fast again: it stays');
    stage.suspend();
    set.length = 0;
    stage.resume();
    assert.deepEqual(set, [1], 'after a battle its own ratio again, the lowered one');
  } finally { globalThis.devicePixelRatio = 1; stage.dispose(); }
});

test('rests, a hitch and a phone held at 30 do not lower the ratio (#447)', async () => {
  globalThis.devicePixelRatio = 3;
  const { stage } = stageWith({ maxRatio: 2 });
  try {
    await stage.show(A);
    stage.frame('full');
    await stroll(10000, 1000 / 30);
    assert.equal(stage.debug.ratio, 2, '30 a second is not missed');
    stage.frame('hub');
    await run(2000);
    for (let i = 0; i < 60; i++) { clock += 400; stage.frame(i % 2 ? 'unit' : 'hub'); await run(34); } // short movements with a rest before each
    assert.equal(stage.debug.ratio, 2, 'a rest is no slow frame');
    stage.frame('full');
    await run(3000);
    clock += 200;
    await run(3000);
    assert.equal(stage.debug.ratio, 2, 'one hitch is not either');
  } finally { globalThis.devicePixelRatio = 1; stage.dispose(); }
});

test('covered by the rank road (still, #453) nothing is loaded, made or sent to the graphics card; it all goes on after it', async () => {
  let fineIn; const fine = new Promise((ok) => { fineIn = ok; });
  const asked = [], sent = [];
  const card = new Proxy(renderer, { get: (o, k) => (k === 'initTexture' ? (t) => sent.push(t) : o[k]) });
  const { stage } = stageWith({ renderer: card, load: async (kind, lod) => { asked.push(`${kind}/${lod}`); if (lod === 0) { if (kind !== A) return null; await fine; return { ...boxModel(kind), lod: 0 }; } return boxModel(kind); } });
  await stage.show(A);
  await run(100);
  assert.equal(stage.debug.current.lod, 1);
  stage.still(true);
  asked.length = sent.length = 0;
  const on = stage.debug.onTable, drawn = stage.debug.frames;
  fineIn(); // the finer model was on its way when the road opened
  stage.setParked([B, C]);
  const next = stage.show(D);
  await run(12000); // longer than the painted picture waits
  assert.deepEqual([asked, sent, stage.debug.onTable, stage.debug.current.lod, stage.debug.frames], [[], [], on, 1, drawn]);
  stage.still(false);
  await run(3000);
  assert.equal(await next, 'done');
  assert.equal(stage.kind, D);
  assert.ok(asked.includes(`${B}/1`) && asked.includes(`${C}/1`) && asked.includes(`${D}/1`), asked.join());
  assert.equal(frames.length, 0, 'at rest again');
  stage.dispose();
});

test('the finer model that came while the road was open comes in after it; a hangar that was covered at its very start still opens', async () => {
  let fineIn; const fine = new Promise((ok) => { fineIn = ok; });
  const { stage } = stageWith({ load: async (kind, lod) => { if (lod === 0) { await fine; return { ...boxModel(kind), lod: 0 }; } return boxModel(kind); } });
  let isOpen = false;
  stage.opened.then(() => { isOpen = true; });
  stage.still(true); // the road, right after a cold start
  const first = stage.show(A);
  await run(2000);
  assert.deepEqual([stage.kind, isOpen], [null, false]);
  stage.still(false);
  await first; // the finer model has its own time for itself
  await run(1000);
  assert.deepEqual([stage.kind, stage.debug.current.lod, isOpen], [A, 1, true]);
  stage.still(true);
  fineIn();
  await run(500);
  assert.equal(stage.debug.current.lod, 1, 'not under the road');
  stage.still(false);
  await run(2000);
  assert.equal(stage.debug.current.lod, 0);
  assert.equal(stage.debug.onTable, 1);
  stage.dispose();
});
