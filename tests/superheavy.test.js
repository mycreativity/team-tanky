// Issue #433: the Bear (unit id superheavy; wiki Spec-2026-12-23-bear-design): the largest tank, with a small gun on its roof that aims and fires by itself (src/sim/roof_gun.js).
import './helpers/old_opening.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNavGrid } from '../src/world/navgrid.js';
import { RULES, maxOf } from '../src/sim/rules.js';
import { KINDS, UNIT_KINDS, digs, needsOf, roofOf, weaponOf } from '../src/sim/kinds.js';
import { createTank } from '../src/sim/drive.js';
import { createMatch, drainEvents, orderBuild, orderBuy, orderMove, stepMatch } from '../src/sim/match.js';
import { hasGun, matchBusy, orderAttack } from '../src/sim/combat.js';
import { addStructure, finishedOf, footprint, hqOf as hqAt } from '../src/sim/structures.js';
import { checkDiff } from '../src/sim/rules_diff.js';
import { maskEvent, seesTank } from '../src/sim/vision.js';
import { encodeSnap, decodeSnap } from '../src/net/protocol.js';
import { createBearBrain, bearBuy, bearNeeds, bearSaves, bearSaw, ANSWER, ESCORT, FROM, START } from '../src/sim/bot_bear.js';
import { fights } from '../src/sim/bot_macro.js';
import { createBot, createBotDriver } from '../src/sim/bot.js';
import { fixtureLevel } from '../tools/level_fixture.js';
import { hqMatch, hqOf } from './helpers/hq.js';

const level = fixtureLevel({ shape: (x, z, h) => Math.max(h, 1.5) }), nav = buildNavGrid(level), R = RULES.superheavy, G = RULES.roofGun;

/** A Bear of side 0 at (100, 100) facing +x and enemies [{kind, x, z}] of side 1 that hold their fire and do not die; the HQs far away. */
function field(enemies = []) {
  const m = hqMatch(level, nav, { mode: 'sandbox', seed: 5, scrap: false });
  hqOf(m, 0).x = hqOf(m, 0).z = -1000; hqOf(m, 1).x = hqOf(m, 1).z = -2000;
  const a = createTank({ id: 500, side: 0, kind: 'superheavy', x: 100, z: 100 });
  const foes = enemies.map((e, i) => Object.assign(createTank({ id: 501 + i, side: 1, kind: e.kind, x: e.x, z: e.z, heading: Math.PI }), { reload: 1e9, hp: 1e6 }));
  for (const f of foes) if (f.roofGun) f.roofGun.reload = 1e9;
  m.tanks = [a, ...foes];
  drainEvents(m);
  return { m, a, foes };
}
function run(m, s) {
  const out = [], end = m.time + s;
  while (m.time < end) { stepMatch(m); out.push(...drainEvents(m).map((e) => ({ ...e, at: m.time }))); }
  return out;
}
const shots = (ev, roof) => ev.filter((e) => e.type === 'shot' && e.id === 500 && !!e.roof === roof);

test('the Bear: a heavy unit of the tracked extension, one a side, and its roof gun is no unit', () => {
  const K = KINDS.superheavy;
  assert.deepEqual([K.level, K.armour, K.weapon, K.buyAt, K.code, K.needs], ['heavy', 'heavy', 'ap', 'extTracked', 21, 'plant']);
  assert.deepEqual([RULES.cost.superheavy, RULES.buildTime.superheavy, R.hp, R.speedFactor, R.range, G.range, G.salvo, G.damage], [400000, 30, 560, 0.6, 50, 35, 4, 5]);
  assert.equal(maxOf('superheavy'), 1);
  assert.ok(!UNIT_KINDS.includes('roofGun'));
  assert.equal(weaponOf('roofGun'), 'auto');
  assert.deepEqual(UNIT_KINDS.filter((k) => roofOf(k) || needsOf(k)), ['superheavy']);
  for (const k of UNIT_KINDS) if (k !== 'superheavy') { assert.ok(RULES.cost[k] <= RULES.cost.artillery); assert.ok(R.hp > RULES[k].hp && R.speedFactor < RULES[k].speedFactor, k); }
  assert.deepEqual(checkDiff({ superheavy: { max: 2, hp: 500 }, roofGun: { range: 40 } }, RULES).problems, []);
});

