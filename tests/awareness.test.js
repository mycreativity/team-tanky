// Battle awareness (src/ui/awareness.js): edge positions for each side and corner of the screen,
// points behind the camera, sliding clear of the HUD and buttons, merging, the cap, expiry, the
// plateau and selected markers, and the camera glide.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createAwareness, edgePoint, slideClear, glideAt, clipInto, inView,
  HIT_LINGER, LOSS_LINGER, TAKING_HOLD, MARKER_MAX, MERGE_PX,
} from '../src/ui/awareness.js';

const W = 800, H = 400;
const RING = { left: 30, top: 30, right: 770, bottom: 370 }; // centre (400, 200)
const FX = 500, FZ = 300, HW = 100, HH = 50; // a top-down view: 200 m x 100 m around (500, 300)

/** Column-major top-down orthographic view-projection: clip x = (x - FX) / HW, clip y = -(z - FZ) / HH (north up). */
function topDown(fx = FX, fz = FZ, hw = HW, hh = HH) {
  const m = new Array(16).fill(0);
  m[0] = 1 / hw; m[12] = -fx / hw;
  m[9] = -1 / hh; m[13] = fz / hh;
  m[15] = 1;
  return m;
}

const at = (x, z, m = topDown()) => {
  const c = clipInto(m, x, 0, z, { x: 0, y: 0, w: 0 });
  const out = { x: NaN, y: NaN };
  return edgePoint(c, W, H, RING, out) ? out : null;
};
const near = (a, b, msg) => {
  assert.ok(a, `${msg}: a marker`);
  assert.ok(Math.abs(a.x - b.x) < 1e-6 && Math.abs(a.y - b.y) < 1e-6, `${msg}: got (${a.x}, ${a.y}), want (${b.x}, ${b.y})`);
};

test('nothing for a point in view, including on the very edge of the screen', () => {
  assert.equal(at(FX, FZ), null);
  assert.equal(at(FX + HW, FZ - HH), null, 'the top right corner of the screen is still in view');
  assert.equal(inView({ x: 0, y: 0, w: -1 }), false, 'behind the camera is never in view');
});

test('edge position on each side of the screen', () => {
  near(at(FX + 3 * HW, FZ), { x: 770, y: 200 }, 'east: right edge, middle');
  near(at(FX - 3 * HW, FZ), { x: 30, y: 200 }, 'west: left edge, middle');
  near(at(FX, FZ - 3 * HH), { x: 400, y: 30 }, 'north: top edge, middle');
  near(at(FX, FZ + 3 * HH), { x: 400, y: 370 }, 'south: bottom edge, middle');
  near(at(FX + 2 * HW, FZ + HH), { x: 770, y: 200 + 370 * 200 / 800 }, 'east and a little south: along the ray from the centre');
});

test('edge position at each corner of the screen', () => {
  // The ray from the centre (400, 200) to a ring corner, scaled out of view.
  const k = 3;
  near(at(FX + HW * (370 / 400) * k, FZ - HH * (170 / 200) * k), { x: 770, y: 30 }, 'top right');
  near(at(FX - HW * (370 / 400) * k, FZ - HH * (170 / 200) * k), { x: 30, y: 30 }, 'top left');
  near(at(FX + HW * (370 / 400) * k, FZ + HH * (170 / 200) * k), { x: 770, y: 370 }, 'bottom right');
  near(at(FX - HW * (370 / 400) * k, FZ + HH * (170 / 200) * k), { x: 30, y: 370 }, 'bottom left');
  const far = at(FX - 1e5, FZ - 1e5);
  assert.ok(far.x === 30 || far.y === 30, 'far to the north west: on the top or left edge');
});

test('a point behind the camera points the right way (not mirrored)', () => {
  // A camera at z = 100 looking north (-z): w = (100 - z) / 100; behind it w < 0.
  const m = new Array(16).fill(0);
  m[0] = 1; m[9] = -1; m[13] = 0; m[11] = -1 / 100; m[15] = 1;
  near(at(0, 200, m), { x: 400, y: 370 }, 'straight behind: the bottom edge, not the top');
  const sw = at(-300, 400, m);
  assert.equal(sw.y, 370, 'behind and to the west: bottom edge');
  assert.ok(sw.x < 400, 'behind and to the west: left of the centre');
});

test('a marker slides along the ring out of a keep-out, to the nearest free spot', () => {
  const out = { x: 0, y: 0 };
  const hud = { left: 300, top: 0, right: 500, bottom: 60 }; // the match HUD at the top centre
  assert.equal(slideClear(RING, 420, 30, [hud], 1, 22, out), true);
  near(out, { x: 522, y: 30 }, 'right of the HUD (nearer)');
  slideClear(RING, 380, 30, [hud], 1, 22, out);
  near(out, { x: 278, y: 30 }, 'left of the HUD (nearer)');
  slideClear(RING, 600, 30, [hud], 1, 22, out);
  near(out, { x: 600, y: 30 }, 'clear of it: unchanged');
  const menu = { left: 12, top: 12, right: 56, bottom: 56 }; // the top left corner
  slideClear(RING, 30, 30, [menu], 1, 22, out);
  assert.ok((out.x === 78 && out.y === 30) || (out.x === 30 && out.y === 78), `the corner slides off the menu button: (${out.x}, ${out.y})`);
  const all = { left: 12, top: 330, right: 100, bottom: 378 }; // [All] at the bottom left
  slideClear(RING, 60, 370, [all, menu], 2, 22, out);
  near(out, { x: 122, y: 370 }, 'right of [All] on the bottom edge');
  assert.equal(slideClear(RING, 400, 30, [{ left: 0, top: 0, right: W, bottom: H }], 1, 22, out), false, 'all blocked');
});

