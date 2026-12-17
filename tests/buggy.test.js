// The recon buggy "Hare" (story 04): fast, crosses inland water (RULES.buggy.waterFactor) and the router knows it.
import './helpers/old_opening.js';
import { giveWorkshop } from './helpers/workshop.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fixtureLevel } from '../tools/level_fixture.js';
import { buildNavGrid, cellIndex, cellSpeed, STANDING_WATER_SPEED } from '../src/world/navgrid.js';
import { createTank, createTrackLog, planRoute, routeProfile, stepDrive } from '../src/sim/drive.js';
import { findNavPath, segmentTime } from '../src/sim/navpath.js';
import { RULES } from '../src/sim/rules.js';
import { stepMatch, orderBuy } from '../src/sim/match.js';
import { parseClientMessage } from '../src/net/protocol.js';
import { createBot } from '../src/sim/bot.js';
import { hqMatch, hqOf } from './helpers/hq.js';

// a strip of water 20 m wide and 90 m long: a light tank is quicker round its end, the buggy across
const Z = 141, POND = { x: 240, half: 10, len: 45 };

// A pond (ground just below 0 m: standing water) in open grass with room to drive round it.
function world() {
  const level = fixtureLevel({
    shape: (x, z, h) => (Math.abs(x - POND.x) < POND.half && Math.abs(z - Z) < POND.len ? Math.min(h, -0.05) : h), // a low below 0 m: standing water on grass (dry ground speed 7 m/s)
  });
  const s = level.shore; // the fixture's shore map is a stand-in: mark the island as land, so the pond is inland water
  for (let j = 0; j < s.nz; j++) for (let i = 0; i < s.nx; i++) {
    const x = i * s.cell, z = j * s.cell;
    if (x >= 44 && x <= 436 && z >= 44 && z <= 236) s.data[j * s.nx + i] = Math.max(s.data[j * s.nx + i], 129);
  }
  return { level, nav: buildNavGrid(level) };
}

test('the buggy drives in standing water at min(dry, cap x waterFactor) x speedFactor; the others keep the cap', () => {
  const { nav } = world();
  const o = cellIndex(nav, POND.x, Z);
  assert.ok(nav.dry[o] > 0, 'the pond has water cells');
  assert.ok(nav.speed[o] <= STANDING_WATER_SPEED && nav.speed[o] > 1.5);
  assert.equal(cellSpeed(nav, o, 1), nav.speed[o], 'a kind with factor 1 gets the cap');
  assert.equal(cellSpeed(nav, o, RULES.buggy.waterFactor), Math.min(nav.dry[o], nav.speed[o] * RULES.buggy.waterFactor));
  for (const kind of ['light', 'heavy', 'salvage']) assert.equal(RULES[kind].waterFactor, 1);
  const slowestIn = (kind) => {
    const tank = createTank({ id: 1, side: 0, kind, x: 200, z: Z, heading: 0 });
    tank.path = [{ x: 280, z: Z }]; tank.dest = { x: 280, z: Z };
    const tracks = createTrackLog();
    let slowest = Infinity;
    for (let i = 0; i < 30 * 100 && tank.path; i++) {
      stepDrive(nav, tank, RULES[kind].speedFactor, [], tracks);
      if (Math.abs(tank.x - POND.x) < 9) slowest = Math.min(slowest, tank.speed); // braked down to the water's speed by then
    }
    return slowest;
  };
  const slowest = slowestIn('buggy');
  // a light tank is unchanged: the water's cap times its speed factor
  assert.ok(slowestIn('light') <= nav.speed[o] * RULES.light.speedFactor + 1e-6, 'the light tank keeps the old cap');
  // the strip's edge cells are shallower, so the buggy may be a little slower than at the centre
  const want = cellSpeed(nav, o, RULES.buggy.waterFactor) * RULES.buggy.speedFactor;
  assert.ok(slowest > 0.8 * want && slowest < 1.05 * want, `${slowest.toFixed(2)} m/s in the pond, want about ${want.toFixed(2)}`);
  assert.ok(slowest > 2 * RULES.light.speedFactor * STANDING_WATER_SPEED, 'quicker than a light tank in water');
});

