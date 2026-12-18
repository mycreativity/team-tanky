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
  constructor(tag) { this.tag = tag; this.children = []; this.style = {}; this.dataset = {}; this.hidden = false; this.width = 1; this.height = 1; this.clientWidth = 844; this.clientHeight = 390; }
  setAttribute(k, v) { this[k] = v; }
  addEventListener() {} removeEventListener() {}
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

const renderer = new Proxy({ domElement: new El('canvas'), shadowMap: {}, getClearColor: (c) => c, getClearAlpha: () => 1 }, { get: (o, k) => (k in o ? o[k] : noop) });
function boxModel(kind) {
  return { kind, lod: 1, name: `${kind}_lod1`, hull: new THREE.BoxGeometry(4, 2, 2), hullMatrix: new THREE.Matrix4(), turret: null, gun: null, turretAt: new THREE.Vector3(), gunAt: new THREE.Vector3(), legs: [], foot: -1, mask: null, digits: null, back: 0, xz: [] };
}
function stageWith(opts = {}) {
  const asked = [];
  const load = async (kind, lod) => { asked.push(`${kind}/${lod}`); return lod === 1 ? boxModel(kind) : null; };
  const stage = createStage({ root: new El('div'), renderer, load, shape: async () => null, ...opts });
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
