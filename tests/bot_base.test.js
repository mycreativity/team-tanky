// The computer's base (src/sim/bot_base.js, bot_build.js; issue #237): the opening by the clock, the places, saving, rebuilding what fell,
// and attacks on a Plant it sees. Staged on the open fixture, the game's own start and power. (#294: no Mule, no cables, no repair; the HQ
// stands from the start.)

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNavGrid } from '../src/world/navgrid.js';
import { loadLevelFromDisk } from '../server/level_fs.js';
import { DEFAULT_LEVEL } from '../src/net/levels.js';
import { fixtureLevel } from '../tools/level_fixture.js';
import { SIM_DT, createTank } from '../src/sim/drive.js';
import { baseOf, createMatch, drainEvents, stepMatch } from '../src/sim/match.js';
import { createBot, createBotDriver } from '../src/sim/bot.js';
import { pickSite } from '../src/sim/bot_build.js';
import { hasGun } from '../src/sim/combat.js';
import { hqGap } from '../src/sim/hq.js';
import { damageStructure, finishedOf } from '../src/sim/structures.js';
import { RULES } from '../src/sim/rules.js';
import { REAL_HQ_POWER, giveBuilding, hqMatch, hqOf } from './helpers/hq.js';
import { giveTankWorks, giveWorkshop } from './helpers/workshop.js';

RULES.power.hq = REAL_HQ_POWER;
const ROOT = new URL('..', import.meta.url).pathname;
const fixture = fixtureLevel();

/** A match on the fixture with both HQs and no units, `money` in side 0's hand and the clock at `time`. */
function staged({ money = 0, time = 0, seed = 1 } = {}) {
  const m = hqMatch(fixture, buildNavGrid(fixture), { mode: 'duel', seed });
  m.tanks = [];
  m.money = [money, 0]; m.time = time;
  return m;
}

/** Plays the computer of side 0 for at most `seconds`, until `until()`; returns its driver. */
function play(m, seconds, until = () => false, d = createBotDriver(createBot(0, { seed: 1 }))) {
  for (const end = m.time + seconds; m.time < end && !m.result && !until();) { d.step(m); stepMatch(m); drainEvents(m); }
  return d;
}

/** The orders of the next `n` thinks of the computer of side 0; nothing is carried out. */
function orders(m, n = 1, bot = createBot(0, { seed: 1 })) {
  const out = [];
  for (let i = 0; i < 2000 && n > 0; i++) { const was = bot.decisions, o = bot.think(m); if (bot.decisions !== was) { out.push(...o); n--; } m.time += SIM_DT; }
  return out;
}

const live = (m, kind, side = 0) => m.structures.find((s) => s.side === side && s.kind === kind && !s.ruin);
const fell = (m, s) => damageStructure(m, s, s.hp, null);

test('the opening on the level played, in 8 duels: the HQ from the start, the wheeled extension by 0:50, a gun unit by 1:20, for both sides', async () => {
  const level = await loadLevelFromDisk(ROOT, DEFAULT_LEVEL);
  for (let seed = 1; seed <= 8; seed++) {
    const m = createMatch(level, buildNavGrid(level), { mode: 'duel', seed });
    const drivers = [0, 1].map((s) => createBotDriver(createBot(s, { seed: seed * 31 + s }))), at = [{}, {}];
    while (m.time < 80) {
      for (const d of drivers) d.step(m);
      stepMatch(m);
      for (const e of drainEvents(m)) if (e.type === 'finished') at[e.side][e.kind] ??= m.time;
      for (const t of m.tanks) if (hasGun(t.kind) && !(t.exit && !t.exit.arrived)) at[t.side].gun ??= m.time;
    }
    for (const s of [0, 1]) assert.ok(hqOf(m, s)?.built === 1 && at[s].extWheeled <= 50 && at[s].gun <= 80, `seed ${seed} side ${s}: ${JSON.stringify(at[s])}`);
  }
});

