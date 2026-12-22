// Issue #375: the computer and the Condor (src/sim/bot_bomber.js): when it buys, where it launches and what it never does, the bend round what it has seen, the way out.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadLevelFromDisk } from '../server/level_fs.js';
import { buildNavGrid } from '../src/world/navgrid.js';
import { SIM_DT, createTank } from '../src/sim/drive.js';
import { RULES } from '../src/sim/rules.js';
import { baseOf, createMatch, orderMove, placeStartHq, stepMatch } from '../src/sim/match.js';
import { orderLaunch, routeLength } from '../src/sim/bomber.js';
import { BACK, STILL, bomberBuy, bomberDodge, bomberSaw, bomberStep, createBomberBrain, routeFor } from '../src/sim/bot_bomber.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let level;
before(async () => { level = await loadLevelFromDisk(ROOT, 'valley_01'); });
const X = 270, Z = 176;
const usable = (m, t, p) => p;

function field() {
  const m = createMatch(level, buildNavGrid(level), { mode: 'sandbox', seed: 3 });
  placeStartHq(m, 0); placeStartHq(m, 1);
  m.tanks = [];
  const own = baseOf(level, 0), foe = baseOf(level, 1), l = Math.hypot(foe.x - own.x, foe.z - own.z), ux = (foe.x - own.x) / l, uz = (foe.z - own.z) / l;
  const geo = { site: { x: own.x + ux * 40, z: own.z + uz * 40, r: 12 }, own, enemy: foe, ux, uz, nx: -uz, nz: ux };
  const add = (side, kind, x, z) => { const t = createTank({ id: m.nextId++, side, kind, x, z, heading: 0 }); t.reload = 1e9; m.tanks.push(t); return t; };
  return { m, geo, add };
}
const ask = (s, m, geo, more = {}) => {
  const orders = [], mine = m.tanks.filter((t) => t.side === 0);
  bomberStep(s, m, { side: 0, geo, mine, fighting: [], known: [], used: new Set(), usable, orders, max: 9, spare: 1e6, difficulty: 'normal', ...more });
  return orders;
};
const seen = (m) => m.tanks.filter((t) => t.side === 1).map((t) => ({ id: t.id, kind: t.kind, x: t.x, z: t.z }));

test('it buys one with 300K to spare once it has seen three standing together or two turrets; hard two', () => {
  const { m, add } = field(), s = createBomberBrain();
  m.structures.push({ id: 200900, side: 0, kind: 'extWheeled', x: 0, z: 0, hp: 800, built: 1, ruin: false, powered: true, seen: [true, false], build: { queue: [], left: 0, ready: [] } });
  const buy = (spare, d = 'normal') => bomberBuy(s, m, 0, spare, d);
  assert.equal(buy(1e6), null, 'no reason yet');
  for (const i of [0, 1, 2]) add(1, 'light', X + 5 * i, Z);
  bomberSaw(s, seen(m), 0); bomberSaw(s, seen(m), STILL + 0.1);
  assert.equal(buy(299999), null);
  assert.deepEqual(buy(300000), { type: 'buy', kind: 'bomber', why: 'condor' });
  add(0, 'bomber', 200, 150);
  assert.equal(buy(1e6), null, 'one on normal');
  assert.ok(buy(1e6, 'hard'));
  m.loadouts = [['light'], null];
  assert.equal(buy(1e6, 'hard'), null);
});

test('it launches at the largest group that stood still 3 s; never near its own units, never at the HQ', () => {
  const { m, geo, add } = field(), s = createBomberBrain();
  const c = add(0, 'bomber', X, Z);
  c.deploy = 2; c.unfold = 1;
  add(1, 'light', X + 60, Z); add(1, 'light', X + 66, Z);
  add(0, 'airdefence', X + 63, Z + 26); // sees them
  bomberSaw(s, seen(m), 0);
  assert.equal(ask(s, m, geo).some((o) => o.type === 'launch'), false, 'not 3 s yet');
  m.time = STILL + 0.1; bomberSaw(s, seen(m), m.time);
  const [o] = ask(s, m, geo).filter((k) => k.type === 'launch');
  assert.deepEqual([o.x, o.z, o.ids], [X + 63, Z, [c.id]]);
  assert.equal(orderLaunch(m, 0, o).ok, true);
  c.launch = null;
  add(0, 'light', X + 63, Z + 17);
  assert.equal(ask(createWith(s), m, geo).some((k) => k.type === 'launch'), false, 'an own unit within 18 m');
  const hq = m.structures.find((b) => b.kind === 'hq' && b.side === 1);
  hq.seen = [true, true];
  Object.assign(c, { x: hq.x - 60, z: hq.z });
  assert.equal(ask(createBomberBrain(), m, geo).some((k) => k.type === 'launch'), false, 'the HQ is no target');
});
const createWith = (s) => ({ ...createBomberBrain(), still: s.still });