test('two targets at once: the large gun takes the heavy one, the roof gun the light one, and a roof shell is an autocannon shell of its own damage', () => {
  const { m, a } = field([{ kind: 'heavy', x: 130, z: 112 }, { kind: 'buggy', x: 125, z: 80 }]), ev = [], shells = [];
  while (m.time < 8) { stepMatch(m); for (const s of m.shells) if (s.shooter === 500 && !shells.includes(s)) shells.push(s); ev.push(...drainEvents(m)); }
  const large = shots(ev, false), small = shots(ev, true);
  assert.ok(large.length >= 2 && large.every((e) => e.target === 501), 'the Bison, though the Hare is nearer');
  assert.ok(small.length >= 8 && small.every((e) => e.target === 502));
  assert.ok(Math.abs(a.roofGun.turret - a.turret) > 0.5, 'each points its own way');
  const kinds = [...new Set(shells.map((s) => `${s.weapon} ${s.damage}`))].sort();
  assert.deepEqual(kinds, [`ap ${R.damage}`, `auto ${G.damage}`]);
});

test('its shots come in bursts of four, from the roof, and it leaves buildings alone', () => {
  const { m } = field([{ kind: 'buggy', x: 125, z: 100 }]), small = shots(run(m, 5), true);
  assert.ok(small[4].at - small[3].at > 1 && small[3].at - small[0].at < 0.6, 'four, then the reload');
  assert.ok(small[0].y > 1.5 + R.muzzleHeight, 'above the large gun');
  const alone = field();
  hqOf(alone.m, 1).x = 130; hqOf(alone.m, 1).z = 100; hqOf(alone.m, 1).seen = [true, true];
  orderAttack(alone.m, 0, [500], hqOf(alone.m, 1).id);
  const ev = run(alone.m, 8);
  assert.ok(shots(ev, false).length > 0);
  assert.equal(shots(ev, true).length, 0);
});

test('it keeps firing at light units while the Bear drives, and an order moves only the large gun', () => {
  const { m, a } = field([{ kind: 'lynx', x: 118, z: 118 }, { kind: 'buggy', x: 122, z: 84 }]);
  orderAttack(m, 0, [500], 501);
  let ev = run(m, 5);
  assert.ok(shots(ev, false).every((e) => e.target === 501) && shots(ev, true).every((e) => e.target === 502));
  assert.ok(orderMove(m, 0, [500], 125, 100).ok);
  run(m, 1); ev = run(m, 2);
  assert.ok(a.speed > 0 && shots(ev, true).length > 0);
});

test('it keeps its target during a burst; a lighter one takes over after it', () => {
  const { m, a, foes } = field([{ kind: 'heavy', x: 125, z: 100 }]);
  while (!a.roofGun.burst) stepMatch(m);
  m.tanks.push(Object.assign(createTank({ id: 502, side: 1, kind: 'buggy', x: 122, z: 104, heading: Math.PI }), { reload: 1e9, hp: 1e6 }));
  const seen = [];
  for (let i = 0; i < 60; i++) { const burst = !!a.roofGun.burst; stepMatch(m); seen.push([burst, a.roofGun.target]); }
  assert.ok(seen.filter(([b], i) => b && seen.slice(0, i).every(([q]) => q)).every(([, id]) => id === foes[0].id), 'the first burst goes on');
  assert.equal(a.roofGun.target, 502);
});

test('at rest it lies along the turret and the match may sleep', () => {
  const { m, a, foes } = field([{ kind: 'buggy', x: 100, z: 125 }]);
  run(m, 2);
  assert.ok(matchBusy(m));
  foes[0].hp = 0;
  run(m, 8);
  assert.equal(a.roofGun.turret, a.turret);
  assert.equal(matchBusy(m), false);
});

