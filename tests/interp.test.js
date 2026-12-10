import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSnapshotBuffer, wrapAngle } from '../src/net/interp.js';

const tank = (id, o = {}) => ({ id, side: 0, kind: 'light', x: 0, z: 0, heading: 0, turret: 0, hp: 100, mud: 0, ...o });
const snap = (t, tanks) => ({ t, tanks });
const near = (a, b, eps = 1e-6, msg) => assert.ok(Math.abs(a - b) <= eps, msg ?? `${a} != ${b}`);
const byId = (units, id) => units.find((u) => u.id === id);

test('interpolates between two snaps at now − 100 ms', () => {
  const buf = createSnapshotBuffer({ delay: 0.1 });
  buf.push(snap(1.0, [tank(1, { x: 0, z: 10, hp: 100 })]), 1.0);
  buf.push(snap(1.1, [tank(1, { x: 10, z: 20, hp: 80 })]), 1.1);
  const u = byId(buf.sample(1.15), 1); // render time 1.05: half way
  near(u.x, 5);
  near(u.z, 15);
  near(u.hp, 90);
  // prev* equal the current pose, so tank_view.update(units, 1) draws exactly this
  assert.equal(u.prevX, u.x);
  assert.equal(u.prevZ, u.z);
  near(u.speed, 100, 1e-6, 'speed along the heading (+x): 10 m in 0.1 s');
  // at render time exactly on the first snap
  const buf2 = createSnapshotBuffer({ delay: 0.1 });
  buf2.push(snap(1.0, [tank(1, { x: 0 })]), 1.0);
  buf2.push(snap(1.1, [tank(1, { x: 10 })]), 1.1);
  near(byId(buf2.sample(1.1), 1).x, 0);
});

test('shortest-angle heading interpolation across ±π', () => {
  const buf = createSnapshotBuffer({ delay: 0.1 });
  buf.push(snap(1.0, [tank(1, { heading: 3.0, turret: -3.0 })]), 1.0);
  buf.push(snap(1.1, [tank(1, { heading: -3.0, turret: 3.0 })]), 1.1);
  const u = byId(buf.sample(1.15), 1);
  // half way the short way round is pi, not 0 (the long way)
  near(Math.abs(wrapAngle(u.heading - Math.PI)), 0, 1e-9);
  near(Math.abs(wrapAngle(u.turret - Math.PI)), 0, 1e-9);
  assert.ok(u.heading <= Math.PI && u.heading > -Math.PI, 'wrapped into (-pi, pi]');
  // three quarters of the way: 3.0 + 0.212
  const q = byId(buf.sample(1.175), 1);
  near(wrapAngle(q.heading - (3.0 + 0.75 * (2 * Math.PI - 6) * 1)), 0, 1e-9);
});

test('holds the last snap, extrapolates at most 0.25 s', () => {
  // a single snap: held as it is
  const one = createSnapshotBuffer({ delay: 0.1 });
  one.push(snap(2.0, [tank(1, { x: 7 })]), 2.0);
  near(byId(one.sample(5), 1).x, 7);
  assert.equal(byId(one.sample(5), 1).speed, 0);

  // two snaps 0.1 s apart, moving 10 m/s along +x
  const buf = createSnapshotBuffer({ delay: 0.1 });
  buf.push(snap(1.0, [tank(1, { x: 0 })]), 1.0);
  buf.push(snap(1.1, [tank(1, { x: 1 })]), 1.1);
  near(byId(buf.sample(1.3), 1).x, 2, 1e-9, '0.1 s past the newest: extrapolated');
  near(byId(buf.sample(1.5), 1).x, 3.5, 1e-9, '0.3 s past: capped at 0.25 s');
  near(byId(buf.sample(9.0), 1).x, 3.5, 1e-9, 'long after: still held there');
  assert.equal(byId(buf.sample(9.0), 1).speed, 0, 'held: not moving');

  // older and repeated snaps are dropped; the newest still counts
  assert.equal(buf.push(snap(1.05, [tank(1, { x: 50 })]), 9.1), false);
  assert.equal(buf.push(snap(1.1, [tank(1, { x: 50 })]), 9.1), false);
  near(byId(buf.sample(9.2), 1).x, 3.5, 1e-9);

  // a tank that is gone from the newer snap (destroyed) is not drawn
  const d = createSnapshotBuffer({ delay: 0.1 });
  d.push(snap(1.0, [tank(1), tank(2)]), 1.0);
  d.push(snap(1.1, [tank(1)]), 1.1);
  assert.deepEqual(d.sample(1.15).map((u) => u.id), [1, 2], 'held until the newer snap\'s time');
  assert.deepEqual(d.sample(1.21).map((u) => u.id), [1], 'then gone');
});

