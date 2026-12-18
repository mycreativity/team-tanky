// The computer and the Bat (issue #264; src/sim/bot_jammer.js, wired into bot.js): it buys one at Workshop level 2 on three seen enemy turrets
// or a seen Mantis and not without; it charges only with 400K of its own units near and aims at the seen turrets' middle; it answers an enemy
// ring with its two nearest units at the ring's shimmer point (not at an unseen Bat's real place); with no Bat and no ring it does nothing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNavGrid } from '../src/world/navgrid.js';
import { RULES } from '../src/sim/rules.js';
import { SIM_DT, createTank } from '../src/sim/drive.js';
import { baseOf, drainEvents, orderBlackout, stepMatch } from '../src/sim/match.js';
import { createBot, createBotDriver } from '../src/sim/bot.js';
import { BATS, PUSH, aimAt, createJammerBrain, jammerBuy, jammerSaw, jammerStep } from '../src/sim/bot_jammer.js';
import { createKestrelBrain, kestrelStep } from '../src/sim/bot_kestrel.js';
import { addStructure, footprint, structureMaxHp } from '../src/sim/structures.js';
import { seesTank } from '../src/sim/vision.js';
import { fixtureLevel } from '../tools/level_fixture.js';
import { giveWorkshop } from './helpers/workshop.js';
import { REAL_HQ_POWER, hqMatch } from './helpers/hq.js';

RULES.power.hq = REAL_HQ_POWER;
const level = fixtureLevel();
const nav = buildNavGrid(level);
const b0 = baseOf(level, 0);
const TURRETS = [['gunTurret', 290, 125], ['gunTurret', 290, 141], ['gunTurret', 290, 157], ['rocketTurret', 305, 133], ['rocketTurret', 305, 149]];

function scene({ seed = 3 } = {}) {
  const m = hqMatch(level, nav, { mode: 'duel', seed });
  m.tanks = [];
  return m;
}
function unit(m, kind, x, z, side = 0) { const t = createTank({ id: m.nextId++, side, kind, x, z }); m.tanks.push(t); return t; }
/** Enemy turrets (side 1), finished; seen by side 0 unless `seen` is false. */
function turrets(m, list = TURRETS, seen = true) {
  return list.map(([kind, x, z]) => {
    const s = addStructure(m, 1, kind, footprint(level, kind, x, z, 0), { cost: 0, buildTime: 1 });
    s.built = 1; s.hp = structureMaxHp(s); s.seen[0] = seen;
    return s;
  });
}
const middle = (list) => ({ x: list.reduce((a, k) => a + k.x, 0) / list.length, z: list.reduce((a, k) => a + k.z, 0) / list.length });
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

/** The orders of the bot's thinks over `s` seconds (the clock moves on; nothing is carried out). */
function thinks(m, bot, s = 6) {
  const out = [];
  for (let i = 0; i < Math.round(s / SIM_DT); i++) {
    const d = bot.decisions, orders = bot.think(m);
    if (bot.decisions !== d) out.push(...orders);
    m.time += SIM_DT;
  }
  return out;
}

