// The computer's base (src/sim/bot_base.js, bot_build.js; issue #237): the opening by the clock, the places, saving, going on with a paused building,
// rebuilding what fell, mending, the second cable, and attacks on a Plant and a cable it sees. Staged on the open fixture, the game's own start and power.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNavGrid } from '../src/world/navgrid.js';
import { loadLevelFromDisk } from '../server/level_fs.js';
import { fixtureLevel } from '../tools/level_fixture.js';
import { SIM_DT, createTank } from '../src/sim/drive.js';
import { baseOf, createMatch, drainEvents, stepMatch } from '../src/sim/match.js';
import { createBot, createBotDriver } from '../src/sim/bot.js';
import { secondRoute } from '../src/sim/bot_base.js';
import { hqSite, pickSite } from '../src/sim/bot_build.js';
import { weakCable } from '../src/sim/bot_raid.js';
import { hasGun } from '../src/sim/combat.js';
import { damagePiece, gapOf, networkOf, powered } from '../src/sim/power.js';
import { damageStructure, finishedOf } from '../src/sim/structures.js';
import { RULES } from '../src/sim/rules.js';
import { REAL_HQ_POWER, beside, giveBuilding, giveMule, hqMatch, hqOf, killHq } from './helpers/hq.js';
import { giveRepairBay, giveTankWorks, giveWorkshop } from './helpers/workshop.js';

RULES.power.hq = REAL_HQ_POWER;
const ROOT = new URL('..', import.meta.url).pathname;
const fixture = fixtureLevel();