test('after a gap jumps to the newest snap', () => {
  const step = 1 / 15;
  const at = (t) => tank(1, { x: 2 * t }); // 2 m/s
  // A background tab: snaps arrive on time until t = 1, then nothing reaches the page until
  // wall time 5, when the whole backlog arrives at once.
  const buf = createSnapshotBuffer({ delay: 0.1 });
  let t = 0;
  for (; t <= 1 + 1e-9; t += step) buf.push(snap(t, [at(t)]), t);
  near(byId(buf.sample(1.05), 1).x, 2 * 0.95, 0.02);
  for (; t <= 5 + 1e-9; t += step) buf.push(snap(t, [at(t)]), 5);
  const u = byId(buf.sample(5.0), 1);
  near(u.x, 2 * 4.9, 0.15, `jumps to the newest (x ${u.x}), no replay from 1 s`);

  // A stall: two snaps 2 s apart are not interpolated between, the newer one is shown.
  const stall = createSnapshotBuffer({ delay: 0.1 });
  stall.push(snap(1.0, [tank(1, { x: 0 })]), 1.0);
  stall.push(snap(3.0, [tank(1, { x: 20 })]), 3.0);
  near(byId(stall.sample(3.05), 1).x, 20);
  // past the newest after a stall: held, not extrapolated along the stall's 2 s of motion
  const held = byId(stall.sample(3.2), 1); // render time 3.1
  near(held.x, 20);
  assert.equal(held.speed, 0);

  // The page itself paused (no frames for a long while): the next sample is at the newest.
  const pause = createSnapshotBuffer({ delay: 0.1 });
  let s = 0;
  for (; s <= 1 + 1e-9; s += step) pause.push(snap(s, [at(s)]), s);
  near(byId(pause.sample(1.0), 1).x, 2 * 0.9, 0.02);
  for (; s <= 10 + 1e-9; s += step) pause.push(snap(s, [at(s)]), s); // snaps keep coming, no frames
  near(byId(pause.sample(10.05), 1).x, 2 * 9.95, 0.02);

  // A new match (match time goes back to 0): the buffer starts again from it.
  assert.equal(pause.push(snap(0, [tank(1, { x: -5 })]), 11), true);
  assert.equal(pause.size, 1);
  near(byId(pause.sample(11.1), 1).x, -5);
});

test('render clock: a late snapshot does not hold the picture back; render time never goes back', () => {
  const step = 1 / 15;
  const at = (t) => tank(1, { x: 10 * t }); // 10 m/s along +x
  // on time until t 1.0, then one snapshot (t 1.1) 0.3 s late
  const late = createSnapshotBuffer({ delay: 0.1 });
  for (let k = 0; k <= 10; k++) late.push(snap(k / 10, [at(k / 10)]), k / 10);
  near(byId(late.sample(1.05), 1).x, 9.5, 1e-9);
  late.push(snap(1.1, [at(1.1)]), 1.4);
  // the smallest offset (0) still counts: render time 1.3, 0.2 s past t 1.1 → x 13
  near(late.renderTime(1.4), 1.3, 1e-9);
  near(byId(late.sample(1.4), 1).x, 13, 1e-9);

  // latency rises from 0 to 0.3 s for longer than the offset window (45 snapshots): when the
  // last on-time offset rolls out, render time waits instead of stepping back
  const rise = createSnapshotBuffer({ delay: 0.1 });
  let lastRt = -Infinity, lastX = -Infinity;
  for (let k = 0; k <= 150; k++) {
    const t = k * step;
    const arrival = k < 45 ? t : t + 0.3;
    rise.push(snap(t, [at(t)]), arrival);
    const x = byId(rise.sample(arrival), 1).x;
    const rt = rise.renderTime(arrival);
    assert.ok(rt >= lastRt - 1e-12, `render time went back at snapshot ${k}: ${rt} < ${lastRt}`);
    assert.ok(x >= lastX - 1e-9, `tank stepped back at snapshot ${k}: ${x} < ${lastX}`);
    lastRt = rt;
    lastX = x;
  }
  // and it catches up with the new latency: 0.4 s behind the last arrival
  near(lastRt, 150 * step + 0.3 - 0.3 - 0.1, 1e-9);
});