test('the router sends the buggy through the pond and the light tank round it', () => {
  const { nav } = world();
  const a = { x: 180, z: Z }, b = { x: 300, z: Z };
  const wet = (route) => route.points.some((p, i) => {
    if (!i) return false;
    const q = route.points[i - 1], n = Math.ceil(Math.hypot(p.x - q.x, p.z - q.z));
    for (let k = 0; k <= n; k++) if (nav.dry[cellIndex(nav, q.x + (p.x - q.x) * k / n, q.z + (p.z - q.z) * k / n)] > 0) return true;
    return false;
  });
  const buggy = findNavPath(nav, a, b, routeProfile('buggy')), light = findNavPath(nav, a, b, routeProfile('light'));
  assert.ok(wet(buggy), 'the buggy crosses the pond');
  assert.ok(!wet(light), 'the light tank goes round');
  const around = light.points.slice(1).reduce((t, p, i) => t + segmentTime(nav, light.points[i], p, routeProfile('buggy')), 0);
  assert.ok(buggy.cost < around, 'and that is quicker for it than the way round');
  const same = findNavPath(nav, a, b); // the default profile is the light tank's
  assert.deepEqual(same.points, light.points);
});

test('buy buggy is accepted, costs 60, builds in 5 s; the Hare dies from one Bison hit', () => {
  assert.deepEqual(parseClientMessage(JSON.stringify({ type: 'buy', kind: 'buggy' })), { type: 'buy', kind: 'buggy' });
  const level = fixtureLevel();
  const m = hqMatch(level, buildNavGrid(level), { mode: 'duel', seed: 1 });
  giveWorkshop(m, 0);
  m.money[0] = 100000;
  assert.equal(orderBuy(m, 0, 'buggy').ok, true);
  assert.equal(m.money[0], 100000 - RULES.cost.buggy);
  for (let i = 0; i < 30 * (RULES.buildTime.buggy + 1); i++) stepMatch(m);
  assert.ok(m.tanks.some((t) => t.side === 0 && t.kind === 'buggy'), 'the Hare is built');
  assert.ok(RULES.buggy.hp <= RULES.heavy.damage, 'one Bison hit kills it');
});

test('the bot buys a buggy after its salvage tank, and no scout is ever ordered to attack', () => {
  const level = fixtureLevel();
  const m = hqMatch(level, buildNavGrid(level), { mode: 'duel', seed: 4 });
  const bot = createBot(0, { seed: 5 });
  m.tanks = m.tanks.filter((t) => t.side === 1);
  const add = (kind, x, z) => m.tanks.push(createTank({ id: m.nextId++, side: 0, kind, x, z }));
  add('light', 120, 150); add('salvage', 120, 160);
  giveWorkshop(m, 0); // story 06: the scout comes after the Workshop
  m.money[0] = 1000000; m.time = 250; // after the opening of #237, in which the Jackals come first
  let bought = null;
  for (let i = 0; i < 400 && !bought; i++) { bought = bot.think(m).find((o) => o.type === 'buy'); m.time += 1 / 30; }
  assert.equal(bought?.kind, 'buggy');
  add('buggy', 125, 150); const scout = m.tanks.at(-1);
  const seen = [];
  m.money[0] = 0;
  for (let i = 0; i < 30 * 120; i++) { seen.push(...bot.think(m)); m.time += 1 / 30; }
  assert.ok(seen.some((o) => o.type === 'move' && o.ids.includes(scout.id)), 'the scout is sent to watch points');
  assert.ok(!seen.some((o) => o.type === 'attack' && o.ids.includes(scout.id)), 'never an attack order');
  assert.ok(!seen.some((o) => o.target === hqOf(m, 1).id && o.ids?.includes(scout.id)));
});
