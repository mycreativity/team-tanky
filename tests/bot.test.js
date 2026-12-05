// The computer opponent (src/sim/bot.js): whole seeded duels bot against bot and bot against
// an idle player on island_01 and on the open fixture, a few bot duels on each level a match
// can be chosen on (src/net/levels.js: island_02 and island_03 besides island_01), the orders it gives, its behaviours
// (taking the ring, three points: splitting over two and moving on, focus fire, pulling back, dead ends, never idle) and its cost.

import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadLevelFromDisk } from '../server/level_fs.js';
import { buildNavGrid } from '../src/world/navgrid.js';
import { createTank, SIM_DT } from '../src/sim/drive.js';
import { RULES } from '../src/sim/rules.js';
import { baseOf, createMatch, drainEvents, orderBuy, stepMatch } from '../src/sim/match.js';
import { captureSite } from '../src/sim/capture.js';
import { RETREAT_SHARE, createBot, createBotDriver } from '../src/sim/bot.js';
import { parseClientMessage } from '../src/net/protocol.js';
import { fixtureLevel } from './helpers/level_fixture.js';
import { LEVELS } from '../src/net/levels.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let island;
before(async () => { island = await loadLevelFromDisk(ROOT, 'island_01'); });

/** The open fixture with a capture ring in the middle, between the bases (90.4, 141) and (389.6, 141). */
const fixture = fixtureLevel({ sites: [{ kind: 'capture', x: 240, z: 141, r: 12.5 }] });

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
    wins[match.result.winner] = (wins[match.result.winner] ?? 0) + 1;
    reasons[match.result.reason] = (reasons[match.result.reason] ?? 0) + 1;
    length += match.time;
    assert.ok(events.filter((e) => e.type === 'shot').length > 20, `seed ${seed}: they fight`);
    assert.ok(events.some((e) => e.type === 'destroyed'), `seed ${seed}: tanks are destroyed`);
    for (const d of drivers) assert.equal(d.stats.invalid, 0, 'no order is ignored as invalid');
    for (const s of [0, 1]) assert.ok(match.stats[s].bought > 0, `seed ${seed}: side ${s} buys tanks`);
  }
  // With money a side that loses its tanks buys new ones, so a duel is decided by the score
  // meters, early: shorter than the clock on average ...
  assert.ok(length / N < RULES.matchTime, `shorter than the clock on average (${JSON.stringify(reasons)})`);
  // ... and island_01 is half-turn symmetric, so neither side wins nearly all.
  assert.ok(wins[0] >= 2 && wins[1] >= 2, `wins ${wins}`);
});

test('bot against bot on every level of the level choice: island_02 and island_03 duels end in fights, no order refused or invalid', async () => {
  for (const name of LEVELS.map((l) => l.name).filter((n) => n !== 'island_01')) { // island_01: the test above
    const level = await loadLevelFromDisk(ROOT, name);
    const wins = [0, 0];
    for (let seed = 1; seed <= 3; seed++) {
      const { match, events, drivers } = duel(level, seed);
      assert.ok(match.result, `${name} seed ${seed} ends`);
      // with income never stopping, a duel may run to the clock and be won there on the meters
      assert.ok(match.result.winner === 0 || match.result.winner === 1, `${name} seed ${seed}: has a winner (${match.result.reason})`);
      wins[match.result.winner]++;
      assert.ok(events.filter((e) => e.type === 'shot').length > 20, `${name} seed ${seed}: they fight`);
      assert.ok(events.filter((e) => e.type === 'destroyed').length >= 5, `${name} seed ${seed}: tanks are destroyed`);
      for (const d of drivers) {
        assert.equal(d.stats.invalid, 0, `${name}: no order is ignored as invalid`);
        assert.equal(d.stats.refused, 0, `${name}: no move is refused (every goal the bot picks can be reached)`);
        assert.ok(d.stats.orders >= 5, `${name}: the bot gives orders`);
      }
      for (const s of [0, 1]) assert.ok(match.stats[s].bought > 0, `${name} seed ${seed}: side ${s} buys tanks`);
    }
    console.log(`# ${name}: bot against bot, side 0 / side 1 wins ${wins[0]} / ${wins[1]}`);
  }
});

