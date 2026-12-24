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
import { checkLaunch, orderLaunch, routeLength } from '../src/sim/bomber.js';
import { LINE, STILL, backOf, bomberBuy, bomberDodge, bomberSaw, bomberStep, createBomberBrain, routeFor } from '../src/sim/bot_bomber.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let level;
before(async () => { level = await loadLevelFromDisk(ROOT, 'valley_01'); });
const X = 270, Z = 176, NEAR = RULES.bomber.reachMin, FAR = RULES.bomber.reachMax;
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
  const D = NEAR + 10;
  add(1, 'light', X + D - 3, Z); add(1, 'light', X + D + 3, Z);
  add(0, 'airdefence', X + D, Z + 26); // sees them
  bomberSaw(s, seen(m), 0);
  assert.equal(ask(s, m, geo).some((o) => o.type === 'launch'), false, 'not 3 s yet');
  m.time = STILL + 0.1; bomberSaw(s, seen(m), m.time);
  const [o] = ask(s, m, geo).filter((k) => k.type === 'launch');
  assert.deepEqual([o.x, o.z, o.ids], [X + D, Z, [c.id]]);
  assert.equal(orderLaunch(m, 0, o).ok, true);
  c.launch = null;
  add(0, 'light', X + D, Z + 17);
  assert.equal(ask(createWith(s), m, geo).some((k) => k.type === 'launch'), false, 'an own unit within 18 m');
  const hq = m.structures.find((b) => b.kind === 'hq' && b.side === 1);
  hq.seen = [true, true];
  Object.assign(c, { x: hq.x - NEAR - 5, z: hq.z });
  assert.equal(checkLaunch([c], 0, hq).ok, true, 'in reach of it');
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
    assert.ok(o && along(o) <= Math.max(16, 110 - backOf()) + 0.1, JSON.stringify(o && along(o)));
  }
});

test('a loaded truck stands where it reaches the turret it knows: at least the nearest reach away, at most the furthest, behind the line; the same for both sides', () => {
  for (const side of [0, 1]) for (const [line, foe] of [[110, 180], [110, 150], [110, 130], [60, 175], [130, 200], [90, 105]]) {
    const { m, geo: g0, add } = field(), s = createBomberBrain(), own = baseOf(level, side), foeB = baseOf(level, 1 - side), l = Math.hypot(foeB.x - own.x, foeB.z - own.z), ux = (foeB.x - own.x) / l, uz = (foeB.z - own.z) / l;
    const geo = { ...g0, own, enemy: foeB, ux, uz, nx: -uz, nz: ux, site: { x: own.x + ux * 40, z: own.z + uz * 40, r: 12 } };
    const at = (k) => ({ x: own.x + ux * k, z: own.z + uz * k }), along = (p) => (p.x - own.x) * ux + (p.z - own.z) * uz;
    const front = add(side, 'light', at(line).x, at(line).z), c = add(side, 'bomber', at(line - 5).x, at(line - 5).z), t = at(foe);
    m.structures.push({ id: 200901, side: 1 - side, kind: 'gunTurret', x: t.x, z: t.z, hp: 350, built: 1, ruin: false, seen: [true, true] });
    const orders = [];
    bomberStep(s, m, { side, geo, mine: m.tanks.filter((k) => k.side === side), fighting: [front], known: [], used: new Set(), usable, orders, max: 9, spare: 0, difficulty: 'normal' });
    if (orders[0]?.type === 'launch') { assert.ok(Math.hypot(t.x - c.x, t.z - c.z) >= NEAR); continue; }
    const o = orders.find((k) => k.type === 'move'), d = Math.hypot(o.x - t.x, o.z - t.z), what = `side ${side}, line ${line}, turret ${foe}: ${d.toFixed(0)} m from it, ${along(o).toFixed(0)} m out`;
    assert.ok(along(o) <= Math.max(16, line - LINE) + 0.1, what);
    if (foe - 16 >= NEAR + 6) assert.ok(d >= NEAR && d <= FAR, what); // else its own base is too near to it, and it stays there
    Object.assign(c, { x: o.x, z: o.z });
    if (foe - 16 >= NEAR + 6) assert.equal(checkLaunch([c], side, t).ok, true, what);
  }
});

