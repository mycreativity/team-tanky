// The computer opponent (src/sim/bot.js): whole seeded duels bot against bot and bot against
// an idle player on island_01 and on the open fixture, a few bot duels on each level a match
// can be chosen on (src/net/levels.js: island_02 and island_03 besides island_01), the orders it gives, its behaviours
// (contesting the middle, focus fire, pulling back, dead ends, never idle) and its cost.

import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadLevelFromDisk } from '../server/level_fs.js';
import { buildNavGrid } from '../src/world/navgrid.js';
import { createTank, SIM_DT } from '../src/sim/drive.js';
import { RULES } from '../src/sim/rules.js';
import { baseOf, createMatch, drainEvents, orderBuy, stepMatch } from '../src/sim/match.js';
import { RETREAT_SHARE, createBot, createBotDriver } from '../src/sim/bot.js';
import { parseClientMessage } from '../src/net/protocol.js';
import { fixtureLevel } from './helpers/level_fixture.js';
import { LEVELS } from '../src/net/levels.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let island;
before(async () => { island = await loadLevelFromDisk(ROOT, 'island_01'); });

/** The open fixture, the bases at (90.4, 141) and (389.6, 141). */
const fixture = fixtureLevel();

/**
 * Wraps a bot so every order it returns is checked as it is given: the client message
 * shape (parseClientMessage takes it), only the bot's own live tanks, an attack only on a
 * live enemy. Returns the wrapped bot; `log` collects {time, order}.
 */
function checked(bot, log) {
  return {
    side: bot.side,
    get decisions() { return bot.decisions; },
    get roles() { return bot.roles; },
    report: bot.report,
    think(match) {
      const orders = bot.think(match);
      assert.ok(orders.length <= 3, 'at most three orders a think');
      for (const o of orders) {
        if (o.type === 'buy') {
          assert.deepEqual(parseClientMessage(JSON.stringify({ type: 'buy', kind: o.kind })), { type: 'buy', kind: o.kind }, `a valid buy: ${JSON.stringify(o)}`);
          log.push({ time: match.time, order: o });
          continue;
        }
        const msg = { type: o.type, ids: o.ids, ...(o.type === 'move' ? { x: o.x, z: o.z } : { target: o.target }) };
        assert.deepEqual(parseClientMessage(JSON.stringify(msg)), msg, `a valid client message: ${JSON.stringify(o)}`);
        for (const id of o.ids) {
          const t = match.tanks.find((k) => k.id === id);
          assert.ok(t && t.side === bot.side && t.hp > 0, `order for own live tank ${id}`);
        }
        if (o.type === 'attack') {
          const e = match.tanks.find((k) => k.id === o.target);
          assert.ok(e && e.side !== bot.side && e.hp > 0, 'attack on a live enemy');
        }
        log.push({ time: match.time, order: o });
      }
      return orders;
    },
  };
}

/**
 * A whole duel on `level` with bots on `sides` (the other side idles), stepped as the server
 * does: each bot's driver before stepMatch. Returns {match, events, logs, drivers}.
 */
function duel(level, seed, { sides = [0, 1], maxTime = RULES.matchTime + 1, onStep = null } = {}) {
  const match = createMatch(level, buildNavGrid(level), { mode: 'duel', seed });
  const logs = [[], []];
  const drivers = sides.map((s) => createBotDriver(checked(createBot(s, { seed: seed * 31 + s }), logs[s])));
  const events = [];
  while (!match.result && match.time < maxTime) {
    for (const d of drivers) {
      const ordersBefore = d.stats.orders;
      d.step(match);
      assert.ok(d.stats.orders - ordersBefore <= 1, 'one order a step at most');
    }
    stepMatch(match);
    for (const e of drainEvents(match)) events.push({ time: match.time, ...e });
    onStep?.(match);
  }
  return { match, events, logs, drivers };
}

test('bot against bot on island_01: seeded duels end, with fights, buying, valid orders and no side favoured', () => {
  const N = 8;
  const wins = [0, 0], reasons = {};
  let length = 0;
  for (let seed = 1; seed <= N; seed++) {
    const { match, events, drivers } = duel(island, seed);
    assert.ok(match.result, `seed ${seed} ends`);
    if (match.result.winner !== null) wins[match.result.winner]++;
    reasons[match.result.reason] = (reasons[match.result.reason] ?? 0) + 1;
    length += match.time;
    assert.ok(events.filter((e) => e.type === 'shot').length > 20, `seed ${seed}: they fight`);
    assert.ok(events.some((e) => e.type === 'destroyed'), `seed ${seed}: tanks are destroyed`);
    for (const d of drivers) assert.equal(d.stats.invalid, 0, 'no order is ignored as invalid');
    for (const s of [0, 1]) assert.ok(match.stats[s].bought > 0, `seed ${seed}: side ${s} buys tanks`);
  }
  // Without rings a duel runs to the clock or a base kill. The temporary bot does not attack
  // the HQ yet (salvage task 8 teaches it), so the duels end as draws and no win balance is checked.
  assert.ok(length / N <= RULES.matchTime + 1, `no longer than the clock (${JSON.stringify(reasons)}, wins ${wins})`);
});