// A frame of the model: own tanks side 0.
const tank = (id, x, z, side = 0, hp = 100) => ({ id, side, kind: 'light', x, z, hp });
function frame(aw, o) {
  const n = aw.update({ now: 0, side: 0, units: [], events: [], matrix: topDown(), width: W, height: H, ring: RING, ...o });
  return aw.markers.slice(0, n).map((m) => ({ ...m }));
}

test('a hit on your tank out of view: a marker at its edge position in that frame, pulsing once, gone HIT_LINGER after the last hit', () => {
  const aw = createAwareness();
  const units = [tank(1, FX + 3 * HW, FZ)];
  const hit = { type: 'hit', id: 1, damage: 15, hp: 85 };
  let m = frame(aw, { now: 10, units, events: [hit] });
  assert.equal(m.length, 1);
  assert.equal(m[0].kind, 'hit');
  assert.equal(m[0].pulse, true, 'pulses in the hit frame');
  near(m[0], { x: 770, y: 200 }, 'right edge');
  m = frame(aw, { now: 10.1, units });
  assert.equal(m[0].pulse, false, 'once per hit');
  m = frame(aw, { now: 12, units, events: [hit] });
  assert.equal(m[0].pulse, true, 'a second hit pulses again');
  assert.equal(frame(aw, { now: 12 + HIT_LINGER - 0.01, units }).length, 1, 'still there');
  assert.equal(frame(aw, { now: 12 + HIT_LINGER + 0.01, units }).length, 0, 'gone a few seconds after the last hit');
});

test('no marker for a hit in view, on an enemy, or on a wreck', () => {
  const aw = createAwareness();
  const units = [tank(1, FX, FZ), tank(2, FX + 3 * HW, FZ, 1)];
  assert.equal(frame(aw, { now: 1, units, events: [{ type: 'hit', id: 1 }, { type: 'hit', id: 2 }, { type: 'hit', id: 9, damage: 0, hp: 0 }] }).length, 0);
});

test('three tanks under fire close together: one marker with a count of 3', () => {
  const aw = createAwareness();
  const units = [tank(1, FX + 3 * HW, FZ), tank(2, FX + 3 * HW, FZ + 5), tank(3, FX + 3.2 * HW, FZ - 5)];
  const m = frame(aw, { now: 1, units, events: units.map((u) => ({ type: 'hit', id: u.id })) });
  assert.equal(m.length, 1);
  assert.equal(m[0].count, 3);
  assert.ok(Math.abs(m[0].wx - (FX + (3 + 3 + 3.2) / 3 * HW)) < 1e-9, 'a tap glides to their middle');
});

test('markers far apart stay apart; at most MARKER_MAX show, the most urgent first', () => {
  const aw = createAwareness();
  // Seven own tanks around the view, far enough apart on the ring not to merge.
  const units = [];
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * 2 * Math.PI;
    units.push(tank(i + 1, FX + Math.cos(a) * 5 * HW, FZ + Math.sin(a) * 5 * HH));
  }
  const selected = (id) => true;
  const events = [{ type: 'hit', id: 7 }];
  const m = frame(aw, { now: 1, units, events, selected });
  assert.equal(m.length, MARKER_MAX);
  assert.equal(m[0].kind, 'hit', 'the hit comes first');
  for (let i = 0; i < m.length; i++) {
    for (let j = i + 1; j < m.length; j++) assert.ok(Math.hypot(m[i].x - m[j].x, m[i].y - m[j].y) >= MERGE_PX, 'no two overlap');
  }
});

test('a lost tank: a marker where it died, lingering LOSS_LINGER seconds', () => {
  const aw = createAwareness();
  const units = [tank(1, FX - 3 * HW, FZ)];
  frame(aw, { now: 1, units, events: [{ type: 'hit', id: 1 }] });
  const dead = { type: 'destroyed', id: 1, side: 0, kind: 'light', x: FX - 3 * HW, z: FZ };
  let m = frame(aw, { now: 2, units: [], events: [dead] });
  assert.equal(m.length, 1);
  assert.equal(m[0].kind, 'lost');
  near(m[0], { x: 30, y: 200 }, 'left edge');
  assert.equal(frame(aw, { now: 2 + LOSS_LINGER - 0.01 }).length, 1);
  assert.equal(frame(aw, { now: 2 + LOSS_LINGER + 0.01 }).length, 0);
  assert.equal(frame(createAwareness(), { now: 3, events: [{ ...dead, side: 1 }] }).length, 0, "the enemy's losses are not marked");
});

