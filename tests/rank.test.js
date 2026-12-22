// Issue #169 (part of #159): experience ranks. A unit counts the value it destroyed (last hit; splash and Scorpion rockets too),
// reaches rank 1 / 2 / 3 at RULES.rank.at x its own price, and per rank hits RULES.rank.hit times as often and reloads RULES.rank.reload
// times as long. #170 set hit 1.1 and reload 0.92, and the HQ counts rank.hqValue 300K (it was 1M: an HQ kill gave rank 3 at once).
import './helpers/old_opening.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNavGrid } from '../src/world/navgrid.js';
import { createTank } from '../src/sim/drive.js';
import { drainEvents, stepMatch } from '../src/sim/match.js';
import { RULES } from '../src/sim/rules.js';
import { fireShell, hitChance } from '../src/sim/combat.js';
import { creditKill, rankFor, valueOf } from '../src/sim/rank.js';
import { STRUCTURE_ID } from '../src/sim/structures.js';
import { applyDiff, validateDiff } from '../src/sim/rules_diff.js';
import { eventVisibleTo } from '../src/sim/vision.js';
import { decodeTank, encodeFull, decodeFull } from '../src/net/protocol.js';
import { fixtureLevel } from '../tools/level_fixture.js';
import { hqMatch, hqOf } from './helpers/hq.js';

const level = fixtureLevel();
function setup(seed = 1) {
  const m = hqMatch(level, buildNavGrid(level), { mode: 'sandbox', seed });
  const h = hqOf(m, 0);
  const at = (dx, dz) => ({ x: h.x + dx, z: h.z + dz });
  const add = (side, kind, dx, dz = 0) => { const t = createTank({ id: m.nextId++, side, kind, ...at(dx, dz), heading: 0 }); m.tanks.push(t); return t; };
  m.tanks = [];
  return { m, add };
}
/** A shell from `shooter` that lands in the next step: a direct hit on `target`, or (target null) a blast at `to`. */
function shell(m, shooter, { target = null, to, damage = 1000, splash = 0, arty = false }) {
  const s = { id: m.nextId++, from: { x: shooter.x, y: 5, z: shooter.z }, to: { x: to.x, y: 5, z: to.z }, t0: m.time, flight: 0, hit: target !== null, shooter: shooter.id, target: target?.id ?? null,
    damage, crater: 1, arc: 0, splash, splashShare: 1, buildingShare: 1, weapon: null, friendly: 0, side: shooter.side, ...(arty && { arty: true }) };
  m.shells.push(s);
}
function withRank(fields, f) {
  const old = JSON.parse(JSON.stringify(RULES.rank));
  Object.assign(RULES.rank, fields);
  try { f(); } finally { Object.assign(RULES.rank, old); }
}

test('the values of #170: ranks at 1x, 2x and 4x the own price; hit x 1.1 and reload x 0.92 per rank; the HQ counts 300K', () => {
  assert.deepEqual(RULES.rank, { at: { 1: 1, 2: 2, 3: 4 }, hqValue: 300000, hit: 1.1, reload: 0.92 });
  const p = RULES.cost.light;
  assert.deepEqual([0, p - 1, p, 2 * p - 1, 2 * p, 4 * p - 1, 4 * p, 100 * p].map((v) => rankFor('light', v)), [0, 0, 1, 1, 2, 2, 3, 3]);
  assert.equal(rankFor('heavy', RULES.cost.light * 2), 0, 'thresholds are times the unit\'s own price');
  assert.equal(valueOf({ id: 5, kind: 'heavy' }), RULES.cost.heavy);
  assert.equal(valueOf({ id: STRUCTURE_ID, kind: 'extWheeled' }), RULES.structure.extWheeled.cost);
  assert.equal(valueOf({ id: STRUCTURE_ID, kind: 'hq' }), RULES.rank.hqValue);
});

test('a direct hit\'s last shot credits its shooter: value counted, rank 1 with a \'rank\' event, kept on the tank', () => {
  const { m, add } = setup();
  const buggy = add(0, 'buggy', 200), light = add(1, 'light', 200, 150);
  light.hp = 5;
  shell(m, buggy, { target: light, to: light });
  stepMatch(m);
  const ev = drainEvents(m);
  assert.ok(ev.some((e) => e.type === 'destroyed' && e.id === light.id && e.by === buggy.id));
  assert.equal(buggy.killValue, RULES.cost.light);
  assert.equal(buggy.rank, 1, 'a Jackal (100K) is more than a Buggy\'s price (60K)');
  assert.deepEqual(ev.find((e) => e.type === 'rank'), { type: 'rank', id: buggy.id, side: 0, kind: 'buggy', serial: 0, rank: 1 });
  assert.equal(ev.find((e) => e.type === 'exploded' && e.id === light.id)?.rank, undefined, 'its explosion carries no rank (no wreck since #294)');
});

