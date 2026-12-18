// Issue #261: placing looks only at the wrecks the side knows (structures.js wreckKnown / knownTo): a refusal tells nothing of a wreck it has not seen.
// At arrival the Mule finds a wreck that lies there after all (startStructure): it is seen from then on and the job ends as for any wreck.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNavGrid } from '../src/world/navgrid.js';
import { RULES } from '../src/sim/rules.js';
import { SIM_DT } from '../src/sim/drive.js';
import { baseOf, createMatch, drainEvents, stepMatch } from '../src/sim/match.js';
import { canPlace, moveSeen, orderPlace, wreckKnown } from '../src/sim/structures.js';
import { createBot } from '../src/sim/bot.js';
import { dropTow, orderAuto } from '../src/sim/salvage.js';
import { orderBuild } from '../src/sim/jobs.js';
import { fixtureLevel } from '../tools/level_fixture.js';
import { giveHq } from './helpers/hq.js';

RULES.power.cost = 0;
const level = fixtureLevel();
const based = () => {
  const m = createMatch(level, buildNavGrid(level), { mode: 'sandbox', seed: 3, scrap: false });
  giveHq(m, 0); giveHq(m, 1);
  m.money = [1e6, 1e6];
  m.combat = false;
  return m;
};
const mule = (m) => Object.assign(m.tanks.find((t) => t.side === 0 && t.kind === 'salvage'), { upgraded: true }); // only an upgraded Mule builds a turret (#242)
const near = (dx, dz = 0) => { const b = baseOf(level, 0); return [b.x + dx, b.z + dz]; };
const wreckAt = (id, x, z, seen = [false, false], side = 1) => ({ id, side, kind: 'heavy', x, z, heading: 0, turret: 0, seen });
const answer = (m, x, z, side = 0) => { const r = canPlace(m, side, 'gunTurret', x, z); return JSON.stringify([r.ok, r.reason, r.cells]); };
const until = (m, done, limit = 60) => { const ev = []; for (let i = 0; i < limit / SIM_DT; i++) { if (done()) return ev; stepMatch(m); ev.push(...drainEvents(m)); } assert.fail(`not within ${limit} s`); };

test('canPlace gives the same answer with and without a wreck the side has not seen, on the place, in its gap and at its door', () => {
  const m = based(), [x, z] = near(50, 20);
  for (const [dx, dz] of [[0, 0], [3, 0], [0, 4], [-6, 2], [9, 0]]) {
    const before = answer(m, x, z), after = (() => { m.wrecks.push(wreckAt(900, x + dx, z + dz)); const a = answer(m, x, z); m.wrecks.length = 0; return a; })();
    assert.equal(after, before, `wreck at ${dx},${dz}`);
  }
  assert.equal(JSON.parse(answer(m, x, z))[0], true);
});

test('canPlace refuses for a wreck the side knows: its own, one it has seen, the level\'s scrap', () => {
  const m = based(), [x, z] = near(50, 20);
  for (const w of [wreckAt(900, x, z, [true, false]), wreckAt(901, x, z, [true, false], 0), { ...wreckAt(902, x, z), seen: undefined, side: null }]) {
    m.wrecks.push(w);
    assert.equal(canPlace(m, 0, 'gunTurret', x, z).reason, 'unit', `${w.id}`);
    m.wrecks.length = 0;
  }
  m.wrecks.push(wreckAt(900, x, z, [false, true]));
  assert.equal(canPlace(m, 0, 'gunTurret', x, z).ok, true, 'seen by the other side only');
  assert.equal(canPlace(m, 1, 'gunTurret', x, z).reason, 'unit');
});

test('the order is accepted the same with an unseen wreck on the place', () => {
  const [a, b] = [based(), based()], [x, z] = near(50, 20);
  b.wrecks.push(wreckAt(900, x, z));
  assert.deepEqual(orderBuild(b, 0, null, 'gunTurret', x, z), orderBuild(a, 0, null, 'gunTurret', x, z));
});

test('a wreck is seen from when a unit of the side sees it, and not any more once shoved where it is not seen', () => {
  const m = based(), t = mule(m), [x, z] = near(60, 30);
  const w = wreckAt(900, x, z);
  m.wrecks.push(w);
  assert.equal(wreckKnown(w, 0), false);
  t.x = x + 5; t.z = z;
  stepMatch(m); stepMatch(m);
  until(m, () => w.seen[0]);
  assert.equal(wreckKnown(w, 0), true);
  t.x = 0; t.z = 0; t.hp = 0; // the viewer is gone
  m.tanks = m.tanks.filter((k) => k.side !== 0);
  m.structures.forEach((s) => { if (s.side === 0) s.ruin = true; });
  w.x += 30;
  moveSeen(m, w);
  assert.equal(w.seen[0], false);
  assert.equal(w.seen[1], false);
});

test('a Mule that finds an unseen wreck on the place: it is seen, no building stands on it, the job ends after blockedFor with the money back', () => {
  const m = based(), t = mule(m), [x, z] = near(50, 20), w = wreckAt(900, x, z);
  m.wrecks.push(w);
  assert.equal(orderBuild(m, 0, null, 'gunTurret', x, z).ok, true);
  const ev = until(m, () => t.jobs[0]?.wait === 'blocked'), at = m.time;
  ev.push(...until(m, () => !t.jobs.length));
  assert.ok(Math.abs(m.time - at - RULES.build.blockedFor) < 0.6, `${m.time - at}`);
  assert.equal(w.seen[0], true);
  assert.equal(m.structures.filter((s) => s.kind === 'gunTurret').length, 0, 'nothing on the wreck');
  assert.equal(m.money[0], 1e6);
  assert.deepEqual(ev.filter((e) => e.type === 'jobEnded').map((e) => [e.reason, e.why, e.refund]), [['blocked', 'blocked', 150000]]); // the same reason as for a wreck it knew (jobs.test.js)
});

