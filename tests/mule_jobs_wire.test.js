// Issue #236: a Mule's jobs go to its own player (in `routes`, protocol 14), so the Mule button, the "paused" mark and the hints work online and
// after a reconnect. The enemy and a spectator are told nothing of them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNavGrid } from '../src/world/navgrid.js';
import { fixtureLevel } from '../tools/level_fixture.js';
import { baseOf } from '../src/sim/match.js';
import { orderBuild } from '../src/sim/jobs.js';
import { createKnown, encodeFull, encodeSnap } from '../src/net/protocol.js';
import { createOnlineView } from '../src/net/online_view.js';
import { giveMule, hqMatch } from './helpers/hq.js';

const level = fixtureLevel();
function setup() {
  const m = hqMatch(level, buildNavGrid(level), { mode: 'duel', seed: 1 });
  const a = giveMule(m, 0), b = giveMule(m, 1);
  m.money = [1e6, 1e6];
  m.time = 5;
  const p = baseOf(level, 0);
  return { m, a, b, at: [p.x + 30, p.z] };
}
const wire = (x) => JSON.parse(JSON.stringify(x));

test('a Mule\'s jobs are in its owner\'s routes: type, state, wait, structure and kind; nothing for a Mule without a job', () => {
  const { m, a, at } = setup();
  const idle = giveMule(m, 0);
  assert.equal(orderBuild(m, 0, [a.id], 'workshop', ...at, 0).ok, true);
  const full = wire(encodeFull(m, 0));
  assert.deepEqual(full.routes[a.id].jobs, [{ type: 'build', state: 'wait', wait: null, structure: null, kind: 'workshop' }]);
  assert.equal('jobs' in full.routes[idle.id], false, 'no job: no field');
});

test('the enemy and a spectator are told no job, and no job event of the other side', () => {
  const { m, a, b, at } = setup();
  orderBuild(m, 0, [a.id], 'workshop', ...at, 0);
  const foe = wire(encodeFull(m, 1)), spectator = wire(encodeFull(m, null));
  assert.equal(JSON.stringify(foe.routes).includes('"workshop"'), false, 'the enemy\'s routes hold no job of side 0');
  assert.equal(foe.routes[a.id], undefined);
  assert.deepEqual(spectator.routes, {});
  assert.equal(JSON.stringify(foe.planned).includes('workshop'), false);
  m.events.push({ type: 'jobWaits', id: a.id, side: 0, kind: 'workshop', reason: 'money' });
  assert.equal(encodeSnap(m, m.events, 0, 1).events.some((e) => e.type === 'jobWaits'), false, 'jobWaits is the owner\'s only');
  assert.equal(encodeSnap(m, m.events, 0, 0).events.some((e) => e.type === 'jobWaits'), true);
  assert.equal(b.jobs.length, 0);
});

test('a snap carries a Mule\'s job when it changes, and the page puts it on the unit', () => {
  const { m, a, at } = setup();
  const known = createKnown();
  encodeFull(m, 0, null, null, null, { known });
  orderBuild(m, 0, [a.id], 'workshop', ...at, 0);
  const snap = wire(encodeSnap(m, [], 0, 0, null, known));
  assert.deepEqual(snap.routesChanged[a.id].jobs.map((j) => j.type), ['build']);
  assert.equal('routesChanged' in wire(encodeSnap(m, [], 0, 0, null, known)), false, 'unchanged: not again');
  a.jobs[0].state = 'go';
  assert.equal(wire(encodeSnap(m, [], 0, 0, null, known)).routesChanged[a.id].jobs[0].state, 'go', 'a new state is told');
  a.jobs.length = 0;
  assert.equal('jobs' in wire(encodeSnap(m, [], 0, 0, null, known)).routesChanged[a.id], false, 'the job is over: the field goes');
  // the page: a full state with the job puts it on the unit; one without takes it off again
  const view = createOnlineView();
  orderBuild(m, 0, [a.id], 'workshop', ...at, 0);
  view.applyFull(wire(encodeFull(m, 0)), 100);
  const u = view.frame(100.2).units.find((x) => x.id === a.id);
  assert.deepEqual(u.jobs.map((j) => [j.type, j.state, j.kind]), [['build', 'wait', 'workshop']]);
  a.jobs.length = 0;
  view.applyFull(wire(encodeFull(m, 0)), 101);
  assert.equal(view.frame(101.2).units.find((x) => x.id === a.id).jobs ?? null, null);
});

test('a full state taken again (a reconnect) tells the same jobs as the snaps before it', () => {
  const { m, a, at } = setup();
  orderBuild(m, 0, [a.id], 'workshop', ...at, 0);
  a.jobs[0].state = 'work'; a.jobs[0].structure = 200123;
  const first = wire(encodeFull(m, 0)).routes[a.id].jobs, again = wire(encodeFull(m, 0, null, null, null, { known: createKnown() })).routes[a.id].jobs;
  assert.deepEqual(first, again);
  assert.deepEqual(first[0], { type: 'build', state: 'work', wait: null, structure: 200123, kind: 'workshop' });
});
