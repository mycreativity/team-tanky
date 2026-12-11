import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSnapshotBuffer } from '../src/net/interp.js';
import { createOnlineView } from '../src/net/online_view.js';
import { createUnitFade } from '../src/render/unit_fade.js';
import { createSelection } from '../src/input/selection.js';
import { STAMP_FLOATS } from '../src/sim/drive.js';

// Issue #118: the online frame path reuses its unit objects and arrays (src/net/interp.js, src/net/online_view.js).
// These tests pin that the values are those of the allocating computation, and that the consumers which keep
// something from one frame to the next do not see it rewritten under them.

const clone = (v) => structuredClone(v);
const tank = (id, o = {}) => ({ id, side: id < 9 ? 0 : 1, kind: 'light', x: id, z: id * 2, heading: 0.3 * id, turret: 0.1 * id, hp: 100, mud: 0, ...o });

/** A scripted match: [snapshot time, tanks] with a tank appearing, one destroyed, one leaving vision, a Scorpion unfolding, a salvage tank with a load, a stall and a new match. */
function script() {
  const out = [];
  for (let i = 0; i < 30; i++) {
    const t = 1 + i / 15;
    const tanks = [];
    for (let id = 1; id <= 12; id++) tanks.push(tank(id, { x: id + Math.sin(t + id) * 5, z: id * 2 + t * 3, heading: Math.sin(t * id) * 3.1, turret: Math.cos(t * id) * 3.1, hp: 100 - i, mud: i / 30 }));
    if (i >= 8) tanks.push(tank(20, { x: 40, z: 40 + i, hp: 90 })); // appears
    if (i < 12) tanks.push(tank(21, { x: 50 - i, z: 10 })); // destroyed: held until the next snapshot's time, then gone
    if (i >= 4 && i < 20) tanks.push(tank(22, { side: 1, x: 5 + i, z: 5 })); // leaves vision
    tanks.push(tank(23, { kind: 'scorpion', deploy: i < 10 ? 0 : 3, unfold: Math.min(1, i / 12), serial: 7 }));
    tanks.push(tank(24, { kind: 'salvage', tow: { id: 90, side: 0, kind: 'heavy', x: 60 + i, z: 60, heading: 0.5, lift: Math.min(1, i / 5), turret: 0.2 }, auto: i % 2 === 0, repair: i > 15 ? { phase: 'go', k: 0.5 } : null, exit: i > 25 ? { t: 1, clear: false, door: 1, hid: 1, building: null } : null }));
    out.push([t, tanks]);
  }
  out.push([1 + 29 / 15 + 2, [tank(1)]]); // a stall (more than the gap) and only one tank left
  return out;
}

test('pooled sample equals the allocating computation field by field over a scripted match', () => {
  const pooled = createSnapshotBuffer({ delay: 0.1 });
  const plain = createSnapshotBuffer({ delay: 0.1, pooled: false });
  const snaps = script();
  let now = 1, k = 0, checked = 0;
  while (k < snaps.length || now < 12) {
    now += 1 / 60;
    while (k < snaps.length && snaps[k][0] + 0.02 <= now) { pooled.push({ t: snaps[k][0], tanks: clone(snaps[k][1]) }, snaps[k][0] + 0.02); plain.push({ t: snaps[k][0], tanks: clone(snaps[k][1]) }, snaps[k][0] + 0.02); k++; }
    if (!pooled.size) continue;
    const a = pooled.sample(now), b = plain.sample(now);
    assert.deepEqual(a, b, `frame at ${now.toFixed(3)}`);
    assert.deepEqual(a.map((u) => Object.keys(u)), b.map((u) => Object.keys(u)), 'same fields in the same order');
    checked++;
  }
  assert.ok(checked > 300, `${checked} frames compared`);
});