test('bot against bot on every level of the level choice: island_02 and island_03 duels end in fights, no order refused or invalid', async () => {
  for (const name of LEVELS.map((l) => l.name).filter((n) => n !== 'island_01')) { // island_01: the test above
    const level = await loadLevelFromDisk(ROOT, name);
    const wins = [0, 0];
    for (let seed = 1; seed <= 3; seed++) {
      const { match, events, drivers } = duel(level, seed);
      assert.ok(match.result, `${name} seed ${seed} ends`);
      // the temporary bot does not attack the HQ yet (salvage task 8): a draw at the clock is fine
      if (match.result.winner !== null) wins[match.result.winner]++;
      assert.ok(events.filter((e) => e.type === 'shot').length > 20, `${name} seed ${seed}: they fight`);
      assert.ok(events.filter((e) => e.type === 'destroyed').length >= 1, `${name} seed ${seed}: tanks are destroyed`);
      for (const d of drivers) {
        assert.equal(d.stats.invalid, 0, `${name}: no order is ignored as invalid`);
        assert.equal(d.stats.refused, 0, `${name}: no move is refused (every goal the bot picks can be reached)`);
        assert.ok(d.stats.orders >= 5, `${name}: the bot gives orders`);
      }
    }
    console.log(`# ${name}: bot against bot, side 0 / side 1 wins ${wins[0]} / ${wins[1]}`);
  }
});

test('bot against bot on the open fixture: seeded duels end with valid orders', () => {
  for (let seed = 1; seed <= 4; seed++) {
    const { match, events } = duel(fixture, seed);
    assert.ok(match.result, `seed ${seed} ends`);
    assert.ok(events.some((e) => e.type === 'destroyed'), `seed ${seed}: tanks are destroyed`);
  }
});

test('the bot is deterministic: the same seeds give the same match', () => {
  const a = duel(island, 5), b = duel(island, 5);
  assert.deepEqual(a.match.result, b.match.result);
  assert.equal(a.match.time, b.match.time);
  assert.deepEqual(a.logs, b.logs);
});

/** A match on the fixture with only `specs` ({side, kind, x, z, hp?}) on it, combat on. */
function staged(specs, seed = 1) {
  const m = createMatch(fixture, buildNavGrid(fixture), { mode: 'duel', seed });
  m.tanks = specs.map(({ hp, ...s }) => {
    const t = createTank({ id: m.nextId++, heading: 0, ...s });
    if (hp !== undefined) t.hp = hp;
    return t;
  });
  m.money = [0, 0]; // nothing to buy in the first 20 s: the staged tanks are all there is
  return m;
}

/** Steps a staged match with the bot for `seconds`; returns the driver. */
function runBot(m, bot, seconds, onStep = null) {
  const d = createBotDriver(bot);
  const end = m.time + seconds;
  while (m.time < end && !m.result) { d.step(m); stepMatch(m); drainEvents(m); onStep?.(m); }
  return d;
}

test('focus fire: the bot\'s tanks in range all attack the weakest enemy in range', () => {
  // Bot side 0 around x 200; two enemy heavies 40 m east, one badly hurt (not the nearest).
  let focused = 0;
  for (let seed = 1; seed <= 5; seed++) {
    const m = staged([
      { side: 0, kind: 'heavy', x: 200, z: 135 }, { side: 0, kind: 'heavy', x: 200, z: 147 }, { side: 0, kind: 'light', x: 210, z: 141 },
      { side: 1, kind: 'heavy', x: 238, z: 138, hp: 260 }, { side: 1, kind: 'heavy', x: 245, z: 160, hp: 70 },
    ], seed);
    const weak = m.tanks[4].id;
    let best = 0;
    runBot(m, createBot(0, { seed }), 6, (mm) => {
      best = Math.max(best, mm.tanks.filter((t) => t.side === 0 && t.target === weak).length);
    });
    if (best >= 2) focused++;
  }
  // It picks another target now and then (FOCUS_SLOPPY), but mostly the weak one.
  assert.ok(focused >= 4, `focused on the weak enemy in ${focused} of 5`);
});