test('the bend: round a seen Hare, within the longest route; straight without one, and on easy', () => {
  const from = { x: 0, z: 0 }, to = { x: 80, z: 0 }, hare = { x: 40, z: 5, r: RULES.buggy.droneReach };
  assert.equal(routeFor(from, to, []), null);
  const p = routeFor(from, to, [hare]);
  assert.ok(p && p.z < 0, 'away from it');
  assert.ok(routeLength(from, to, p) <= RULES.bomber.routeMax);
});

test('units in the way of a drone it is shown drive out of the circle, sooner on hard; before that they do nothing', () => {
  const at = {};
  for (const difficulty of ['easy', 'hard']) {
    const { m, add } = field(), s = createBomberBrain();
    const c = add(0, 'bomber', X, Z);
    c.deploy = 2; c.unfold = 1;
    add(0, 'airdefence', X + 85, Z + 28);
    const foes = [add(1, 'light', X + 85, Z), add(1, 'light', X + 85, Z + 7)];
    assert.equal(orderLaunch(m, 0, { x: X + 85, z: Z + 3 }).ok, true);
    for (let i = 0; i < 12 / SIM_DT && (m.time < 1 || m.drones.length); i++) {
      if (i % 15 === 0) {
        const orders = [];
        bomberDodge(s, m, { side: 1, mine: m.tanks.filter((t) => t.side === 1), usable, orders, max: 9, difficulty });
        for (const o of orders) { at[difficulty] ??= m.drones[0].t0 + m.drones[0].flight - m.time; orderMove(m, 1, o.ids, o.x, o.z); }
      }
      stepMatch(m); m.events.length = 0;
    }
    if (difficulty === 'hard') for (const f of foes) assert.equal(f.hp, RULES.light.hp, 'out in time');
  }
  assert.ok(at.hard > at.easy + 1, JSON.stringify(at));
});

test('an empty truck buys its next drone where it stands, also on its way, while there is a reason and the money for it', () => {
  const { m, geo, add } = field(), s = createBomberBrain(), loads = (more) => ask(s, m, geo, more).filter((o) => o.type === 'load');
  const c = add(0, 'bomber', X, Z);
  c.aboard = 0;
  assert.deepEqual(loads(), []);
  s.group = true;
  assert.deepEqual(loads({ spare: RULES.bomber.droneCost - 1 }), []);
  assert.deepEqual(loads(), [{ type: 'load', id: c.id, why: 'condor-load' }]);
  c.path = [{ x: X + 9, z: Z }];
  assert.equal(loads().length, 1);
  add(0, 'bomber', X, Z + 40).aboard = 0;
  assert.equal(loads({ spare: 1.5 * RULES.bomber.droneCost }).length, 1, 'money for one');
  c.load = 5;
  assert.equal(loads({ spare: 1.5 * RULES.bomber.droneCost })[0].id, c.id + 1, 'not one that loads');
});

test('an empty truck, loading or not, keeps its place behind the line; it does not come up to a turret', () => {
  for (const load of [0, 9]) {
    const { m, geo, add } = field(), s = createBomberBrain(), along = (p) => (p.x - geo.own.x) * geo.ux + (p.z - geo.own.z) * geo.uz;
    const at = (k) => ({ x: geo.own.x + geo.ux * k, z: geo.own.z + geo.uz * k });
    const front = add(0, 'light', at(110).x, at(110).z), c = add(0, 'bomber', at(105).x, at(105).z), t = at(180);
    m.structures.push({ id: 200901, side: 1, kind: 'gunTurret', x: t.x, z: t.z, hp: 700, built: 1, ruin: false, seen: [true, true] });
    c.aboard = 0; c.load = load;
    const [o] = ask(s, m, geo, { fighting: [front], spare: 0 }).filter((k) => k.type === 'move');
    assert.ok(o && along(o) <= 110 - BACK + 0.1, JSON.stringify(o && along(o)));
  }
});