test('no slow start (#298): the first unit fights (a Jackal or a Lynx), and both sides strike from firstStrike on, before 3:00', async () => {
  const level = await loadLevelFromDisk(ROOT, DEFAULT_LEVEL);
  for (let seed = 1; seed <= 4; seed++) {
    const m = createMatch(level, buildNavGrid(level), { mode: 'duel', seed });
    const bots = [0, 1].map((s) => createBot(s, { seed: seed * 31 + s })), drivers = bots.map((b) => createBotDriver(b)), bought = [[], []], strike = [null, null];
    while (m.time < 180) {
      for (const d of drivers) d.step(m);
      stepMatch(m);
      for (const e of drainEvents(m)) if (e.type === 'queued') bought[e.side].push({ kind: e.kind, at: m.time });
      for (const b of bots) if ([...b.roles.values()].includes('strike')) strike[b.side] ??= m.time;
    }
    for (const s of [0, 1]) {
      assert.ok(['light', 'lynx'].includes(bought[s][0]?.kind) && bought[s][0].at <= 15, `seed ${seed} side ${s}: ${JSON.stringify(bought[s][0])}`);
      assert.ok(strike[s] !== null && strike[s] >= RULES.bot.normal.firstStrike, `seed ${seed} side ${s}: a strike from ${RULES.bot.normal.firstStrike} s to 3:00 (${strike[s]})`);
    }
  }
});

test('the places: the base stands close together behind its HQ, and as one turned half round for the other side', async () => {
  const m = staged({ money: 1e6 });
  m.money[1] = 1e6;
  const rel = [0, 1].map((side) => {
    const hq = hqOf(m, side), c = Math.cos(hq.heading), s = Math.sin(hq.heading), foe = baseOf(fixture, 1 - side);
    return ['extWheeled', 'extTracked', 'plant', 'gunTurret'].map((kind) => {
      const front = kind === 'gunTurret', o = pickSite(m, side, kind, front ? 'front' : 'behind');
      assert.ok(o, `${kind} of side ${side}`);
      const b = giveBuilding(m, side, kind, o.x, o.z, o.dir), dx = b.x - hq.x, dz = b.z - hq.z;
      assert.ok(hqGap(hq, b.x, b.z) <= 45, `${kind}: ${hqGap(hq, b.x, b.z).toFixed(0)} m from the HQ`);
      const nearer = Math.hypot(b.x - foe.x, b.z - foe.z) < Math.hypot(hq.x - foe.x, hq.z - foe.z);
      assert.equal(nearer, front, `${kind}: only a turret stands before the HQ`);
      return [dx * c + dz * s, dz * c - dx * s];
    });
  });
  rel[0].forEach((a, i) => assert.ok(Math.hypot(a[0] - rel[1][i][0], a[1] - rel[1][i][1]) <= 6, `twin places: ${rel[0][i]} and ${rel[1][i]}`));
});

test('saving: the tracked extension comes by 3:30 from the income alone, with units bought meanwhile; no Plant while nothing needs one (#298)', () => {
  const m = staged({ money: 50000, time: 40 });
  giveWorkshop(m, 0);
  play(m, 170, () => !!live(m, 'extTracked'));
  assert.ok(live(m, 'extTracked'), `none by ${m.time.toFixed(0)} s, money ${m.money[0]}`);
  assert.ok(m.stats[0].bought >= 1, 'a unit was bought before it');
  play(m, 120, () => !!live(m, 'plant'));
  assert.ok(!live(m, 'plant'), 'the HQ feeds both extensions: no Plant');
});

test('rebuilding: a fallen Plant that fed a turret stands again on another place, paid from the income; the HQ extensions stand as long as the HQ does (#385)', () => {
  const m = staged({ money: 30000, time: 400 });
  giveWorkshop(m, 0); giveTankWorks(m, 0);
  const p = pickSite(m, 0, 'plant', 'behind');
  giveBuilding(m, 0, 'plant', p.x, p.z, p.dir);
  const g = pickSite(m, 0, 'gunTurret', 'front');
  giveBuilding(m, 0, 'gunTurret', g.x, g.z, g.dir); // #298: what the Plant feeds, so its fall leaves a building without power
  const bot = createBotDriver(createBot(0, { seed: 1 }));
  play(m, 5, undefined, bot);
  const old = live(m, 'plant');
  fell(m, old);
  for (const kind of ['extWheeled', 'extTracked']) damageStructure(m, live(m, kind), 100, null); // the HQ's health: nothing to build again
  const from = m.time;
  play(m, 150, () => live(m, 'plant')?.built === 1, bot);
  const next = live(m, 'plant');
  assert.ok(next?.built === 1, `none after ${(m.time - from).toFixed(0)} s, money ${m.money[0]}`);
  assert.ok(Math.hypot(next.x - old.x, next.z - old.z) > 6, 'beside its ruin');
  assert.equal(hqOf(m, 0).hp, RULES.structure.hq.hp - 200);
  assert.deepEqual(m.structures.filter((s) => s.side === 0 && s.kind.startsWith('ext')).map((s) => s.kind), ['extWheeled', 'extTracked']);
  console.log(`# the Plant again after ${(m.time - from).toFixed(0)} s`);
});