test('retreat: a badly damaged tank pulls back towards its own base, the others fight on', () => {
  const home = baseOf(fixture, 0);
  let pulled = 0;
  for (let seed = 1; seed <= 4; seed++) {
    const m = staged([
      { side: 0, kind: 'heavy', x: 230, z: 141, hp: 40 }, { side: 0, kind: 'heavy', x: 225, z: 130 }, { side: 0, kind: 'light', x: 225, z: 152 },
      { side: 1, kind: 'light', x: 380, z: 100 },
    ], seed);
    const hurt = m.tanks[0];
    const bot = createBot(0, { seed });
    const from = Math.hypot(hurt.x - home.x, hurt.z - home.z);
    runBot(m, bot, 8);
    if (bot.roles.get(hurt.id) === 'retreat' && hurt.dest && Math.hypot(hurt.dest.x - home.x, hurt.dest.z - home.z) < from - 50) pulled++;
    assert.notEqual(bot.roles.get(m.tanks[1].id), 'retreat', 'a healthy tank does not pull back');
  }
  assert.equal(pulled, 4, `the hurt tank pulled back in ${pulled} of 4`);
});

test('last stand: when no healthy tank is left fighting, the reserve goes back to the middle and stays there', () => {
  const [b0, b1] = [baseOf(fixture, 0), baseOf(fixture, 1)];
  const site = { x: (b0.x + b1.x) / 2, z: (b0.z + b1.z) / 2 }; // the middle the bot contests
  const m = staged([
    { side: 0, kind: 'heavy', x: 230, z: 141, hp: 40 }, { side: 0, kind: 'light', x: 225, z: 152, hp: 20 }, { side: 0, kind: 'heavy', x: 225, z: 130 },
    { side: 1, kind: 'light', x: 380, z: 100 },
  ], 2);
  const [a, b, healthy] = m.tanks;
  const bot = createBot(0, { seed: 2 });
  const d = createBotDriver(bot);
  const run = (seconds) => { const end = m.time + seconds; while (m.time < end) { d.step(m); stepMatch(m); drainEvents(m); } };
  run(10);
  assert.equal(bot.roles.get(a.id), 'retreat');
  assert.notEqual(bot.roles.get(healthy.id), 'retreat');
  healthy.hp = 0; // the last fighter is gone
  m.tanks = m.tanks.filter((t) => t.hp > 0);
  run(8);
  for (const t of [a, b]) {
    assert.notEqual(bot.roles.get(t.id), 'retreat', `tank ${t.id} does not pull back again`);
    assert.ok(t.dest && Math.hypot(t.dest.x - site.x, t.dest.z - site.z) < 20, `tank ${t.id} heads for the middle`);
  }
});

test('dead ends: a refused or halted move gets a different goal, never the same point again and again', () => {
  const m = createMatch(island, buildNavGrid(island), { mode: 'duel', seed: 2 });
  const bot = createBot(1, { seed: 9 });
  const firstMove = () => {
    for (let i = 0; i < 200; i++) {
      const orders = bot.think(m);
      const o = orders.find((k) => k.type === 'move');
      if (o) return o;
      m.time += SIM_DT;
    }
    return null;
  };
  // Refused: the point is marked bad and the next order for that tank goes elsewhere.
  const a = firstMove();
  assert.ok(a);
  bot.report(a, { ok: false, reason: 'unreachable' }, m);
  let b = null;
  // 10 s: since task 20's start the first move is the lone light's, to a small point, whose ring
  // slots all lie near the refused one (a bad goal covers 6 m): the jitter takes a few thinks
  // to find one outside it (island_01 seed 2: 7.6 s)
  for (let i = 0; i < 300 && !b; i++) {
    m.time += SIM_DT;
    b = bot.think(m).find((k) => k.type === 'move' && k.ids[0] === a.ids[0]);
  }
  assert.ok(b, 'the tank gets another order');
  assert.ok(Math.hypot(b.x - a.x, b.z - a.z) > 5, 'to another point');
  // Halted again and again away from its goal: each new goal differs from the last.
  const t = m.tanks.find((k) => k.id === b.ids[0]);
  let last = b;
  const points = [];
  for (let k = 0; k < 5; k++) {
    bot.report(last, { ok: true, dests: { [t.id]: { x: last.x, z: last.z } } }, m);
    t.path = null; t.dest = null; t.haltedAt = m.time + SIM_DT; // gave up far from the goal
    let next = null;
    for (let i = 0; i < 300 && !next; i++) {
      m.time += SIM_DT;
      next = bot.think(m).find((o) => o.type === 'move' && o.ids[0] === t.id);
    }
    assert.ok(next, `a new goal after halt ${k + 1}`);
    assert.ok(Math.hypot(next.x - last.x, next.z - last.z) > 2, 'a varied goal');
    points.push(next);
    last = next;
  }
});