test('buy: one Bat at Workshop level 2 once three enemy turrets are seen (or a Mantis); not with two, not unseen, not at level 1, not a second', () => {
  const m = scene(), s = createJammerBrain(), spare = 1e6;
  giveWorkshop(m, 0, { level: 2 });
  turrets(m, TURRETS.slice(0, 2));
  assert.equal(jammerBuy(s, m, 0, spare), null, 'two turrets: no');
  turrets(m, TURRETS.slice(2, 3), false);
  assert.equal(jammerBuy(s, m, 0, spare), null, 'the third unseen: no');
  m.structures.at(-1).seen[0] = true;
  assert.deepEqual(jammerBuy(s, m, 0, spare), { type: 'buy', kind: 'jammer', why: 'bat' }, 'three seen: buy');
  assert.equal(jammerBuy(s, m, 0, RULES.cost.jammer - 1), null, 'not over what it owes');
  m.loadouts = [['light'], null];
  assert.equal(jammerBuy(s, m, 0, spare), null, 'not in the loadout');
  m.loadouts = undefined;
  unit(m, 'jammer', b0.x + 20, b0.z);
  assert.equal(BATS, 1);
  assert.equal(jammerBuy(s, m, 0, spare), null, 'it keeps one');
  m.tanks = [];
  m.structures.find((k) => k.side === 0 && k.kind === 'workshop').level = 1;
  assert.equal(jammerBuy(s, m, 0, spare), null, 'Workshop level 1: no');
  // A seen Mantis is enough by itself (with two turrets).
  const n = scene(), t = createJammerBrain();
  giveWorkshop(n, 0, { level: 2 });
  assert.equal(jammerBuy(t, n, 0, spare), null);
  jammerSaw(t, [{ id: 99, kind: 'light' }]);
  assert.equal(jammerBuy(t, n, 0, spare), null, 'a Jackal is no reason');
  jammerSaw(t, [{ id: 98, kind: 'airdefence' }]);
  assert.ok(jammerBuy(t, n, 0, spare), 'a seen Mantis: buy');
});

test('buy in the bot: a whole think orders the Bat when nothing of its base is due (its base built, two Mules, three Jackals)', () => {
  const m = scene();
  for (const kind of ['workshop', 'tankWorks', 'plant', 'repairBay']) giveWorkshop(m, 0, { kind, level: kind === 'workshop' ? 2 : 1 });
  turrets(m);
  unit(m, 'salvage', b0.x + 10, b0.z); unit(m, 'salvage', b0.x + 10, b0.z + 8);
  for (let i = 0; i < 3; i++) unit(m, 'light', b0.x + 30, b0.z - 10 + i * 10);
  m.money[0] = 400000;
  const bot = createBot(0, { seed: 5 });
  const o = thinks(m, bot, 4).find((k) => k.type === 'buy' && k.kind === 'jammer');
  assert.ok(o, 'a Bat is bought');
  assert.equal(o.why, 'bat');
});

test('use: it charges only with 400K of its own armed units within 60 m, at the middle of the seen turrets; with less it does not', () => {
  for (const jackals of [4, 3]) {
    const m = scene(), ts = turrets(m);
    const mid = middle(ts);
    const bat = unit(m, 'jammer', mid.x - 55, mid.z);
    for (let i = 0; i < jackals; i++) unit(m, 'light', mid.x - 42, mid.z - 15 + i * 10);
    unit(m, 'buggy', mid.x - 45, mid.z + 25); // a Hare: 60K
    const bot = createBot(0, { seed: 5 });
    const orders = thinks(m, bot, 6);
    const charge = orders.find((o) => o.type === 'blackout');
    if (jackals * RULES.cost.light >= PUSH) {
      assert.ok(charge, `${jackals} Jackals: it charges`);
      assert.deepEqual(charge.ids, [bat.id]);
      assert.equal(charge.id, bat.id);
      assert.ok(dist(charge, mid) < 0.5, `aimed at the turrets' middle: ${JSON.stringify(charge)} vs ${JSON.stringify(mid)}`);
      assert.ok(dist(charge, bat) <= RULES.jammer.reach, 'in reach');
      assert.equal(orderBlackout(m, 0, charge.id, charge.x, charge.z).ok, true, 'the order is valid');
      assert.ok(!thinks(m, bot, 6).some((o) => o.ids?.includes(bat.id)), 'no order to a charging Bat (a move would cancel it)');
    } else {
      assert.equal(charge, undefined, `${jackals} Jackals and a Hare (360K): no charge`);
    }
  }
});