test('a point (one level point): marked while the enemy holds or takes it and it is out of view', () => {
  const points = [{ x: FX, z: FZ - 3 * HH }];
  const aw = createAwareness();
  assert.equal(frame(aw, { now: 0, points, capture: [{ owner: null, progress: 0 }] }).length, 0, 'nobody on it');
  assert.equal(frame(aw, { now: 0.1, points, capture: [{ owner: null, progress: -0.1 }] })[0]?.kind, 'plateau', 'side 1 taking it (progress towards -1)');
  assert.equal(frame(aw, { now: 0.1 + TAKING_HOLD - 0.05, points, capture: [{ owner: null, progress: -0.1 }] }).length, 1, 'held between snapshots');
  assert.equal(frame(aw, { now: 0.1 + TAKING_HOLD + 0.05, points, capture: [{ owner: null, progress: -0.1 }] }).length, 0, 'the bar stopped: gone');
  assert.equal(frame(aw, { now: 5, points, capture: [{ owner: 1, progress: -1 }] }).length, 1, 'held by the enemy');
  assert.equal(frame(aw, { now: 8, points, capture: [{ owner: 0, progress: 1 }] }).length, 0, 'held by you');
  assert.equal(frame(aw, { now: 9, points: [{ x: FX, z: FZ }], capture: [{ owner: 1, progress: -1 }] }).length, 0, 'in view');
  const aw1 = createAwareness();
  assert.equal(frame(aw1, { now: 0, side: 1, points, capture: [{ owner: 0, progress: 1 }] }).length, 1, 'from side 1: side 0 holds it');
});

test('three points: each marked on its own, with its own taking timer', () => {
  const points = [{ x: FX, z: FZ - 3 * HH }, { x: FX - 3 * HW, z: FZ }, { x: FX + 3 * HW, z: FZ }];
  const free = { owner: null, progress: 0 };
  const aw = createAwareness();
  assert.equal(frame(aw, { now: 0, points, capture: [free, free, free] }).length, 0);
  let m = frame(aw, { now: 0.1, points, capture: [free, { owner: 1, progress: -1 }, { owner: null, progress: -0.2 }] });
  assert.deepEqual(m.map((k) => k.kind), ['plateau', 'plateau'], 'held (north) and being taken (south)');
  assert.deepEqual(m.map((k) => k.key).sort((a, b) => a - b), [-3, -2], 'one key per point');
  m = frame(aw, { now: 0.1 + TAKING_HOLD + 0.05, points, capture: [free, { owner: 1, progress: -1 }, { owner: null, progress: -0.2 }] });
  assert.deepEqual(m.map((k) => k.key), [-2], 'the south bar stopped: only the held one stays');
});

test('selected tanks out of view: a quiet marker; a selected tank under fire shows only the alert', () => {
  const aw = createAwareness();
  const units = [tank(1, FX, FZ + 3 * HH), tank(2, FX, FZ + 3 * HH + 4), tank(3, FX, FZ), tank(4, FX - 3 * HW, FZ, 1)];
  const sel = new Set([1, 2, 3, 4]);
  let m = frame(aw, { now: 1, units, selected: (id) => sel.has(id) });
  assert.equal(m.length, 1, 'the in-view tank and the enemy give nothing');
  assert.equal(m[0].kind, 'selected');
  assert.equal(m[0].count, 2);
  near(m[0], { x: 400, y: 370 }, 'bottom edge');
  m = frame(aw, { now: 2, units, selected: (id) => sel.has(id), events: [{ type: 'hit', id: 1 }] });
  assert.equal(m.length, 1);
  assert.equal(m[0].kind, 'hit');
  assert.equal(m[0].count, 1, 'one tank under fire; the other selected tank merges in');
});

test('nothing without a side; a side change starts over', () => {
  const aw = createAwareness();
  const units = [tank(1, FX + 3 * HW, FZ)];
  assert.equal(frame(aw, { now: 1, side: null, units, events: [{ type: 'hit', id: 1 }] }).length, 0);
  frame(aw, { now: 1, units, events: [{ type: 'hit', id: 1 }] });
  assert.equal(frame(aw, { now: 1.1, units, side: 1 }).length, 0);
  assert.equal(frame(aw, { now: 1.2, units, side: 0 }).length, 0, 'the old hit is forgotten');
});

test('the glide eases out from the start to the target without overshoot', () => {
  const g = { x0: 0, z0: 0, x1: 100, z1: -50, t0: 1, dur: 0.4 };
  const out = { x: 0, z: 0 };
  assert.equal(glideAt(g, 1, out), false);
  assert.deepEqual(out, { x: 0, z: 0 });
  let last = 0;
  for (let t = 1; t < 1.4; t += 0.05) {
    glideAt(g, t, out);
    assert.ok(out.x >= last && out.x <= 100, 'monotone, never past the target');
    last = out.x;
  }
  glideAt(g, 1.1, out);
  assert.ok(out.x > 50, 'eases out: more than half way after a quarter of the time');
  assert.equal(glideAt(g, 1.41, out), true);
  assert.deepEqual(out, { x: 100, z: -50 });
});