/** A match on the fixture with both HQs and one Mule of side 0, `money` in its hand and the clock at `time`. */
function staged({ money = 0, time = 0, mule = true, seed = 1 } = {}) {
  const m = hqMatch(fixture, buildNavGrid(fixture), { mode: 'duel', seed });
  m.tanks = [];
  if (mule) giveMule(m, 0);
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

test('the opening on the level played, in 8 duels: an HQ by 0:20, a Workshop by 0:50, a gun unit by 1:20, for both sides', async () => {
  const level = await loadLevelFromDisk(ROOT, 'valley_01');
  for (let seed = 1; seed <= 8; seed++) {
    const m = createMatch(level, buildNavGrid(level), { mode: 'duel', seed });
    const drivers = [0, 1].map((s) => createBotDriver(createBot(s, { seed: seed * 31 + s }))), at = [{}, {}];
    while (m.time < 80) {
      for (const d of drivers) d.step(m);
      stepMatch(m);
      for (const e of drainEvents(m)) if (e.type === 'finished') at[e.side][e.kind] ??= m.time;
      for (const t of m.tanks) if (hasGun(t.kind) && !(t.exit && !t.exit.arrived)) at[t.side].gun ??= m.time;
    }
    for (const s of [0, 1]) assert.ok(at[s].hq <= 20 && at[s].workshop <= 50 && at[s].gun <= 80, `seed ${seed} side ${s}: ${JSON.stringify(at[s])}`);
  }
});

test('no slow start: the first two units that can fight are Jackals, and both sides strike with them before 3:00', async () => {
  const level = await loadLevelFromDisk(ROOT, 'valley_01');
  for (let seed = 1; seed <= 4; seed++) {
    const m = createMatch(level, buildNavGrid(level), { mode: 'duel', seed });
    const bots = [0, 1].map((s) => createBot(s, { seed: seed * 31 + s })), drivers = bots.map((b) => createBotDriver(b)), bought = [[], []], strike = [null, null];
    while (m.time < 180) {
      for (const d of drivers) d.step(m);
      stepMatch(m);
      for (const e of drainEvents(m)) if (e.type === 'queued') bought[e.side].push(e.kind);
      for (const b of bots) if ([...b.roles.values()].includes('strike')) strike[b.side] ??= m.time;
    }
    for (const s of [0, 1]) {
      assert.deepEqual(bought[s].slice(0, 2), ['light', 'light'], `seed ${seed} side ${s}: ${bought[s]}`);
      assert.ok(strike[s] !== null, `seed ${seed} side ${s}: no strike before 3:00`);
    }
  }
});

test('the places: the base stands close together behind its HQ, and as one turned half round for the other side', async () => {
  const m = staged({ money: 1e6 });
  m.money[1] = 1e6;
  const rel = [0, 1].map((side) => {
    const hq = hqOf(m, side), c = Math.cos(hq.heading), s = Math.sin(hq.heading), foe = baseOf(fixture, 1 - side);
    return ['workshop', 'tankWorks', 'plant', 'gunTurret'].map((kind) => {
      const front = kind === 'gunTurret', o = pickSite(m, side, kind, front ? 'front' : 'behind');
      assert.ok(o, `${kind} of side ${side}`);
      const b = giveBuilding(m, side, kind, o.x, o.z, o.dir), dx = b.x - hq.x, dz = b.z - hq.z;
      assert.ok(gapOf(b, hq) <= 35, `${kind}: ${gapOf(b, hq).toFixed(0)} m from the HQ`);
      const nearer = Math.hypot(b.x - foe.x, b.z - foe.z) < Math.hypot(hq.x - foe.x, hq.z - foe.z);
      assert.equal(nearer, front, `${kind}: only a turret stands before the HQ`);
      return [dx * c + dz * s, dz * c - dx * s];
    });
  });
  rel[0].forEach((a, i) => assert.ok(Math.hypot(a[0] - rel[1][i][0], a[1] - rel[1][i][1]) <= 6, `twin places: ${rel[0][i]} and ${rel[1][i]}`));
});

test('saving: the Tank Works comes by 3:30 from the income alone, with units bought meanwhile; then a Plant', () => {
  const m = staged({ money: 50000, time: 40 });
  giveWorkshop(m, 0);
  play(m, 170, () => !!live(m, 'tankWorks'));
  assert.ok(live(m, 'tankWorks'), `none by ${m.time.toFixed(0)} s, money ${m.money[0]}`);
  assert.ok(m.stats[0].bought >= 1, 'a unit was bought before it');
  play(m, 120, () => finishedOf(m, 0, 'plant'));
  assert.ok(finishedOf(m, 0, 'plant'), 'a Plant');
});

test('a paused building goes on, the one it misses most first; not while an enemy gun stands beside it', () => {
  const m = staged({ time: 100 });
  const turret = giveBuilding(m, 0, 'gunTurret', ...Object.values(beside(hqOf(m, 0), 30, 12))), ws = giveWorkshop(m, 0);
  turret.built = 0.5; ws.built = 0.5;
  assert.deepEqual(orders(m, 1).find((o) => o.type === 'continue'), { type: 'continue', structure: ws.id, why: 'continue' });
  const foe = createTank({ id: m.nextId++, side: 1, kind: 'light', x: ws.x + 30, z: ws.z });
  m.tanks.push(foe);
  const turretFar = orders(m, 2).filter((o) => o.type === 'continue');
  assert.ok(!turretFar.some((o) => o.structure === ws.id), 'no Mule is sent under its gun');
  m.tanks.splice(m.tanks.indexOf(foe), 1);
  play(m, 60, () => ws.built >= 1);
  assert.equal(ws.built, 1, 'finished once the way is free');
});

test('rebuilding: a fallen HQ, Workshop, Tank Works and Plant each stand again on another place, paid from the income', () => {
  for (const kind of ['hq', 'workshop', 'tankWorks', 'plant']) {
    const m = staged({ money: 30000, time: 400 });
    giveWorkshop(m, 0); giveTankWorks(m, 0);
    const p = pickSite(m, 0, 'plant', 'behind');
    giveBuilding(m, 0, 'plant', p.x, p.z, p.dir);
    giveMule(m, 0);
    const bot = createBotDriver(createBot(0, { seed: 1 }));
    play(m, 5, undefined, bot);
    const old = live(m, kind);
    if (kind === 'hq') killHq(m, 0); else fell(m, old);
    const from = m.time;
    play(m, 150, () => live(m, kind)?.built === 1, bot);
    const next = live(m, kind);
    assert.ok(next?.built === 1, `${kind}: none after ${(m.time - from).toFixed(0)} s, money ${m.money[0]}`);
    assert.ok(Math.hypot(next.x - old.x, next.z - old.z) > 6, `${kind}: beside its ruin`);
    console.log(`# ${kind} again after ${(m.time - from).toFixed(0)} s`);
  }
});

test('the last Mule: without one its price is kept back and it is bought first', () => {
  const m = staged({ money: 70000, time: 200, mule: false });
  giveWorkshop(m, 0);
  play(m, 25, () => m.tanks.some((t) => t.kind === 'salvage'));
  assert.ok(m.tanks.some((t) => t.kind === 'salvage'), `${JSON.stringify(m.stats[0].boughtBy)}`);
  assert.equal(m.stats[0].bought, 1, 'nothing before it');
});

test('a cut cable: mended, and the Workshop behind it works again', () => {
  const m = staged({ money: 1e5, time: 100 }), ws = giveWorkshop(m, 0);
  const { pieces } = m.cables[0];
  damagePiece(m, pieces[pieces.length >> 1], 1e3); // half way: the helper's cable runs from middle to middle
  assert.equal(powered(m, ws), false);
  play(m, 40, () => powered(m, ws));
  assert.equal(powered(m, ws), true);
});

test('a second way for the power: two near buildings are joined where one cut would switch something off, and the cut then switches nothing off', () => {
  const m = staged({ money: 2e5, time: 300 }), ws = giveWorkshop(m, 0), tw = giveTankWorks(m, 0);
  const p = pickSite(m, 0, 'plant', 'behind'), plant = giveBuilding(m, 0, 'plant', p.x, p.z, p.dir);
  const way = secondRoute(m, 0);
  assert.ok(way && way.a !== way.b, 'one that pays');
  const before = m.cables.length;
  play(m, 180, () => !secondRoute(m, 0));
  assert.ok(m.cables.length > before, 'laid');
  assert.equal(secondRoute(m, 0), null, 'nothing hangs on one cable any more');
  for (const c of m.cables.slice()) {
    if (c.b === null) continue;
    const piece = c.pieces[0], hp = piece.hp;
    damagePiece(m, piece, 1e3);
    assert.ok(powered(m, ws) && powered(m, tw), `cable ${c.id} cut: both still work (${JSON.stringify(networkOf(m, plant))})`);
    piece.hp = hp; m.cableRev++;
  }
});

test('its HQ is not placed where an enemy gun stands', () => {
  const m = createMatch(fixture, buildNavGrid(fixture), { mode: 'duel', seed: 1 });
  const free = hqSite(m, 0);
  const away = hqSite(m, 0, (s) => Math.hypot(s.x - free.x, s.z - free.z) < 30);
  assert.ok(away && Math.hypot(away.x - free.x, away.z - free.z) >= 30);
});

/** Side 1 with an HQ, a Workshop and a Plant, all seen by side 0, and as `more` says a Tank Works and a Badger before them; side 0 has five Jackals at `x`. */
function enemyBase({ more = true, x = 250 } = {}) {
  const m = staged({ time: 300, mule: false });
  giveWorkshop(m, 1);
  const p = pickSite(m, 1, 'plant', 'behind'), plant = giveBuilding(m, 1, 'plant', p.x, p.z, p.dir), out = { m, plant, ws: live(m, 'workshop', 1) };
  if (more) { giveTankWorks(m, 1); const g = pickSite(m, 1, 'gunTurret', 'front'); out.badger = giveBuilding(m, 1, 'gunTurret', g.x, g.z, g.dir); }
  for (const s of m.structures) s.seen = [true, true];
  for (let i = 0; i < 5; i++) m.tanks.push(createTank({ id: m.nextId++, side: 0, kind: 'light', x, z: 115 + 12 * i }));
  m.tanks.push(createTank({ id: m.nextId++, side: 1, kind: 'light', x: 440, z: 200 }));
  stepMatch(m); drainEvents(m);
  return out;
}

test('a Plant it has seen is the first goal of a strike when its fall switches something off, and only then', () => {
  const goals = ({ m }) => orders(m, 12).filter((o) => o.type === 'attack').map((o) => o.target);
  const full = enemyBase();
  assert.equal(goals(full)[0], full.plant.id, 'the Workshop, the Tank Works and a Badger hang on it: the HQ feeds only two');
  const small = enemyBase({ more: false });
  assert.ok(!goals(small).includes(small.plant.id), 'the HQ feeds the Workshop alone: the Plant is left standing');
  const hidden = enemyBase();
  hidden.plant.seen = [false, true];
  assert.ok(!goals(hidden).includes(hidden.plant.id), 'never seen: never named');
});

test('strikes do not all take the same road: some go round the middle to each side, some straight', () => {
  const sides = new Set();
  for (let seed = 1; seed <= 12; seed++) {
    const m = staged();
    for (const z of [132, 141, 150]) m.tanks.push(createTank({ id: m.nextId++, side: 0, kind: 'light', x: 120, z, heading: 0 }));
    const o = orders(m, 4, createBot(0, { seed })).find((k) => k.why === 'flank' || k.why === 'strike');
    assert.ok(o, `seed ${seed}: they go`);
    sides.add(o.why === 'strike' ? 'straight' : Math.sign(o.z - 141));
  }
  assert.deepEqual([...sides].sort(), [-1, 1, 'straight']);
});

test('money does not lie idle: where the model waits with more than 150K in hand, a Lynx or a Bison is bought', () => {
  const m = staged({ time: 500 });
  giveWorkshop(m, 0); giveTankWorks(m, 0); giveBuilding(m, 0, 'plant', hqOf(m, 0).x - 26, hqOf(m, 0).z);
  giveRepairBay(m, 0); // #242: the base is complete, so the money is not for a bay
  ['mortar', 'mortar', 'light', 'lynx', 'buggy', 'buggy', 'salvage', 'light', 'lynx'].forEach((kind, k) => m.tanks.push(createTank({ id: m.nextId++, side: 0, kind, x: 112 + 6 * k, z: 141, heading: 0 })));
  const bot = createBot(0, { seed: 1, heronRhino: false }); // #249: with the Rhino rule, from minute 8 this money is saved for the Tank Works upgrade and the Rhino (bot_heron_rhino.test.js)
  let bought = null;
  for (let i = 0; i < 30 * 30 && !bought; i++) { m.money[0] = 250000; m.time += SIM_DT; bought = bot.think(m).find((o) => o.type === 'buy' && (o.kind === 'lynx' || o.kind === 'heavy')) ?? null; }
  assert.ok(bought && m.time < 510, `${bought?.kind} after ${(m.time - 500).toFixed(0)} s`);
});

test('a Jackal at half health that holds near home goes for repair on its bay, and not while an enemy is near', () => {
  const at = (foe) => {
    const m = staged({ money: 1e6, time: 420 }); // past the raids: one alone holds
    giveWorkshop(m, 0); giveTankWorks(m, 0); giveBuilding(m, 0, 'plant', hqOf(m, 0).x - 26, hqOf(m, 0).z);
    giveRepairBay(m, 0); // #242: units are mended only on a repair bay
    const t = createTank({ id: m.nextId++, side: 0, kind: 'light', x: 130, z: 141, heading: 0 });
    t.hp = 0.5 * RULES.light.hp;
    m.tanks.push(t);
    if (foe) m.tanks.push(createTank({ id: m.nextId++, side: 1, kind: 'salvage', x: 150, z: 141, heading: 0 })); // a Mule: near, and it does not shoot
    let sent = false;
    play(m, 15, () => sent ||= !!t.repair);
    return sent;
  };
  assert.ok(at(false), 'sent for repair');
  assert.ok(!at(true), 'not with an enemy beside it');
});

test('on a strike the Beetle shells the building the strike goes for, out of reach of the HQ\'s launcher', () => {
  const m = staged();
  const foe = hqOf(m, 1);
  foe.seen[0] = true;
  for (const [kind, x, z] of [['mortar', 250, 141], ['light', 330, 150], ['light', 330, 132], ['light', 326, 141]]) m.tanks.push(createTank({ id: m.nextId++, side: 0, kind, x, z, heading: 0 }));
  const beetle = m.tanks.find((t) => t.kind === 'mortar');
  let nearest = Infinity, hit = false;
  play(m, 60, () => { nearest = Math.min(nearest, Math.hypot(beetle.x - foe.x, beetle.z - foe.z)); hit ||= beetle.hp < RULES.mortar.hp; return false; }, createBotDriver(createBot(0, { seed: 3 })));
  assert.ok(nearest >= 45 && nearest <= 62, `the Beetle came to ${nearest.toFixed(0)} m from the enemy HQ`);
  assert.ok(!hit, 'and was never hit there');
});

test('a Badger in the way that hangs on one cable in sight: the Jackals cut the cable, and it falls silent', () => {
  const at = enemyBase();
  const { m, badger } = at;
  for (const t of m.tanks) if (t.side === 0) { t.x = badger.x - 36; t.z = badger.z + (t.z - 139) / 2; }
  for (let i = 0; i < 20; i++) { stepMatch(m); drainEvents(m); } // what a side has seen is looked at twice a second
  const piece = weakCable(m, 0, badger);
  assert.ok(piece, 'the piece that ends at it is in sight');
  badger.hp = 1e6; // it lasts: what stops it is the cable
  at.plant.seen = [false, true];
  assert.ok(powered(m, badger));
  play(m, 40, () => !powered(m, badger));
  assert.equal(powered(m, badger), false, 'cut');
  assert.equal(weakCable(m, 0, badger), null, 'nothing more to cut');
  for (const t of m.tanks) if (t.side === 0) t.x = 150; // out of its sight
  m.structures = m.structures.filter((s) => s.side !== 0);
  badger.powered = true; piece.hp = 120;
  assert.equal(weakCable(m, 0, badger), null, 'a cable it does not see now is no goal');
});