/** Side 1 with an HQ, the wheeled extension and a Plant, all seen by side 0, and as `more` says the tracked extension and a Badger before them; side 0 has seven Jackals at `x`. */
function enemyBase({ more = true, x = 250 } = {}) {
  const m = staged({ time: 300 });
  giveWorkshop(m, 1);
  const p = pickSite(m, 1, 'plant', 'behind'), plant = giveBuilding(m, 1, 'plant', p.x, p.z, p.dir), out = { m, plant, ws: live(m, 'extWheeled', 1) };
  if (more) { giveTankWorks(m, 1); const g = pickSite(m, 1, 'gunTurret', 'front'); out.badger = giveBuilding(m, 1, 'gunTurret', g.x, g.z, g.dir); }
  for (const s of m.structures) s.seen = [true, true];
  for (let i = 0; i < 7; i++) m.tanks.push(createTank({ id: m.nextId++, side: 0, kind: 'light', x, z: 105 + 10 * i })); // #298: a group as big as groupAt(300)
  m.tanks.push(createTank({ id: m.nextId++, side: 1, kind: 'light', x: 440, z: 200 }));
  stepMatch(m); drainEvents(m);
  return out;
}

test('a Plant it has seen is the first goal of a strike when its fall switches something off, and only then', () => {
  const goals = ({ m }) => orders(m, 12).filter((o) => o.type === 'attack').map((o) => o.target);
  const full = enemyBase();
  assert.equal(goals(full)[0], full.plant.id, 'both extensions and a Badger hang on it: the HQ feeds only two');
  const small = enemyBase({ more: false });
  assert.ok(!goals(small).includes(small.plant.id), 'the HQ feeds the wheeled extension alone: the Plant is left standing');
  const hidden = enemyBase();
  hidden.plant.seen = [false, true];
  assert.ok(!goals(hidden).includes(hidden.plant.id), 'never seen: never named');
});

test('strikes do not all take the same road: some go round the middle to each side, some straight', () => {
  const sides = new Set();
  for (let seed = 1; seed <= 12; seed++) {
    const m = staged({ time: RULES.bot.normal.firstStrike });
    for (const z of [132, 141, 150]) m.tanks.push(createTank({ id: m.nextId++, side: 0, kind: 'light', x: 120, z, heading: 0 }));
    const o = orders(m, 4, createBot(0, { seed })).find((k) => k.why === 'flank' || k.why === 'strike');
    assert.ok(o, `seed ${seed}: they go`);
    sides.add(o.why === 'strike' ? 'straight' : Math.sign(o.z - 141));
  }
  assert.deepEqual([...sides].sort(), [-1, 1, 'straight']);
});

test('on a strike the Beetle shells the building the strike goes for, out of reach of the HQ\'s launcher', () => {
  const m = staged({ time: RULES.bot.normal.firstStrike });
  const foe = hqOf(m, 1);
  foe.seen[0] = true;
  for (const [kind, x, z] of [['mortar', 250, 141], ['light', 330, 150], ['light', 330, 132], ['light', 326, 141]]) m.tanks.push(createTank({ id: m.nextId++, side: 0, kind, x, z, heading: 0 }));
  const beetle = m.tanks.find((t) => t.kind === 'mortar');
  let nearest = Infinity, hit = false;
  play(m, 60, () => { nearest = Math.min(nearest, Math.hypot(beetle.x - foe.x, beetle.z - foe.z)); hit ||= beetle.hp < RULES.mortar.hp; return false; }, createBotDriver(createBot(0, { seed: 3 })));
  assert.ok(nearest >= 45 && nearest <= 62, `the Beetle came to ${nearest.toFixed(0)} m from the enemy HQ`);
  assert.ok(!hit, 'and was never hit there');
});