test('it can be had only with a Plant standing, and one at a time', () => {
  const m = createMatch(level, buildNavGrid(level), { mode: 'duel', seed: 4 }), hq = hqAt(m, 0);
  const build = (kind, r) => {
    let ok = false;
    for (let dir = 0; dir < 4 && !ok; dir++) for (const [dx, dz] of [[r, 0], [-r, 0], [0, r], [0, -r]]) { m.money[0] = 2e6; ok = orderBuild(m, 0, kind, hq.x + dx, hq.z + dz, dir).ok; if (ok) break; }
    assert.ok(ok, kind);
    while (!finishedOf(m, 0, kind)) { stepMatch(m); drainEvents(m); }
  };
  m.money[0] = 2e6;
  assert.equal(orderBuy(m, 0, 'superheavy').reason, 'locked');
  build('extTracked', 14);
  assert.equal(orderBuy(m, 0, 'superheavy').reason, 'needs');
  // The computer: it saves, asks for a Plant, then buys one.
  const s = createBearBrain(), ask = (o) => bearSaves(s, m, 0, { others: ESCORT, foes: 2, calm: true, money: START, now: FROM, ...o });
  for (const o of [{ others: ESCORT - 1 }, { foes: ESCORT + 5 }, { calm: false }, { money: START - 1 }, { now: FROM - 1 }]) assert.equal(ask(o), false, JSON.stringify(o));
  assert.ok(ask() && ask({ money: 0 }), 'once it saves it goes on');
  assert.equal(bearNeeds(s, m, 0), 'plant');
  assert.equal(bearBuy(s, m, 0, 2e6, FROM), null);
  build('plant', 26);
  assert.equal(bearNeeds(s, m, 0), null);
  assert.deepEqual(bearBuy(s, m, 0, 2e6, FROM), { type: 'buy', kind: 'superheavy', why: 'bear' });
  assert.ok(orderBuy(m, 0, 'superheavy').ok);
  assert.equal(orderBuy(m, 0, 'superheavy').reason, 'max');
  assert.equal(ask(), false, 'it has one');
  const max = R.max;
  try { R.max = 2; assert.ok(ask(), 'the maximum of /admin counts'); } finally { R.max = max; }
});

test('the computer answers an enemy Bear it saw with what outranges it', () => {
  const m = createMatch(level, buildNavGrid(level), { mode: 'duel', seed: 4 }), hq = hqAt(m, 0), s = createBearBrain();
  m.money[0] = 2e6;
  for (const [dx, dz] of [[14, 0], [-14, 0], [0, 14], [0, -14]]) if (orderBuild(m, 0, 'extWheeled', hq.x + dx, hq.z + dz, 0).ok) break;
  while (!finishedOf(m, 0, 'extWheeled')) { stepMatch(m); drainEvents(m); }
  assert.equal(bearBuy(s, m, 0, 2e6, 10), null);
  bearSaw(s, [{ kind: 'superheavy' }], 10);
  assert.deepEqual(bearBuy(s, m, 0, 2e6, 12), { type: 'buy', kind: 'mortar', why: 'bear-answer' });
  for (let i = 0; i < ANSWER; i++) m.tanks.push(createTank({ id: 900 + i, side: 0, kind: 'mortar', x: hq.x + 30, z: hq.z }));
  assert.equal(bearBuy(s, m, 0, 2e6, 12), null, 'enough of them');
});

test('on the wire: the roof gun\'s angle only while it points another way, its shots marked, and a hidden Bear not told', () => {
  const { m, a } = field([{ kind: 'buggy', x: 100, z: 125 }]);
  const snap = () => decodeSnap(JSON.parse(JSON.stringify(encodeSnap(m, [], 0, 0)))), raw = () => JSON.parse(JSON.stringify(encodeSnap(m, [], 0, 0)));
  assert.equal(raw().roofs, undefined);
  assert.equal(snap().tanks.find((t) => t.id === 500).roofTurret, a.turret);
  for (let i = 0; i < 40; i++) stepMatch(m);
  assert.equal(raw().roofs.length, 1);
  assert.ok(Math.abs(snap().tanks.find((t) => t.id === 500).roofTurret - a.roofGun.turret) < 0.002);
  const e = { type: 'shot', id: 500, shell: 1, x: 100, y: 5, z: 100, to: { x: 1, y: 1, z: 1 }, flight: 1, arc: 0, roof: true, target: 501 };
  a.x = a.z = -900; a.revealUntil = undefined; // out of side 1's sight, its last shot long ago
  const told = maskEvent(m, 1, { ...e, x: -900, z: -900 });
  assert.deepEqual([told.id, told.roof], [undefined, undefined]);
});

