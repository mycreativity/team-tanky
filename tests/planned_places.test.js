// Issue #235: the places a player has ordered and no Mule has begun are told to that player only (protocol 13), and the selected
// Mules' ids on a 'place' order reach orderBuild, which ignores ids that are not the player's own Mules.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNavGrid } from '../src/world/navgrid.js';
import { fixtureLevel } from '../tools/level_fixture.js';
import { baseOf } from '../src/sim/match.js';
import { orderBuild, plannedOf } from '../src/sim/jobs.js';
import { PROTOCOL_VERSION, createKnown, decodeFull, decodeSnap, encodeFull, encodeSnap, parseClientMessage } from '../src/net/protocol.js';
import { createOnlineView } from '../src/net/online_view.js';
import { giveMule, hqMatch } from './helpers/hq.js';

const level = fixtureLevel();
function setup() {
  const m = hqMatch(level, buildNavGrid(level), { mode: 'duel', seed: 1 });
  const a = giveMule(m, 0), b = giveMule(m, 1);
  m.money = [1e6, 1e6];
  const at = (side, d) => { const p = baseOf(level, side); return [p.x + (side ? -d : d), p.z]; };
  return { m, a, b, at };
}

test('protocol 13: a seated player is told its own ordered places, never the other side\'s, and a spectator none', () => {
  assert.ok(PROTOCOL_VERSION >= 13);
  const { m, at } = setup();
  assert.equal(orderBuild(m, 0, null, 'workshop', ...at(0, 30), 0).ok, true);
  assert.equal(orderBuild(m, 1, null, 'workshop', ...at(1, 30), 0).ok, true);
  const mine = plannedOf(m, 0)[0], theirs = plannedOf(m, 1)[0];
  const f0 = encodeFull(m, 0), f1 = encodeFull(m, 1), fn = encodeFull(m, null);
  assert.deepEqual(f0.planned, [['workshop', mine.x, mine.z, mine.dir]]);
  assert.deepEqual(f1.planned, [['workshop', theirs.x, theirs.z, theirs.dir]]);
  assert.notDeepEqual(f0.planned, f1.planned);
  assert.deepEqual(fn.planned, [], 'a spectator is told none');
  assert.equal(JSON.stringify(f0).includes(String(theirs.x.toFixed(1))) && f0.planned[0][1] !== theirs.x, false, 'the other side\'s x is not in the message as a planned place');
  const s0 = encodeSnap(m, [], 0, 0), s1 = encodeSnap(m, [], 0, 1);
  assert.deepEqual(s0.planned, f0.planned);
  assert.deepEqual(s1.planned, f1.planned);
  assert.deepEqual(decodeFull(JSON.parse(JSON.stringify(f0))).planned, f0.planned);
  assert.deepEqual(decodeSnap(JSON.parse(JSON.stringify(s0))).planned, s0.planned);
});

test('protocol 13: a snap carries `planned` only when it changed, and an empty list when the job begins', () => {
  const { m, a, at } = setup();
  const known = createKnown();
  encodeFull(m, 0, null, null, null, { known });
  assert.equal('planned' in encodeSnap(m, [], 0, 0, null, known), false, 'nothing ordered: nothing sent');
  assert.equal(orderBuild(m, 0, null, 'workshop', ...at(0, 30), 0).ok, true);
  assert.equal(encodeSnap(m, [], 0, 0, null, known).planned.length, 1);
  assert.equal('planned' in encodeSnap(m, [], 0, 0, null, known), false, 'unchanged: not again');
  a.jobs[0].structure = 777; // begun
  assert.deepEqual(encodeSnap(m, [], 0, 0, null, known).planned, [], 'it goes when the job starts');
});

test('the page keeps the places of the last message and a snap without `planned` leaves them', () => {
  const { m, at } = setup();
  orderBuild(m, 0, null, 'workshop', ...at(0, 30), 0);
  const v = createOnlineView();
  v.applyFull(decodeFull(JSON.parse(JSON.stringify(encodeFull(m, 0)))), 0);
  assert.equal(v.frame(1).planned.length, 1);
  const known = createKnown(); encodeFull(m, 0, null, null, null, { known });
  v.applySnap(decodeSnap(JSON.parse(JSON.stringify(encodeSnap(m, [], 0, 0, null, known)))), 1000);
  assert.equal(v.frame(2).planned.length, 1, 'absent: unchanged');
});

test('a place order may carry ids; the server\'s orderBuild ignores ids that are not the player\'s own Mules', () => {
  const ok = parseClientMessage(JSON.stringify({ type: 'place', kind: 'workshop', x: 1, z: 2, dir: 0, ids: [4, 5] }));
  assert.deepEqual(ok.ids, [4, 5]);
  assert.equal('ids' in parseClientMessage(JSON.stringify({ type: 'place', kind: 'workshop', x: 1, z: 2, dir: 0 })), false);
  assert.equal(parseClientMessage(JSON.stringify({ type: 'place', kind: 'workshop', x: 1, z: 2, dir: 0, ids: [] })), null);
  const { m, a, b, at } = setup();
  const a2 = giveMule(m, 0);
  // only the enemy's Mule named: no Mule of the player's
  assert.deepEqual(orderBuild(m, 0, [b.id], 'workshop', ...at(0, 30), 0), { ok: false, reason: 'mule' });
  assert.equal(b.jobs.length, 0, 'the enemy\'s Mule has no job');
  // the enemy's and the second own Mule named: the own one takes it
  const r = orderBuild(m, 0, [b.id, a2.id], 'workshop', ...at(0, 30), 0);
  assert.equal(r.ok, true);
  assert.equal(r.id, a2.id, 'the named own Mule, not the first');
  assert.equal(a.jobs.length, 0);
  assert.equal(b.jobs.length, 0);
  // a unit that is no Mule
  assert.equal(orderBuild(m, 0, [999999], 'turret', ...at(0, 40), 0).ok, false);
});