test('the pool follows the tanks: no unit of a tank that is gone, the same object for one that stays', () => {
  const buf = createSnapshotBuffer({ delay: 0.1 });
  buf.push({ t: 1, tanks: [tank(1), tank(2), tank(3)] }, 1);
  buf.push({ t: 1.1, tanks: [tank(1), tank(2), tank(3)] }, 1.1);
  const first = buf.sample(1.15).map((u) => u);
  const again = buf.sample(1.16);
  assert.equal(again.length, 3);
  assert.equal(again[0], first[0], 'a staying tank keeps its object');
  buf.push({ t: 1.2, tanks: [tank(1)] }, 1.2);
  buf.push({ t: 1.3, tanks: [tank(1)] }, 1.3);
  const later = buf.sample(1.45);
  assert.deepEqual(later.map((u) => u.id), [1]);
  buf.push({ t: 1.4, tanks: [tank(1), tank(2, { x: 99 })] }, 1.4);
  buf.push({ t: 1.5, tanks: [tank(1), tank(2, { x: 99 })] }, 1.5);
  const back = buf.sample(1.55).find((u) => u.id === 2);
  assert.equal(back.x, 99, 'a tank that comes back is drawn from its new state, nothing of the old one');
  buf.reset();
  assert.deepEqual(buf.sample(2), []);
});

const T = (id, side, x, z, o = {}) => [id, side, o.kind ?? 'light', x, z, o.heading ?? 0, o.turret ?? 0, o.hp ?? 100, o.mud ?? 0];
const full = (o = {}) => ({
  type: 'full', side: 0, state: 'playing', mode: 'duel', t: 5, time: 595,
  tanks: [T(1, 0, 10, 10, { turret: 1 }), T(2, 0, 12, 10), T(6, 1, 50, 50, { turret: 2 })],
  routes: { 1: { dest: { x: 20, z: 10 }, path: [{ x: 15, z: 10 }, { x: 20, z: 10 }], target: 6, sight: true, reload: 0.5, fire: { x: 3, z: 4 } }, 2: { dest: { x: 1, z: 1 }, path: [{ x: 1, z: 1 }], target: null } },
  wrecks: [], shells: [], craters: [], soot: [], hq: [1500, 1500], result: null, stamps: { from: 0, stride: STAMP_FLOATS, data: [] }, ...o,
});
const snap = (t, o = {}) => ({ type: 'snap', t, time: 600 - t, tanks: [T(1, 0, 10 + (t - 5) * 10, 10, { turret: t }), T(2, 0, 12, 10), T(6, 1, 50, 50, { turret: 2 })], shells: [], events: [], stamps: { from: 0, stride: STAMP_FLOATS, data: [] }, ...o });

test('the view: a unit keeps no route fields from an earlier frame, and nothing a consumer holds is rewritten', () => {
  const v = createOnlineView();
  v.applyFull(full(), 100);
  const f1 = v.frame(100.2);
  const u1 = f1.units.find((u) => u.id === 1);
  assert.deepEqual([u1.target, u1.sight, u1.reload, u1.fire], [6, true, 0.5, { x: 3, z: 4 }]);
  const keysWithRoute = Object.keys(u1).sort();
  // The routes go: tank 1 has none in the next snapshot's list (routes: {2: ...} replaces them), tank 2 keeps its own.
  v.applySnap(snap(5.1, { routes: { 2: { dest: { x: 1, z: 1 }, path: [{ x: 1, z: 1 }], target: null } } }), 100.3);
  const f2 = v.frame(100.4);
  const u1b = f2.units.find((u) => u.id === 1);
  for (const key of ['path', 'dest', 'target', 'sight', 'reload', 'fire']) assert.equal(key in u1b, false, `no ${key} left over`);
  assert.ok(keysWithRoute.includes('path') && !Object.keys(u1b).includes('path'));
  assert.deepEqual(f2.units.find((u) => u.id === 2).path, [{ x: 1, z: 1 }], 'a tank that keeps a route keeps it');
});