test('a shared kill: only the shooter of the last hit gets the value', () => {
  const { m, add } = setup();
  const a = add(0, 'light', 200), b = add(0, 'buggy', 210), foe = add(1, 'light', 200, 150);
  shell(m, a, { target: foe, to: foe, damage: RULES.light.hp - 1 });
  stepMatch(m);
  assert.equal(foe.hp, 1);
  shell(m, b, { target: foe, to: foe, damage: 4 });
  stepMatch(m);
  assert.ok(!m.tanks.includes(foe));
  assert.deepEqual([a.killValue, b.killValue], [0, RULES.cost.light]);
});

test('a mutual kill: a shooter that dies in the same step still gets the credit (no rank event)', () => {
  const { m, add } = setup();
  const a = add(0, 'buggy', 200), b = add(1, 'light', 200, 150);
  a.hp = b.hp = 1;
  shell(m, a, { target: b, to: b });
  shell(m, b, { target: a, to: a });
  stepMatch(m);
  const ev = drainEvents(m);
  assert.ok(!m.tanks.includes(a) && !m.tanks.includes(b), 'both died');
  assert.equal(a.killValue, RULES.cost.light);
  assert.equal(b.killValue, RULES.cost.buggy);
  assert.equal(ev.filter((e) => e.type === 'rank').length, 0, 'no rank-up news for a dead unit');
});

test('a building still being built credits its cost x the share built', () => {
  const { m, add } = setup();
  const t = add(0, 'heavy', 200);
  creditKill(m, t.id, { id: STRUCTURE_ID + 5, side: 1, kind: 'extWheeled', built: 0.25 });
  assert.equal(t.killValue, RULES.structure.extWheeled.cost * 0.25);
  creditKill(m, t.id, { id: STRUCTURE_ID + 6, side: 1, kind: 'gunTurret', built: 1 });
  assert.equal(t.killValue, RULES.structure.extWheeled.cost * 0.25 + RULES.structure.gunTurret.cost);
});

test('splash kills (a Beetle shell, a Scorpion rocket) credit the shooter; several in one blast add up', () => {
  for (const [kind, arty] of [['mortar', false], ['artillery', true]]) {
    const { m, add } = setup();
    const gun = add(0, kind, 200), a = add(1, 'light', 200, 150), b = add(1, 'lynx', 203, 150);
    a.hp = b.hp = 3;
    shell(m, gun, { to: { x: a.x + 1.5, z: a.z }, damage: 100, splash: 5, arty });
    stepMatch(m);
    assert.equal(gun.killValue, RULES.cost.light + RULES.cost.lynx, kind);
    assert.equal(gun.rank, rankFor(kind, RULES.cost.light + RULES.cost.lynx), kind);
  }
});

test('no credit for a turret, the HQ launcher, a dead shooter or a friendly kill; buildings count at their cost', () => {
  const { m, add } = setup();
  const own = add(0, 'light', 200), mate = add(0, 'buggy', 210), foe = add(1, 'heavy', 200, 150);
  creditKill(m, STRUCTURE_ID + 1, foe);
  creditKill(m, -1, foe);
  creditKill(m, own.id, mate);
  assert.equal(own.killValue, 0);
  creditKill(m, own.id, { id: STRUCTURE_ID + 3, side: 1, kind: 'gunTurret' });
  assert.equal(own.killValue, RULES.structure.gunTurret.cost);
  assert.equal(own.rank, 1);
  m.tanks = m.tanks.filter((k) => k !== own);
  creditKill(m, own.id, foe);
  assert.equal(own.killValue, RULES.structure.gunTurret.cost, 'a shooter dead before this step (gone from the list) gets nothing');
  m.tanks.push(own);
  creditKill(m, foe.id, { id: STRUCTURE_ID, side: 0, kind: 'hq' });
  assert.equal(foe.killValue, RULES.rank.hqValue, 'the HQ at rank.hqValue');
  assert.equal(foe.rank, 1, 'a Bison that downs an HQ (300K, #170) reaches rank 1, not rank 3 at once');
  const ev = drainEvents(m).filter((e) => e.type === 'rank');
  assert.deepEqual(ev.map((e) => [e.id, e.rank]), [[own.id, 1], [foe.id, 1]]);
  assert.ok(eventVisibleTo(m, 0, ev[0]) && !eventVisibleTo(m, 1, ev[0]), 'a rank-up is news for its own side only');
});

