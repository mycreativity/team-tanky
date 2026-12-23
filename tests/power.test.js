// Issue #234, cables removed in #294: power is a sum per side (src/sim/power.js), and what stops without it.
// A side has what its finished sources make (RULES.power: the HQ, a Plant); each other building uses RULES.power.use. Short of power the
// buildings finished first get it first: the most recently finished stops first, a rebuilt one counts as new (issue #295).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNavGrid } from '../src/world/navgrid.js';
import { RULES } from '../src/sim/rules.js';
import { SIM_DT, createTank } from '../src/sim/drive.js';
import { baseOf, createMatch, drainEvents, orderBuild, orderBuy, stepMatch } from '../src/sim/match.js';
import { STRUCTURES, addStructure, canPlace, damageStructure, footprint, hqOf, ruinStructure, sightBoxes, structureMaxHp } from '../src/sim/structures.js';
import { networkOf, powerOf, powered, sidePower, updatePower } from '../src/sim/power.js';
import { keepStepping, stillAt } from '../src/sim/stepping.js';
import { fixtureLevel } from '../tools/level_fixture.js';
import { REAL_HQ_POWER } from './helpers/hq.js';

RULES.power.hq = REAL_HQ_POWER;
const level = fixtureLevel({ pocket: false });
const b0 = baseOf(level, 0), b1 = baseOf(level, 1);
const at = (dx, dz = 0) => [b0.x + dx, b0.z + dz];
const steps = (m, seconds) => { const ev = []; for (let i = 0; i < Math.round(seconds / SIM_DT); i++) { stepMatch(m); ev.push(...drainEvents(m)); } return ev; };

/** A sandbox match, side 0 with a finished HQ and `money`. */
function based(money = 5e6) {
  const m = createMatch(level, buildNavGrid(level), { mode: 'sandbox', seed: 3 });
  put(m, 'hq', -16, 0);
  m.money = [money, money];
  return m;
}
/** A finished building of `side` `dx`, `dz` metres from side 0's start. */
function put(m, kind, dx, dz, side = 0) {
  const s = addStructure(m, side, kind, footprint(level, kind, ...at(dx, dz), 0), { cost: 0, buildTime: 1 });
  s.built = 1; s.hp = structureMaxHp(s);
  m.events.length = 0;
  return s;
}
function unit(m, kind, x, z, side = 0) { const t = createTank({ id: m.nextId++, side, kind, x, z }); m.tanks.push(t); return t; }

test('a side has what its sources make; each other building uses 1, wherever it stands; the other side is apart', () => {
  const m = based(), hq = hqOf(m, 0), ws = put(m, 'extWheeled', 30, 0), plant = put(m, 'plant', 160, 0), gun = put(m, 'gunTurret', 80, 0);
  const foe = put(m, 'gunTurret', 200, 60, 1);
  assert.deepEqual(networkOf(m, hq), { made: 6, used: 2 });
  assert.deepEqual(networkOf(m, ws), networkOf(m, gun), 'no cables: one sum a side');
  assert.deepEqual(sidePower(m, 0), { made: 6, used: 2 });
  assert.deepEqual(sidePower(m, 1), { made: 0, used: 1 });
  assert.ok([hq, ws, plant, gun].every((s) => powered(m, s)));
  assert.equal(powered(m, foe), false, 'side 1 has no source');
  assert.equal(plant.feeds, 2);
  assert.deepEqual([RULES.power.hq, RULES.power.plant, RULES.power.use], [2, 4, 1]);
});

test('it is worked out again only when a building is placed, finished or lost', () => {
  const m = based(), ws = put(m, 'extWheeled', 30, 0);
  const was = updatePower(m);
  steps(m, 2);
  assert.equal(m.power, was, 'the same result, not a new one');
  damageStructure(m, ws, 1e5, null);
  stepMatch(m);
  assert.notEqual(m.power, was);
  assert.equal(ws.powered, false, 'a ruin has none');
});

test('a Plant lost: the buildings finished last stop first, and come back in the same order; a ruin drops out', () => {
  const m = based(), plant = put(m, 'plant', 0, 40), list = [];
  for (let i = 0; i < 5; i++) list.push(put(m, i % 2 ? 'gunTurret' : 'rocketTurret', 30 + 12 * i, 0));
  const on = () => list.map((s) => +powered(m, s)).join('');
  assert.equal(on(), '11111');
  damageStructure(m, plant, 1e4, null);
  assert.equal(on(), '11000', 'the HQ feeds two');
  assert.equal(plant.feeds, 0);
  const again = put(m, 'plant', 0, -40);
  again.built = 0.5;
  assert.equal(on(), '11000', 'a rising Plant makes nothing yet');
  assert.equal(powerOf(m.structures.filter((s) => s.side === 0), { promised: true }).nets[0].made, 6, 'promised: it counts as soon as it rises');
  again.built = 1;
  assert.equal(on(), '11111');
  damageStructure(m, again, 1e4, null);
  damageStructure(m, list[0], 1e4, null);
  assert.equal(on(), '0110' + '0', 'the ruin uses nothing: the next two get the HQ\'s');
});

