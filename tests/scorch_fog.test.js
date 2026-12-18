// Scorch marks in the fog (issue #296): a side is sent the marks of the deaths it saw and of spots it has seen since, not the marks of kills hidden
// in the fog; a reconnecting phone gets the same set (fog_memory.js scorch, protocol.js, vision.js unitDeathSeen).
import './helpers/old_opening.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNavGrid } from '../src/world/navgrid.js';
import { RULES } from '../src/sim/rules.js';
import { explode } from '../src/sim/combat.js';
import { eventVisibleTo } from '../src/sim/vision.js';
import { createFogMemory, RECHECK_S } from '../src/sim/fog_memory.js';
import { createKnown, encodeFull, encodeSnap, decodeFull, decodeSnap } from '../src/net/protocol.js';
import { fixtureLevel } from '../tools/level_fixture.js';
import { hqMatch, hqOf } from './helpers/hq.js';

const level = fixtureLevel({ shape: (x, z, h) => Math.max(h, 1.5) }); // flat: only distance hides
const R = RULES.vision.light;
const wire = (m) => JSON.parse(JSON.stringify(m));

function setup(a, b) {
  const m = hqMatch(level, buildNavGrid(level), { mode: 'duel', seed: 3 });
  m.tanks = [m.tanks.find((t) => t.side === 0), m.tanks.find((t) => t.side === 1)];
  Object.assign(m.tanks[0], { kind: 'light', ...a });
  Object.assign(m.tanks[1], { kind: 'light', ...b });
  hqOf(m, 0).x = hqOf(m, 0).z = -1000; hqOf(m, 1).x = hqOf(m, 1).z = -2000;
  const mem = createFogMemory(0);
  mem.update(m);
  return { m, mem, own: m.tanks[0], foe: m.tanks[1] };
}
/** Unit `t` dies as combat.js does it: out of match.tanks, its mark and its event. */
function kill(m, t) {
  m.tanks = m.tanks.filter((k) => k !== t);
  explode(m, t);
}
const marks = (list) => list.map((c) => [c.x, c.z]);

test('an own unit killed out of sight of everything is in its side\'s set', () => {
  const { m, mem, own } = setup({ x: 100, z: 100 }, { x: 900, z: 100 });
  kill(m, own);
  mem.update(m);
  assert.deepEqual(marks(mem.scorch), [[100, 100]], 'its own loss, though nothing sees the spot any more');
  assert.equal(decodeFull(wire(encodeFull(m, 0, null, null, mem))).scorch.length, 1);
});

test('an enemy killed in the fog is not sent, and is once its spot is seen', () => {
  const { m, mem, own, foe } = setup({ x: 100, z: 100 }, { x: 100 + R + 200, z: 100 });
  kill(m, foe);
  mem.update(m);
  const exploded = m.events.find((e) => e.type === 'exploded');
  assert.equal(eventVisibleTo(m, 0, exploded), false, 'the explosion is not told');
  assert.equal(mem.scorch.length, 0);
  assert.equal(encodeFull(m, 0, null, null, mem).scorch.length, 0, 'not in the full state');
  const theirs = createFogMemory(1); theirs.update(m);
  assert.equal(encodeFull(m, 1, null, null, theirs).scorch.length, 1, 'its own side knows');
  assert.equal(encodeFull(m, null).scorch.length, 1, 'an onlooker knows all');
  own.x = foe.x - R / 2; m.time += RECHECK_S + 0.1; mem.update(m);
  assert.deepEqual(marks(mem.scorch), [[foe.x, foe.z]], 'seen since: known');
  assert.equal(encodeFull(m, 0, null, null, mem).scorch.length, 1);
});

test('a death seen comes with its mark in the same snap as its event', () => {
  const { m, mem, foe } = setup({ x: 100, z: 100 }, { x: 100 + R / 2, z: 100 });
  const known = createKnown();
  encodeFull(m, 0, null, null, mem, { known });
  kill(m, foe);
  mem.update(m);
  const events = m.events.splice(0);
  const snap = decodeSnap(wire(encodeSnap(m, events, 0, 0, mem, known)));
  assert.equal(snap.events.filter((e) => e.type === 'exploded').length, 1);
  assert.equal(snap.scorch.length, 1);
  assert.equal(encodeSnap(m, [], 0, 0, mem, known).scorch, undefined, 'and not again');
});

test('a reconnecting phone gets the set the snaps built up, also for marks revealed while it was away', () => {
  const { m, mem, own, foe } = setup({ x: 100, z: 100 }, { x: 100 + R + 200, z: 100 });
  const known = createKnown();
  encodeFull(m, 0, null, null, mem, { known });
  let held = [];
  const take = (s) => { if (s.scorch) held = s.scorch; };
  const spare = { ...foe, id: foe.id + 100, x: 100 + R / 2 };
  m.tanks.push(spare);
  kill(m, foe); // in the fog
  mem.update(m);
  take(decodeSnap(wire(encodeSnap(m, m.events.splice(0), 0, 0, mem, known))));
  assert.deepEqual(held, [], 'the fog kill is not sent');
  kill(m, spare); // in view
  mem.update(m);
  take(decodeSnap(wire(encodeSnap(m, m.events.splice(0), 0, 0, mem, known))));
  assert.equal(held.length, 1);
  own.x = foe.x - R / 2; m.time += RECHECK_S + 0.1; mem.update(m); // the fog kill's spot comes into view
  take(decodeSnap(wire(encodeSnap(m, [], 0, 0, mem, known))));
  assert.equal(held.length, 2);
  const again = decodeFull(wire(encodeFull(m, 0, null, null, mem, { known: createKnown() })));
  assert.deepEqual(wire(again.scorch).sort((a, b) => a.x - b.x), wire(held).sort((a, b) => a.x - b.x), 'scorch in snapshot after reconnect: the same set');
});

test('after the result every mark is sent', () => {
  const { m, mem, foe } = setup({ x: 100, z: 100 }, { x: 100 + R + 200, z: 100 });
  kill(m, foe); mem.update(m);
  m.result = { winner: 0, reason: 'hq' };
  assert.equal(encodeFull(m, 0, null, null, mem).scorch.length, 1);
});