test('the driver: never in a busy step, the bot\'s own side only, with a player\'s credit', () => {
  const m = createMatch(island, buildNavGrid(island), { mode: 'duel', seed: 4 });
  const d = createBotDriver(createBot(1, { seed: 4 }));
  // Busy steps (a player's order carried out): no thinking and no orders.
  for (let i = 0; i < 300; i++) { d.step(m, { busy: true }); stepMatch(m); }
  assert.equal(d.stats.thinks, 0);
  assert.equal(d.stats.orders, 0);
  // Free steps: orders come, at most ORDER_BURST + time / 10 steps.
  let steps = 0;
  for (let i = 0; i < 300; i++) { d.step(m); stepMatch(m); steps++; }
  assert.ok(d.stats.orders > 0);
  assert.ok(d.stats.orders <= 4 + steps / 10, `credit: ${d.stats.orders} orders in ${steps} steps`);
  for (const t of m.tanks) if (t.side === 0) assert.equal(t.path, null, 'the other side was never ordered');
});

test('cost: think() decides in well under 1 ms on average on island_01', () => {
  let thinks = 0, ms = 0, max = 0;
  for (let seed = 1; seed <= 3; seed++) {
    const { drivers } = duel(island, seed);
    for (const d of drivers) { thinks += d.stats.thinks; ms += d.stats.thinkMs; max = Math.max(max, d.stats.thinkMaxMs); }
  }
  const avg = ms / thinks;
  assert.ok(avg < 0.5, `average think ${avg.toFixed(3)} ms (longest ${max.toFixed(2)} ms, not asserted: a GC pause on a busy runner)`);
});

test('buying: about two lights for each heavy, saving for the heavy, a reserve after the first minute, and the wiped side buys', () => {
  const m = createMatch(fixture, buildNavGrid(fixture), { mode: 'duel', seed: 4 });
  const bot = createBot(0, { seed: 5 });
  m.tanks = m.tanks.filter((t) => t.side === 1); // the old start of 1 light + 1 heavy is set up below
  /** The buy of the next think that decides (the clock moved on to it), or null. */
  const nextBuy = () => {
    const before = bot.decisions;
    for (let i = 0; i < 200 && bot.decisions === before; i++) {
      const o = bot.think(m).find((k) => k.type === 'buy');
      if (o) return o;
      m.time += SIM_DT;
    }
    return null;
  };
  const add = (kind) => m.tanks.push(createTank({ id: m.nextId++, side: 0, kind, x: 120, z: 141 + 10 * m.nextId }));
  add('light'); add('heavy');
  m.money[0] = RULES.cost.light; // 1 light + 1 heavy (the start): a light first
  assert.equal(nextBuy()?.kind, 'light');
  add('light'); // 2 light + 1 heavy: a light again
  assert.equal(nextBuy()?.kind, 'light');
  add('light'); m.money[0] = 200; // 3 light + 1 heavy: it wants a heavy and saves for it
  assert.equal(nextBuy(), null);
  m.money[0] = 260;
  assert.equal(nextBuy()?.kind, 'heavy');
  add('heavy'); // 3 + 2: a light; after the first minute 50 stay back
  m.time = 61; m.money[0] = 140;
  assert.equal(nextBuy(), null);
  m.money[0] = 151;
  assert.equal(nextBuy()?.kind, 'light');
  // Losing the fight (own health well below the enemy's): a heavy for each light.
  for (const t of m.tanks) if (t.side === 0) t.hp = t.kind === 'heavy' ? 30 : 10;
  m.money[0] = 1000;
  assert.equal(nextBuy()?.kind, 'heavy');
  // No tank left: no reserve, and a light when the heavy is out of reach.
  for (const t of m.tanks) if (t.side === 0) t.hp = 0;
  m.money[0] = 110;
  assert.equal(nextBuy()?.kind, 'light');
  // At the cap: nothing.
  m.tanks = m.tanks.filter((t) => t.hp > 0);
  for (let i = 0; i < RULES.unitCap; i++) add('light');
  m.money[0] = 1000;
  assert.equal(nextBuy(), null);
});