test('tow and auto are carried through the buffer', () => {
  const buf = createSnapshotBuffer({ delay: 0.1 });
  const tow = { id: 9, side: 1, kind: 'light', x: 20, z: 4, heading: 0.5 };
  buf.push(snap(1.0, [tank(1, { kind: 'salvage', x: 0, tow: { ...tow, x: 10, z: 0, heading: 0 } })]), 1.0);
  buf.push(snap(1.1, [tank(1, { kind: 'salvage', x: 10, tow, auto: true })]), 1.1);
  const u = byId(buf.sample(1.15), 1); // half way: the tow pose is interpolated like a tank's
  assert.deepEqual([u.tow.id, u.tow.side, u.tow.kind], [9, 1, 'light']);
  near(u.tow.x, 15);
  near(u.tow.z, 2);
  near(u.tow.heading, 0.25);
  assert.equal(u.tow.prevX, u.tow.x);
  assert.equal(u.auto, true);
  assert.equal(byId(buf.sample(1.4), 1).auto, true, 'held past the newest snapshot too');
  const plain = createSnapshotBuffer({ delay: 0.1 });
  plain.push(snap(1.0, [tank(2)]), 1.0);
  assert.equal(byId(plain.sample(1.2), 2).tow, null);
  assert.equal(byId(plain.sample(1.2), 2).auto, false);
});

test('a sampled unit keeps its serial (Task 9: the number on its plates)', () => {
  const buf = createSnapshotBuffer({ delay: 0.1 });
  buf.push(snap(1.0, [tank(1, { serial: 5 })]), 1.0);
  buf.push(snap(1.1, [tank(1, { x: 1, serial: 5 })]), 1.1);
  assert.equal(byId(buf.sample(1.15), 1).serial, 5);
  assert.equal(byId(buf.sample(5), 1).serial, 5);
});

test('a sampled Scorpion keeps its deploy state and interpolates unfold (online legs and pod)', () => {
  const buf = createSnapshotBuffer({ delay: 0.1 });
  buf.push(snap(1.0, [tank(1, { kind: 'artillery', deploy: 1, unfold: 0.2 })]), 1.0);
  buf.push(snap(1.1, [tank(1, { kind: 'artillery', deploy: 1, unfold: 0.4 })]), 1.1);
  const u = byId(buf.sample(1.15), 1); // half way
  assert.equal(u.deploy, 1);
  near(u.unfold, 0.3);
  // only one snapshot / held: the newest values
  const one = createSnapshotBuffer({ delay: 0.1 });
  one.push(snap(1.0, [tank(1, { kind: 'artillery', deploy: 2, unfold: 1 })]), 1.0);
  const h = byId(one.sample(5), 1);
  assert.equal(h.deploy, 2);
  assert.equal(h.unfold, 1);
  // extrapolation never pushes unfold past 0..1
  const ex = createSnapshotBuffer({ delay: 0.1 });
  ex.push(snap(1.0, [tank(1, { kind: 'artillery', deploy: 1, unfold: 0.9 })]), 1.0);
  ex.push(snap(1.1, [tank(1, { kind: 'artillery', deploy: 1, unfold: 1 })]), 1.1);
  assert.ok(byId(ex.sample(1.4), 1).unfold <= 1);
  // other kinds: 0 and 0
  const t = createSnapshotBuffer({ delay: 0.1 });
  t.push(snap(1.0, [tank(2)]), 1.0);
  const v = byId(t.sample(1.0), 2);
  assert.equal(v.deploy, 0);
  assert.equal(v.unfold, 0);
});