test('a turret without power does not fire, and fires again with it', () => {
  const m = based();
  put(m, 'extWheeled', 30, -40); put(m, 'extTracked', 60, -40); // finished first: they take the HQ's 2
  const gun = put(m, 'gunTurret', 60, 0), foe = unit(m, 'heavy', gun.x + 30, gun.z + 4, 1);
  foe.hp = 1e6; foe.reload = 1e6;
  assert.equal(powered(m, gun), false);
  assert.ok(!steps(m, 4).some((e) => e.type === 'shot' && e.id === gun.id));
  put(m, 'plant', 0, 40);
  assert.ok(steps(m, 4).some((e) => e.type === 'shot' && e.id === gun.id));
});

test('an HQ extension without power builds nothing and the sandbox sleeps; a Plant starts it again where it stopped', () => {
  const m = based();
  put(m, 'gunTurret', 30, 40); put(m, 'gunTurret', 45, 40); // finished first: they take the HQ's 2
  const ws = put(m, 'extWheeled', 40, 0);
  assert.equal(powered(m, ws), false);
  assert.ok(orderBuy(m, 0, 'buggy').ok, 'buying goes on: it waits in the queue');
  const left = ws.build.left;
  const still = stillAt(m);
  for (let i = 0; i < 20 / SIM_DT && keepStepping(m, still); i++) stepMatch(m);
  assert.equal(keepStepping(m, still), false);
  assert.equal(ws.build.left, left);
  put(m, 'plant', 0, -40);
  for (let i = 0; i < 60 / SIM_DT && ws.build.queue.length; i++) stepMatch(m);
  assert.equal(ws.build.queue.length, 0, 'the Hare was built');
});

test('a ruin with a model of its own stops the sight at its own height, other ruins at the whole one', () => {
  const m = based(), ws = put(m, 'extWheeled', 40, 0), tw = put(m, 'extTracked', 70, 0), plant = put(m, 'plant', 100, 0);
  const gun = put(m, 'gunTurret', 40, 40), rocket = put(m, 'rocketTurret', 70, 40), up = [STRUCTURES.gunTurret.height, STRUCTURES.rocketTurret.height];
  const tops = () => sightBoxes(m).map((b) => +b.top.toFixed(2)), floor = tops()[0] - 3.6;
  assert.deepEqual(tops().map((y) => +(y - floor).toFixed(1)), [3.6, 5.6, 6, 9.8, ...up]);
  for (const s of [plant, gun, rocket]) damageStructure(m, s, 1e5, null);
  assert.deepEqual(tops().map((y) => +(y - floor).toFixed(1)), [3.6, 5.6, 6, 5.3, 2.1, 2.5]);
  for (const s of [ws, tw]) ruinStructure(m, s, null); // as they go after their HQ (issue #385)
  assert.deepEqual(tops().map((y) => +(y - floor).toFixed(1)), [3.6, 3.1, 3.3, 5.3, 2.1, 2.5]);
  for (const k of ['hq', 'extWheeled', 'extTracked']) assert.ok(RULES.structure[k].ruinHeight <= STRUCTURES[k].height, `the ${k}'s ruin blocks no more than it did`);
  const was = RULES.structure.hq.ruinHeight;
  try {
    RULES.structure.hq.ruinHeight = 1; // as /admin may set it: the HQ's ruin follows its rule
    damageStructure(m, m.structures[0], 1e5, null);
    assert.equal(+(tops()[0] - floor).toFixed(1), 1);
  } finally { RULES.structure.hq.ruinHeight = was; }
});

test('the same orders give the same match, step for step', () => {
  const run = () => {
    const m = based();
    for (const [kind, dx, dz] of [['plant', -36, 22], ['extWheeled', 0, 0], ['gunTurret', -36, -22]]) assert.ok(orderBuild(m, 0, kind, ...at(dx, dz)).ok, kind);
    steps(m, 30);
    return JSON.stringify([m.structures, m.tanks, m.money]);
  };
  assert.equal(run(), run());
});

test('the HQ keeps off the enemy\'s start; a Plant or a turret there is too far from the own HQ (issue #295)', () => {
  const m = based(), away = RULES.build.enemyStart;
  assert.equal(canPlace(m, 0, 'hq', b1.x - away, b1.z).reason, 'start');
  for (const kind of ['plant', 'gunTurret']) assert.equal(canPlace(m, 0, kind, b1.x - away, b1.z).reason, 'far');
  assert.deepEqual(orderBuild(m, 0, 'plant', b1.x - 40, b1.z), { ok: false, reason: 'far' });
});

test('power stop order survives rebuild', () => {
  const m = based(), next = (kind, ...where) => { const s = put(m, kind, ...where); updatePower(m); return s; }; // finished one after the other
  const first = next('rocketTurret', -36, 40), tw = next('extTracked', 0, 0), gun = next('gunTurret', -36, 22);
  assert.deepEqual([first, tw, gun].map((s) => powered(m, s)), [true, true, false], 'the HQ\'s 2: the turret, finished last, stops');
  damageStructure(m, first, 1e5, null);
  updatePower(m);
  assert.equal(powered(m, gun), true, 'the first one fell: the last has power');
  const again = next('rocketTurret', -36, 40);
  assert.ok(again.done > gun.done, 'a rebuilt one counts as new');
  assert.deepEqual([again, tw, gun].map((s) => powered(m, s)), [false, true, true], 'the rebuilt one stops, not the one that had waited');
});