test('an enemy beside its line, nearer than its usual place allows: it goes back until that one is past the nearest reach, both sides', () => {
  for (const side of [0, 1]) for (const aside of [-40, 40]) {
    const { m, geo: g0, add } = field(), s = createBomberBrain(), own = baseOf(level, side), foeB = baseOf(level, 1 - side), l = Math.hypot(foeB.x - own.x, foeB.z - own.z), ux = (foeB.x - own.x) / l, uz = (foeB.z - own.z) / l;
    const geo = { ...g0, own, enemy: foeB, ux, uz, nx: -uz, nz: ux, site: { x: own.x + ux * 40, z: own.z + uz * 40, r: 12 } }, at = (k, v = 0) => ({ x: own.x + ux * k - uz * v, z: own.z + uz * k + ux * v });
    const front = add(side, 'light', at(110).x, at(110).z), usual = at(110 - backOf()), t = at(97, aside), c = add(side, 'bomber', usual.x, usual.z);
    assert.ok(Math.hypot(usual.x - t.x, usual.z - t.z) < NEAR, 'from its usual place it is too near');
    m.structures.push({ id: 200901, side: 1 - side, kind: 'gunTurret', x: t.x, z: t.z, hp: 350, built: 1, ruin: false, seen: [true, true] });
    const step = () => { const orders = []; bomberStep(s, m, { side, geo, mine: m.tanks.filter((k) => k.side === side), fighting: [front], known: [], used: new Set(), usable, orders, max: 9, spare: 0, difficulty: 'normal' }); return orders; };
    const [o] = step(), what = `side ${side}, ${aside} m aside: ${JSON.stringify(o)}`;
    assert.equal(o?.type, 'move', what);
    assert.ok(Math.hypot(o.x - t.x, o.z - t.z) >= NEAR, what);
    Object.assign(c, { x: o.x, z: o.z });
    assert.equal(step()[0]?.type, 'launch', what);
  }
});

test('without a target it stands so far behind its line that an enemy who fights that line is in reach', () => {
  const { m, geo, add } = field(), s = createBomberBrain(), at = (k) => ({ x: geo.own.x + geo.ux * k, z: geo.own.z + geo.uz * k });
  const front = add(0, 'light', at(120).x, at(120).z), c = add(0, 'bomber', at(110).x, at(110).z);
  const [o] = ask(s, m, geo, { fighting: [front] }).filter((k) => k.type === 'move');
  Object.assign(c, { x: o.x, z: o.z });
  for (const ahead of [25, 40, 55]) assert.equal(checkLaunch([c], 0, at(120 + ahead)).ok, true, `${ahead} m past the line`);
});

test('a group that came too near drives it back, no further than its base', () => {
  const { m, geo, add } = field(), s = createBomberBrain(), at = (k) => ({ x: geo.own.x + geo.ux * k, z: geo.own.z + geo.uz * k }), along = (p) => (p.x - geo.own.x) * geo.ux + (p.z - geo.own.z) * geo.uz;
  const front = add(0, 'light', at(110).x, at(110).z), c = add(0, 'bomber', at(60).x, at(60).z), p = at(132);
  add(1, 'light', p.x, p.z - 3); add(1, 'light', p.x, p.z + 3);
  bomberSaw(s, seen(m), 0); m.time = STILL + 0.1; bomberSaw(s, seen(m), m.time);
  const [o] = ask(s, m, geo, { fighting: [front] });
  assert.equal(o.type, 'move');
  assert.ok(along(o) >= 16 - 0.1 && Math.hypot(o.x - p.x, o.z - p.z) >= NEAR, JSON.stringify(o));
  Object.assign(c, { x: o.x, z: o.z });
  assert.equal(ask(createWith(s), m, geo, { fighting: [front] })[0].type, 'launch');
});