test('orderPlace on an unseen wreck (the Mule is there before the side has seen it): refused, the wreck is seen, nothing is built', () => {
  const m = based(), [x, z] = near(50, 20), w = wreckAt(900, x, z + 1);
  m.wrecks.push(w);
  const r = orderPlace(m, 0, 'gunTurret', x, z, 0, { cost: 1, buildTime: 1 });
  assert.deepEqual(r, { ok: false, reason: 'unit' });
  assert.equal(w.seen[0], true);
  assert.equal(w.seen[1], false);
  assert.equal(m.structures.some((k) => k.kind === 'gunTurret'), false);
  assert.equal(canPlace(m, 0, 'gunTurret', x, z).ok, false, 'known now');
});

test('the wreck is gone before the five seconds are up: the building starts, and never on a wreck', () => {
  const m = based(), t = mule(m), [x, z] = near(50, 20), w = wreckAt(900, x, z);
  m.wrecks.push(w);
  orderBuild(m, 0, null, 'gunTurret', x, z);
  until(m, () => t.jobs[0]?.wait === 'blocked');
  m.wrecks.length = 0; // towed away
  until(m, () => m.structures.some((s) => s.kind === 'gunTurret'));
  assert.ok(!m.wrecks.length);
});

test('with the unseen wreck only in the gap round the building, the job ends the same (no endless wait)', () => {
  const m = based(), t = mule(m), [x, z] = near(50, 20);
  m.wrecks.push(wreckAt(900, x + 5.5, z));
  orderBuild(m, 0, null, 'gunTurret', x, z);
  until(m, () => !t.jobs.length || m.structures.some((s) => s.kind === 'gunTurret'));
  const built = m.structures.find((s) => s.kind === 'gunTurret');
  if (built) assert.ok(m.wrecks.every((w) => Math.hypot(w.x - built.x, w.z - built.z) > 1));
  else assert.equal(m.money[0], 1e6);
});

test('an own wreck the enemy shoves out of its side\'s sight is unknown to it: canPlace does not refuse over its new spot', () => {
  const m = based(), [x, z] = near(50, 20), w = wreckAt(900, x - 80, z, [true, false], 0);
  m.wrecks.push(w);
  assert.equal(wreckKnown(w, 0), true);
  w.x = x; w.z = z; // shoved onto the place, where no unit of side 0 sees (the Mule is at its HQ)
  m.tanks = m.tanks.filter((k) => k.side !== 0);
  m.structures = m.structures.filter((k) => k.side !== 0);
  moveSeen(m, w);
  assert.equal(w.seen[0], false);
  assert.equal(canPlace(m, 0, 'gunTurret', x, z).reason === 'unit', false);
});

test('a towed wreck the enemy once saw is dropped where the enemy does not see: it is not seen by it, the dropper\'s side sees it', () => {
  const m = based(), [x, z] = near(50, 20), tank = mule(m), w = wreckAt(900, x, z, [true, true]);
  tank.tow = w; tank.x = x; tank.z = z;
  dropTow(m, tank);
  const dropped = m.wrecks.find((k) => k.id === 900);
  assert.deepEqual(dropped.seen, [true, false]);
  assert.equal(canPlace(m, 1, 'gunTurret', dropped.x, dropped.z).reason === 'unit', false);
});

// Issue #286: automatic salvage and the computer look only at the wrecks the side knows.
test('an automatic Mule does not set off for a wreck its side has not seen, and does for one it has', () => {
  const m = based(), t = mule(m), [x, z] = near(80, 0);
  m.wrecks.push(wreckAt(900, x, z, [false, false], 1));
  assert.deepEqual(orderAuto(m, 0, [t.id], true), { ok: true, ids: [t.id] });
  for (let i = 0; i < 30 / SIM_DT; i++) { stepMatch(m); drainEvents(m); if (m.wrecks[0].seen[0]) break; assert.equal(t.fetch, null, 'not set off'); }
  const w = wreckAt(901, x, z + 20, [true, false], 1);
  m.wrecks.length = 0; m.wrecks.push(w);
  t.autoAt = 0;
  until(m, () => t.fetch === 901, 30);
});

test('the computer thinks the same with and without a wreck its side has not seen', () => {
  const run = (extra) => {
    const m = based(), bot = createBot(0, { seed: 1 }), out = [], [x, z] = near(80, 0);
    m.combat = true;
    if (extra) m.wrecks.push(wreckAt(900, x, z, [false, false], 1));
    for (let i = 0; i < 600; i++) { out.push(JSON.stringify(bot.think(m))); m.time += 0.5; }
    return out;
  };
  assert.deepEqual(run(true), run(false));
});

test('an automatic Mule on its way drops a wreck that is no longer known to its side', () => {
  const m = based(), t = mule(m), [x, z] = near(120, 0);
  const w = wreckAt(901, x, z, [true, false], 1);
  m.wrecks.push(w);
  orderAuto(m, 0, [t.id], true);
  until(m, () => t.fetch === 901, 30);
  w.seen = [false, false]; // shoved out of sight
  until(m, () => t.fetch === null, 10);
});