test('a wreck takes the turret its tank was drawn with in the frame before, not the pooled unit\'s newer one', () => {
  const v = createOnlineView();
  v.applyFull(full(), 100); // tank 1: turret 1
  v.applySnap(snap(5.1, { tanks: [T(1, 0, 11, 10, { turret: 1 }), T(2, 0, 12, 10), T(6, 1, 50, 50)] }), 100.1);
  v.applySnap(snap(5.2, {
    tanks: [T(1, 0, 12, 10, { turret: 2.5 }), T(2, 0, 12, 10), T(6, 1, 50, 50)], // tank 1 still listed, its turret turned on
    events: [{ type: 'destroyed', id: 1, side: 0, kind: 'light', x: 12, z: 10, heading: 0.5, by: 6 }],
  }), 100.2);
  const drawn = v.frame(100.25); // render time 5.15: between the 5.1 and 5.2 snapshots, turret about 2
  const turret = drawn.units.find((u) => u.id === 1).turret;
  assert.ok(turret > 1.5 && turret < 2, `turret ${turret}`);
  assert.equal(drawn.wrecks.length, 0);
  const next = v.frame(100.31); console.log("DBG", turret, next.units.map((u) => [u.id, u.turret]), next.wrecks); // render time 5.21: the event is due, and the unit now has the turret 2.5-ish
  assert.ok(next.units.find((u) => u.id === 1).turret > turret, 'the pooled unit moved on');
  assert.equal(next.wrecks.length, 1);
  assert.equal(next.wrecks[0].turret, turret, 'the wreck keeps the turret of the last frame drawn before the event, as before pooling');
});

test('consumers that keep state between frames (unit fade, selection, routes) read the same from pooled units as from copies', () => {
  const v = createOnlineView();
  v.applyFull(full(), 100);
  const fadePooled = createUnitFade(), fadeCopies = createUnitFade();
  const selection = createSelection();
  let tt = 5, now = 100;
  for (let i = 0; i < 90; i++) {
    now += 1 / 60;
    if (i % 4 === 0) { tt += 1 / 15; v.applySnap(snap(tt, i > 50 ? { tanks: [T(1, 0, 11, 10), T(2, 0, 12, 10)], events: i === 52 ? [{ type: 'destroyed', id: 6, side: 1, kind: 'light', x: 50, z: 50, heading: 0, by: 1 }] : [] } : {}), now); }
    const f = v.frame(now);
    const copies = clone(f.units);
    const a = fadePooled.update(f.units, 0, 1 / 60, null, f.events);
    const b = fadeCopies.update(copies, 0, 1 / 60, null, f.events);
    assert.deepEqual(a.map((u) => u.id), b.map((u) => u.id));
    for (const u of a) assert.equal(fadePooled.alphaOf(u.id), fadeCopies.alphaOf(u.id), `alpha of ${u.id} at frame ${i}`);
    assert.equal(fadePooled.fading, fadeCopies.fading);
    // the selection keeps ids, never units: after a tank left the live list it is dropped, whatever the old frame held
    if (i === 3) selection.tap({ x: 0, y: 0, units: f.units, side: 0, screenOf: (u) => ({ x: 0, y: 0, r: 20, onScreen: true }), visibleIds: [1], ground: null, now: i });
    assert.deepEqual(selection.ids().every((id) => typeof id === 'number'), true);
  }
});

test('the arrays are reused from frame to frame, and an empty list of events is the shared frozen one', () => {
  const v = createOnlineView();
  v.applyFull(full(), 100);
  const f1 = v.frame(100.2);
  const units = f1.units, structures = f1.structures;
  const f2 = v.frame(100.25);
  assert.equal(f2.units, units, 'the same array: callers read it within the frame');
  assert.equal(f2.structures, structures);
  assert.equal(f2.events.length, 0);
  assert.ok(Object.isFrozen(f2.events));
});