test('use: the aim covers the most turrets (two groups: the bigger), and turrets it has not seen are not aimed at', () => {
  const far = [['gunTurret', 200, 60], ['gunTurret', 205, 75]];
  const a = aimAt([...TURRETS, ...far].map(([, x, z]) => ({ x, z })));
  assert.ok(dist(a, middle(TURRETS.map(([, x, z]) => ({ x, z })))) < 1, 'the five, not the two');
  const m = scene(), ts = turrets(m, TURRETS, false);
  const mid = middle(ts);
  unit(m, 'jammer', mid.x - 55, mid.z);
  for (let i = 0; i < 5; i++) unit(m, 'light', mid.x - 40, mid.z - 20 + i * 10);
  const orders = thinks(m, createBot(0, { seed: 5 }), 6);
  assert.ok(!orders.some((o) => o.type === 'blackout'), 'unseen turrets: no charge');
});

test('use: the Bat follows its attack from behind, within reach of the aim, never in front of its units', () => {
  const m = scene(), ts = turrets(m), mid = middle(ts);
  const bat = unit(m, 'jammer', mid.x - 120, mid.z);
  for (let i = 0; i < 5; i++) unit(m, 'light', mid.x - 45, mid.z - 20 + i * 10);
  const move = thinks(m, createBot(0, { seed: 5 }), 6).find((o) => o.type === 'move' && o.ids.includes(bat.id));
  assert.ok(move, 'it drives up');
  assert.equal(move.why, 'bat-follow');
  const d = dist(move, mid);
  assert.ok(d <= RULES.jammer.reach && d >= RULES.jammer.reach - 10, `about reach - 5 m from the aim: ${d.toFixed(1)}`);
  assert.ok(d > 45, 'behind the units (they stand 45 m off)');
});

test('answer: an enemy ring sends the two nearest armed units to its shimmer point, not to the unseen Bat\'s real place; a seen Bat is attacked', () => {
  const m = scene({ seed: 3 });
  const foeBat = unit(m, 'jammer', b0.x + 150, b0.z + 40, 1);
  const own = [unit(m, 'light', b0.x + 40, b0.z), unit(m, 'light', b0.x + 45, b0.z + 10), unit(m, 'heavy', b0.x + 20, b0.z - 30), unit(m, 'light', b0.x - 20, b0.z)];
  const mule = unit(m, 'salvage', b0.x + 60, b0.z + 20);
  assert.equal(seesTank(m, 0, foeBat), false, 'side 0 does not see the Bat');
  assert.equal(orderBlackout(m, 1, foeBat.id, foeBat.x - 50, foeBat.z).ok, true);
  const ring = m.blackouts[0];
  const hint = { x: ring.hx, z: ring.hz };
  assert.ok(dist(hint, foeBat) > 5, `the shimmer lies off the Bat (${dist(hint, foeBat).toFixed(1)} m), so the test can tell them apart`);
  const bot = createBot(0, { seed: 5 });
  const orders = thinks(m, bot, 3).filter((o) => o.why === 'bat-answer');
  assert.equal(orders.length, 1, 'answered once');
  const [o] = orders;
  assert.equal(o.type, 'move');
  const want = own.filter((t) => t.kind !== 'salvage').sort((a, b) => dist(a, hint) - dist(b, hint)).slice(0, 2).map((t) => t.id);
  assert.deepEqual([...o.ids].sort((a, b) => a - b), want.sort((a, b) => a - b), 'the nearest two');
  assert.ok(!o.ids.includes(mule.id));
  assert.ok(dist(o, hint) < 1, 'at the shimmer point');
  assert.ok(dist(o, foeBat) > 5, 'not at the Bat');
  // While the ring charges nothing else of the bot takes them back (they are `used` for its job).
  const during = thinks(m, bot, 2.5).filter((k) => k.why !== 'bat-answer' && k.ids?.some((id) => o.ids.includes(id)));
  assert.deepEqual(during, [], 'no other order for the two while the ring charges');
  // The Bat comes into sight: they go for it.
  unit(m, 'buggy', foeBat.x - 20, foeBat.z);
  assert.equal(seesTank(m, 0, foeBat), true);
  const next = thinks(m, bot, 1.5).filter((k) => k.why === 'bat-answer');
  assert.ok(next.some((k) => k.type === 'attack' && k.target === foeBat.id), 'an attack on the seen Bat');
});