test('three points: in seeded bot-against-bot duels both sides take small points, and no side sits whole in the middle ring', async () => {
  for (const { name } of LEVELS) {
    const level = name === 'island_01' ? island : await loadLevelFromDisk(ROOT, name);
    // per level over the seeds: a duel on a small island can end by elimination before a side
    // reaches its flank (both bots may pick the same small point in a near tie)
    const tookSmall = [false, false];
    for (let seed = 1; seed <= 4; seed++) {
      const inMiddle = [0, 0], longest = [0, 0];
      const { match, events } = duel(level, seed, {
        onStep(m) {
          const big = m.points[0];
          for (const s of [0, 1]) {
            const live = m.tanks.filter((t) => t.side === s && t.hp > 0);
            // a lone survivor holding the middle is fine: the rule is about a whole group racing there;
            // so is a last stand, the badly damaged reserves back on the ring (bot.js; since line of
            // sight, polish task 18, island_01 seed 2 ends with two of them there for a minute)
            const lastStand = live.every((t) => t.hp / RULES[t.kind].hp < RETREAT_SHARE[t.kind]);
            const all = live.length >= 2 && !lastStand && live.every((t) => Math.hypot(t.x - big.x, t.z - big.z) <= big.r);
            inMiddle[s] = all ? inMiddle[s] + SIM_DT : 0;
            longest[s] = Math.max(longest[s], inMiddle[s]);
          }
        },
      });
      assert.equal(match.points.length, 3, `${name}: three points`);
      for (const s of [0, 1]) {
        const small = events.filter((e) => e.type === 'captured' && e.side === s && e.point > 0);
        tookSmall[s] ||= small.length > 0;
        assert.ok(longest[s] < 60, `${name} seed ${seed}: side ${s} never sits whole in the middle ring for a minute (${longest[s].toFixed(0)} s)`);
      }
    }
    for (const s of [0, 1]) assert.ok(tookSmall[s], `${name}: side ${s} takes a small point in some seed`);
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

test('against an idle player the bot takes the points, holds them and wins (island_01 on points, the one-point fixture on the plateau)', () => {
  for (const [level, name] of [[island, 'island_01'], [fixture, 'fixture']]) {
    for (const botSide of [0, 1]) {
      let stillSince = new Map(), longestStill = 0;
      const { match, events, logs } = duel(level, 3 + botSide, {
        sides: [botSide],
        onStep(m) {
          // Never idle: a light tank away from every point never stands still for long.
          for (const t of m.tanks) {
            if (t.side !== botSide || t.hp <= 0) continue;
            const was = stillSince.get(t.id);
            if (!was || Math.hypot(t.x - was.x, t.z - was.z) > 1) stillSince.set(t.id, { x: t.x, z: t.z, time: m.time });
            else if (t.kind === 'light' && m.points.every((p) => Math.hypot(t.x - p.x, t.z - p.z) > 20)) longestStill = Math.max(longestStill, m.time - was.time);
          }
        },
      });
      const captured = events.find((e) => e.type === 'captured');
      assert.ok(captured && captured.side === botSide, `${name}: the bot (side ${botSide}) captures a point`);
      assert.ok(captured.time < 150, `${name}: within 150 s (${captured.time.toFixed(0)} s)`);
      const reason = match.points.length === 3 ? 'points' : 'plateau';
      assert.deepEqual(match.result, { winner: botSide, reason }, `${name}: the bot wins (${reason})`);
      if (reason === 'points') {
        assert.ok(match.time < RULES.matchTime, `${name}: early, its score full (${match.time.toFixed(0)} s)`);
        assert.equal(new Set(events.filter((e) => e.type === 'captured').map((e) => e.point)).size, 2, `${name}: two points taken`);
      }
      assert.ok(longestStill < 30, `${name}: a flanker away from the ring never stands for 30 s (${longestStill.toFixed(0)} s)`);
      // One point: the flanker keeps moving (the lone light of task 20's start of 1 light + 1 heavy;
      // bought tanks hold the ring). Three: every tank goes to its point and holds it, so a handful of
      // orders wins (on island_01 five, by about 240 s).
      const least = match.points.length === 3 ? 5 : 15;
      assert.ok(logs[botSide].length >= least, `it gives orders (${name}: ${logs[botSide].length} by ${match.time.toFixed(0)} s)`);
    }
  }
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

test('last stand: when no healthy tank is left fighting, the reserve goes back to the ring and stays on it', () => {
  const site = captureSite(fixture);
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
    assert.ok(t.dest && Math.hypot(t.dest.x - site.x, t.dest.z - site.z) < 20, `tank ${t.id} heads for the ring`);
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

test('a bought tank joins the group that needs it: the hold group first, then the lights\' point', () => {
  const m = createMatch(island, buildNavGrid(island), { mode: 'duel', seed: 2 });
  m.money = [0, 0]; // the test buys itself
  const bot = createBot(0, { seed: 3 });
  const goal = new Map(); // tank id -> its last move order
  // Thinks for `seconds` of match time, every move taken as accepted and the tank put there at once.
  const think = (seconds) => {
    const end = m.time + seconds;
    for (; m.time < end; m.time += SIM_DT) {
      for (const o of bot.think(m)) {
        if (o.type !== 'move') continue;
        bot.report(o, { ok: true, dests: Object.fromEntries(o.ids.map((id) => [id, { x: o.x, z: o.z }])) }, m);
        for (const id of o.ids) {
          goal.set(id, o);
          Object.assign(m.tanks.find((t) => t.id === id), { x: o.x, z: o.z }); // there at once
        }
      }
    }
  };
  const pointOf = (id) => {
    const o = goal.get(id);
    let best = -1, bestD = Infinity;
    m.points.forEach((p, i) => { const d = Math.hypot(o.x - p.x, o.z - p.z); if (d < bestD) { best = i; bestD = d; } });
    return best;
  };
  think(10);
  // The start (1 light + 1 heavy, task 20): the heavy holds the big point, the light takes the other.
  const mine = m.tanks.filter((t) => t.side === 0);
  const holdPoint = pointOf(mine.find((t) => t.kind === 'heavy').id);
  const lightsPoint = pointOf(mine.find((t) => t.kind === 'light').id);
  assert.ok(holdPoint === 0 && lightsPoint > 0, `two groups: ${holdPoint}, ${lightsPoint}`);
  const joins = [];
  for (let i = 0; i < 3; i++) {
    m.money[0] = RULES.cost.light;
    const r = orderBuy(m, 0, 'light');
    assert.ok(r.ok);
    think(5);
    joins.push(pointOf(r.id));
  }
  assert.deepEqual(joins, [holdPoint, lightsPoint, holdPoint]);
});