test('on flat open ground the Bear never fires at a unit of ordinary stealth that its side does not see: it sees as far as it fires', () => {
  const flat = fixtureLevel({ shape: () => 2 }), flatNav = buildNavGrid(flat), kinds = UNIT_KINDS.filter((k) => RULES[k]?.stealth === 1 && RULES[k].hp && !RULES[k].hiddenStealth); // a set-up Viper hides: not ordinary
  for (const kind of kinds) for (const d of [34, 44, 46, 48, 49.9, 50.1, 55]) {
    const m = hqMatch(flat, flatNav, { mode: 'sandbox', seed: 5, scrap: false });
    for (const side of [0, 1]) hqOf(m, side).x = hqOf(m, side).z = -1000 * (side + 1);
    const a = createTank({ id: 500, side: 0, kind: 'superheavy', x: 100, z: 100 }), f = Object.assign(createTank({ id: 501, side: 1, kind, x: 100 + d, z: 100, heading: Math.PI }), { reload: 1e9, hp: 1e6 });
    if (f.roofGun) f.roofGun.reload = 1e9;
    m.tanks = [a, f];
    let fired = 0;
    while (m.time < 8) { stepMatch(m); for (const e of drainEvents(m)) if (e.type === 'shot' && e.id === 500) { fired++; assert.ok(seesTank(m, 0, m.tanks[1]), `a ${kind} at ${d} m is shot at unseen`); } }
    if (d < R.range && !KINDS[kind].air) assert.ok(fired, `a ${kind} at ${d} m is shot at`);
  }
});

// A loadout that cannot make four escorts left the computer without a Bear and with millions in the bank.
for (const loadout of [['buggy', 'superheavy'], ['superheavy'], ['mortar', 'superheavy'], ['breaker', 'superheavy'], ['airdefence', 'superheavy']]) {
  test(`the computer with ${loadout.join(' and ')} builds its Bear instead of hoarding`, () => {
    const open = fixtureLevel({ shape: () => 2 }), m = createMatch(open, buildNavGrid(open), { mode: 'duel', seed: 1, loadouts: [loadout, ['light']] }), bot = createBotDriver(createBot(0, { seed: 31 }));
    let bear = null;
    hqAt(m, 1).hp = 1e9; // nobody plays side 1: without this its Hares win before the Bear is due (#501)
    while (!m.result && m.time < FROM + 90 && bear === null) {
      bot.step(m); stepMatch(m);
      if (drainEvents(m).some((e) => e.type === 'built' && e.kind === 'superheavy')) bear = m.time;
    }
    assert.ok(bear !== null, `no Bear after ${Math.round(m.time)} s, ${Math.round(m.money[0] / 1000)}K unspent`);
  });
}

test('the Scorpion is no fighting unit of the computer: it fires by its own rules', () => {
  assert.equal(fights('artillery'), false);
  for (const k of UNIT_KINDS) if (RULES[k]?.range !== undefined) assert.equal(fights(k), hasGun(k) && !['buggy', 'mortar', 'howitzer', 'atgm'].includes(k) && !digs(k), k);
});

test('with one place left under the unit cap the computer does not save for a Bear it cannot put there', () => {
  const { m } = field();
  m.loadouts = [['mortar', 'superheavy'], null];
  for (const [i, kind] of ['extTracked', 'plant'].entries()) { const h = hqAt(m, 0), b = addStructure(m, 0, kind, footprint(m.level, kind, 100 + i * 30, 160, 0), { cost: 0, buildTime: 1 }); b.built = 1; assert.ok(h); }
  m.tanks = Array.from({ length: RULES.unitCap - 1 }, (_, i) => createTank({ id: 600 + i, side: 0, kind: 'mortar', x: 40 + i * 8, z: 100 }));
  assert.equal(bearSaves(createBearBrain(), m, 0, { others: 0, foes: 0, calm: true, money: 2e6, now: FROM }), false);
  m.tanks.pop();
  assert.equal(bearSaves(createBearBrain(), m, 0, { others: 0, foes: 0, calm: true, money: 2e6, now: FROM }), true);
});