test('bonuses: hit chance x hit^rank and reload x reload^rank; rank 0 and turrets unchanged', () => {
  const { m, add } = setup();
  const t = add(0, 'light', 200), o = add(1, 'light', 220);
  const base = hitChance(m, t, o), turret = { id: STRUCTURE_ID, side: 1, kind: 'gunTurret', x: o.x, z: o.z, speed: 0 }, tBase = hitChance(m, turret, t, 45);
  t.rank = 0;
  withRank({ hit: 1.1, reload: 0.92 }, () => {
    assert.equal(hitChance(m, t, o), base, 'rank 0');
    t.rank = 2;
    assert.ok(Math.abs(hitChance(m, t, o) - Math.min(1, base * 1.21)) < 1e-12);
    assert.equal(hitChance(m, turret, t, 45), tBase, 'a turret has no rank');
  });
  // The reload: the same seeded shot at rank 0 and rank 3.
  const reloadAt = (rank) => {
    const s = setup(9); const a = s.add(0, 'light', 200), b = s.add(1, 'light', 220);
    a.rank = rank;
    fireShell(s.m, a, b);
    return a.reload;
  };
  const r0 = reloadAt(0);
  withRank({ reload: 1 }, () => assert.equal(reloadAt(3), reloadAt(0), 'factor 1: a rank changes nothing'));
  withRank({ reload: 0.92 }, () => assert.ok(Math.abs(reloadAt(3) - r0 * 0.92 ** 3) < 1e-12));
});

test('rank leaves work in a published rules diff, within their limits', () => {
  const defaults = JSON.parse(JSON.stringify(RULES)), rules = JSON.parse(JSON.stringify(RULES));
  const diff = { rank: { at: { 1: 1.5, 3: 6 }, hit: 1.2, reload: 0.9 } };
  assert.deepEqual(validateDiff(diff, defaults), { diff });
  assert.equal(applyDiff(rules, defaults, diff), 4);
  assert.deepEqual(rules.rank, { at: { 1: 1.5, 2: 2, 3: 6 }, hqValue: 300000, hit: 1.2, reload: 0.9 });
  for (const bad of [{ hit: 0 }, { hit: 5 }, { reload: 0 }, { at: { 2: 0 } }]) assert.ok(validateDiff({ rank: bad }, defaults).error, JSON.stringify(bad));
  // Applied to the live RULES, the hit chance follows it.
  const { m, add } = setup();
  const t = add(0, 'light', 200), o = add(1, 'light', 220);
  t.rank = 1;
  const before = hitChance(m, t, o);
  withRank({}, () => { applyDiff(RULES, defaults, { rank: { hit: 1.2 } }); assert.ok(hitChance(m, t, o) > before); });
});

test('the rank goes on the wire for own and seen enemy units only', () => {
  const { m, add } = setup();
  const t = add(0, 'light', 200), near = add(1, 'light', 230), far = add(1, 'heavy', -400, 0);
  t.rank = 2; near.rank = 1; far.rank = 3;
  const full = decodeFull(JSON.parse(JSON.stringify(encodeFull(m, 0))));
  const got = Object.fromEntries(full.tanks.map((u) => [u.id, u.rank]));
  assert.equal(got[t.id], 2);
  assert.equal(got[near.id], 1);
  assert.equal(got[far.id], undefined, 'a hidden unit is not sent at all');
  assert.equal(decodeTank([1, 0, 'light', 0, 0, 0, 0, 1, 0, null, 0, 0, 0, 0, 0, 12]).rank, 0, 'an older tuple without it: 0');
});

test('deterministic: the same seeded fight gives the same ranks', () => {
  const run = () => {
    const { m, add } = setup(3);
    const a = add(0, 'buggy', 200), b = add(1, 'light', 215);
    b.hp = 12;
    const ev = [];
    for (let i = 0; i < 30 * 30 && m.tanks.includes(b); i++) { stepMatch(m); ev.push(...drainEvents(m).filter((e) => e.type === 'rank' || e.type === 'destroyed')); }
    return JSON.stringify([ev, a.killValue, a.rank]);
  };
  const first = run();
  assert.equal(run(), first);
  assert.match(first, /"rank"/, 'the fight ends in a rank-up');
});