test('answer: a ring first seen with a Bat in sight is answered with an attack on it', () => {
  const m = scene({ seed: 3 });
  const foeBat = unit(m, 'jammer', b0.x + 60, b0.z, 1);
  unit(m, 'light', b0.x + 20, b0.z); unit(m, 'light', b0.x + 20, b0.z + 10);
  assert.equal(seesTank(m, 0, foeBat), true);
  orderBlackout(m, 1, foeBat.id, b0.x + 20, b0.z);
  const o = thinks(m, createBot(0, { seed: 5 }), 3).find((k) => k.why === 'bat-answer');
  assert.equal(o.type, 'attack');
  assert.equal(o.target, foeBat.id);
});

test('cost: with no Bat and no ring jammerStep reads nothing but the blackouts and its own units', () => {
  const s = createJammerBrain();
  const touched = new Set();
  const match = new Proxy({ blackouts: [], time: 0 }, { get(o, k) { touched.add(k); return o[k]; } });
  const orders = [];
  jammerStep(s, match, { side: 0, geo: null, mine: [{ id: 1, kind: 'light', x: 0, z: 0 }], seenNow: [], used: new Set(), usable: () => { throw new Error('no route looks'); }, orders, max: 3 });
  assert.deepEqual([...touched], ['blackouts']);
  assert.deepEqual(orders, []);
  // The same in a whole think of a bot that has neither: its orders carry no Bat reason.
  const m = scene();
  unit(m, 'light', b0.x + 20, b0.z); turrets(m);
  assert.ok(!thinks(m, createBot(0, { seed: 5 }), 6).some((o) => /^bat/.test(o.why)));
});

test('through the driver: the bot\'s blackout order is carried out (orderBlackout), the ring charges and pulses, no order refused', () => {
  const m = scene(), ts = turrets(m), mid = middle(ts);
  const bat = unit(m, 'jammer', mid.x - 55, mid.z);
  for (let i = 0; i < 4; i++) unit(m, 'light', mid.x - 42, mid.z - 15 + i * 10);
  const d = createBotDriver(createBot(0, { seed: 5 }));
  let pulse = null;
  for (let i = 0; i < Math.round(15 / SIM_DT) && !pulse; i++) {
    d.step(m);
    stepMatch(m);
    pulse = drainEvents(m).find((e) => e.type === 'blackoutPulse' && e.side === 0) ?? null;
  }
  assert.ok(pulse, 'a pulse within 15 s');
  assert.ok(dist(pulse, mid) < 0.5, 'on the turrets\' middle');
  assert.equal(d.stats.why['bat-charge'], 1);
  assert.equal(d.stats.invalid, 0, JSON.stringify(d.stats.invalidWhy));
  assert.ok(ts.every((k) => k.dark), 'the five turrets are dark');
  assert.ok(bat.recharge > 0);
});

test('the Kestrel\'s computer sends no drone into a charging blackout ring (the spec: it keeps its drones out of the ring)', () => {
  const think = (ring) => {
    const m = scene();
    const k = unit(m, 'uav', 200, 150, 0);
    k.deploy = 2; k.unfold = 1;
    if (ring) m.blackouts.push({ id: 0, side: 1, bat: 999, x: 300, z: 150, r: RULES.jammer.radius, state: 'charge' });
    const orders = [];
    kestrelStep(createKestrelBrain(), m, { side: 0, geo: { own: b0, site: { x: 200, z: 150 }, ux: 1, uz: 0 }, mine: [k], fighting: [], seenNow: [],
      used: new Set(), usable: (_m, _t, p) => p, orders, max: 5 });
    return orders.filter((o) => o.type === 'drone');
  };
  assert.equal(think(false).length, 1, 'a watch drone ahead of the truck');
  assert.equal(think(true).length, 0, 'not while a ring charges over that point');
});
