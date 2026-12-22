// The HQ as an attackable target and its launcher (src/sim/hq.js, hq_defence.js, combat.js, sight.js, result.js, protocol.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNavGrid } from '../src/world/navgrid.js';
import { RULES, damageFactor } from '../src/sim/rules.js';
import { createTank } from '../src/sim/drive.js';
import { drainEvents, stepMatch } from '../src/sim/match.js';
import { orderAttack, arcLength, shellAt } from '../src/sim/combat.js';
import { hqGap, targetOf } from '../src/sim/hq.js';
import { STRUCTURE_ID, damageStructure, hqState } from '../src/sim/structures.js';
import { duelResult } from '../src/sim/result.js';
import { createStats, tallyStep } from '../src/sim/stats.js';
import { decodeFull, decodeSnap, encodeFull, encodeSnap } from '../src/net/protocol.js';
import { fixtureLevel } from '../tools/level_fixture.js';
import { giveHq, hqMatch, hqOf, killHq } from './helpers/hq.js';

/** A match on `level` with only the `specs` tanks ({side, kind, x, z}), the HQs 30 m behind the start points. */
function matchWith(level, specs, mode = 'sandbox') {
  const m = hqMatch(level, buildNavGrid(level), { mode, seed: 1, back: 30 });
  m.tanks = specs.map((s) => createTank({ id: m.nextId++, ...s }));
  return m;
}

/** Steps `n` times, collecting the events. */
function run(m, n) {
  const ev = [];
  for (let i = 0; i < n; i++) { stepMatch(m); ev.push(...drainEvents(m)); }
  return ev;
}

const light = RULES.light.range;

test('orderAttack on the enemy HQ is ok, on the own HQ or a dead HQ is invalid', () => {
  const m = matchWith(fixtureLevel(), [{ side: 0, kind: 'light', x: 200, z: 141 }]);
  const id = m.tanks[0].id;
  const own = hqOf(m, 0).id, foe = hqOf(m, 1);
  assert.deepEqual(orderAttack(m, 0, [id], own), { ok: false, reason: 'invalid' });
  assert.deepEqual(orderAttack(m, 0, [id], foe.id), { ok: false, reason: 'invalid' }, 'never seen: it cannot be a target');
  foe.seen[0] = true;
  assert.deepEqual(orderAttack(m, 0, [id], foe.id), { ok: true });
  assert.equal(m.tanks[0].target, foe.id);
  killHq(m, 1);
  assert.equal(targetOf(m, foe.id), null);
  assert.deepEqual(orderAttack(m, 0, [id], foe.id), { ok: false, reason: 'invalid' });
});

test('a light tank in range and sight of the HQ shoots it: hp falls by RULES.light.damage per shell and every shell hits', () => {
  {
    const level = fixtureLevel();
    const m = matchWith(level, [{ side: 0, kind: 'light', x: 0, z: 0 }]);
    const hq = hqOf(m, 1);
    const t = m.tanks[0];
    hq.reload = Infinity; // its own launcher stays quiet here
    t.x = t.prevX = hq.x - hq.length / 2 - 20; t.z = t.prevZ = hq.z;
    hq.seen[0] = true;
    assert.deepEqual(orderAttack(m, 0, [t.id], hq.id), { ok: true });
    const ev = run(m, 600);
    const hits = ev.filter((e) => e.type === 'hit' && e.id === hq.id);
    const shots = ev.filter((e) => e.type === 'shot');
    assert.ok(hits.length >= 5);
    assert.equal(ev.filter((e) => e.type === 'miss').length, 0);
    assert.equal(hq.hp, RULES.structure.hq.hp - hits.length * RULES.light.damage);
    assert.ok(shots.length - hits.length <= 1, 'only a shell still in the air is not a hit');
    assert.deepEqual(hits[0], { type: 'hit', id: hq.id, side: 1, kind: 'hq', shell: hits[0].shell, x: hits[0].x, y: hits[0].y, z: hits[0].z, damage: RULES.light.damage, hp: RULES.structure.hq.hp - RULES.light.damage, blast: RULES.light.splash }); // AP on a building x 1 (#170); the hit's blast is its splash radius (#170: 0.5 m)
  }
});

test('range counts to the footprint, not the centre', () => {
  const m = matchWith(fixtureLevel(), [{ side: 0, kind: 'light', x: 0, z: 0 }]);
  const hq = hqOf(m, 1), t = m.tanks[0];
  t.x = t.prevX = hq.x - hq.length / 2 - (light - 1); t.z = t.prevZ = hq.z;
  assert.ok(Math.hypot(hq.x - t.x, hq.z - t.z) > light + 4);
  assert.ok(hqGap(hq, t.x, t.z) < light);
  orderAttack(m, 0, [t.id], hq.id);
  const ev = run(m, 300);
  assert.ok(ev.some((e) => e.type === 'shot'));
  assert.ok(hq.hp < RULES.structure.hq.hp);
});

test('a tank without line of sight to the HQ (a cliff between) chases until it sees it and then fires', () => {
  const level = fixtureLevel({ cliffs: [{ x0: 345, z0: 40, x1: 352, z1: 170 }] });
  const m = matchWith(level, [{ side: 0, kind: 'light', x: 330, z: 141 }]);
  const hq = hqOf(m, 1), t = m.tanks[0];
  hq.seen[0] = true;
  orderAttack(m, 0, [t.id], hq.id);
  const ev = run(m, 3000);
  assert.ok(ev.some((e) => e.type === 'shot'), 'it found a way to see the HQ and fired');
  assert.ok(hq.hp < RULES.structure.hq.hp);
});

test('auto-aim fires at an enemy HQ when no unit is a target (t61)', () => {
  const m = matchWith(fixtureLevel(), [{ side: 0, kind: 'light', x: 0, z: 0 }]);
  const hq = hqOf(m, 1), t = m.tanks[0];
  hq.reload = Infinity; // its own launcher stays quiet here
  t.x = t.prevX = hq.x - hq.length / 2 - 10; t.z = t.prevZ = hq.z;
  const ev = run(m, 300);
  assert.ok(ev.some((e) => e.type === 'shot' && e.target === hq.id));
  assert.ok(hq.hp < RULES.structure.hq.hp);
});

test('the HQ at 0 hp adds destroyed(kind hq) and ends the match with winner = the other side, reason base', () => {
  const m = matchWith(fixtureLevel(), [{ side: 0, kind: 'light', x: 200, z: 141 }, { side: 1, kind: 'light', x: 300, z: 141 }], 'duel');
  const hq = hqOf(m, 1);
  damageStructure(m, hq, RULES.structure.hq.hp - 1, 1);
  assert.equal(hq.hp, 1);
  assert.equal(drainEvents(m).filter((e) => e.kind === 'hq').length, 0);
  damageStructure(m, hq, 5, 1);
  assert.equal(hq.hp, 0);
  const d = m.events.filter((e) => e.type === 'destroyed');
  assert.equal(d.length, 1);
  assert.equal(d[0].kind, 'hq');
  assert.equal(d[0].id, hq.id);
  assert.equal(d[0].side, 1);
  stepMatch(m);
  assert.deepEqual(m.result, { winner: 0, reason: 'base' });
  assert.equal(drainEvents(m).filter((e) => e.type === 'ended').length, 1);
});

test('two HQs at 0 hp in one step: draw; an HQ dying in the step the clock runs out: base wins', () => {
  const both = matchWith(fixtureLevel(), [{ side: 0, kind: 'light', x: 200, z: 141 }], 'duel');
  killHq(both, 0); killHq(both, 1);
  stepMatch(both);
  assert.deepEqual(both.result, { winner: null, reason: 'draw' });
  const late = matchWith(fixtureLevel(), [{ side: 0, kind: 'light', x: 200, z: 141 }], 'duel');
  late.time = RULES.matchTime;
  killHq(late, 1);
  late.vitalDamage[0] = 5000; // and had taken more damage in all
  stepMatch(late);
  assert.deepEqual(late.result, { winner: 0, reason: 'base' });
  const late2 = matchWith(fixtureLevel(), [], 'duel');
  late2.time = RULES.matchTime;
  killHq(late2, 0);
  late2.vitalDamage[1] = 5000; // the clock would have it the other way round
  stepMatch(late2);
  assert.deepEqual(late2.result, { winner: 1, reason: 'base' });
});

test('at matchTime the side whose HQ took more damage loses (damage); equal damage is a draw', () => {
  const m = matchWith(fixtureLevel(), [], 'duel');
  m.time = RULES.matchTime - 1;
  damageStructure(m, hqOf(m, 1), 1400, null);
  assert.equal(duelResult(m), null);
  m.time = RULES.matchTime;
  assert.deepEqual(duelResult(m), { winner: 0, reason: 'damage' });
  damageStructure(m, hqOf(m, 0), 1450, null);
  assert.deepEqual(duelResult(m), { winner: 1, reason: 'damage' });
  damageStructure(m, hqOf(m, 1), 50, null);
  assert.deepEqual(duelResult(m), { winner: null, reason: 'damage' }, 'a draw on the clock (story 11: no winner, reason damage)');
});

test('RULES.matchTime is 600, duelStart no units (#294: the HQ stands from the start), startMoney 300K (#297), the HQ 2000 hp (#385: the health of the whole base)', () => {
  assert.equal(RULES.matchTime, 600);
  assert.deepEqual(RULES.duelStart, { light: 0, heavy: 0 });
  assert.equal(RULES.startMoney, 300000);
  assert.equal(RULES.structure.hq.hp, 2000);
});

test('a match that a tank cannot afford to continue is not eliminated: no tanks, no money, play goes on', () => {
  const m = matchWith(fixtureLevel(), [], 'duel');
  m.money = [0, 0];
  run(m, 30);
  assert.equal(m.result, null);
});

test('stats: the HQ destroyed event only sets hqLostAt (story 11)', () => {
  const m = matchWith(fixtureLevel(), [], 'duel');
  m.stats = createStats();
  m.time = 12.34;
  m.events.push({ type: 'destroyed', id: STRUCTURE_ID + 1, side: 1, kind: 'hq', x: 0, z: 0, heading: 0, by: 1 });
  tallyStep(m, 0);
  assert.deepEqual(m.stats[0], createStats()[0]);
  assert.deepEqual(m.stats[1], { ...createStats()[1], hqLostAt: 12.3 });
});

test('encodeFull and encodeSnap carry the HQs among the structures', () => {
  const m = matchWith(fixtureLevel(), [], 'duel');
  const hps = (msg) => msg.structures.map((s) => [s.kind, s.side, s.dir, s.hp]);
  hqOf(m, 1).hp = 1234.5678;
  const both = [['hq', 0, 0, RULES.structure.hq.hp], ['hq', 1, 2, 1234.57]];
  assert.deepEqual(hps(decodeFull(encodeFull(m, null))), both, 'a spectator');
  assert.deepEqual(hps(decodeSnap(encodeSnap(m, [], 0, null))), both);
  assert.deepEqual(hps(decodeFull(encodeFull(m, 0))), both.slice(0, 1), 'a player: the enemy\'s only once seen');
});

test('a destroyed HQ adds one soot mark of RULES.soot.hq at its footprint centre, once', () => {
  const m = matchWith(fixtureLevel(), [{ side: 0, kind: 'light', x: 200, z: 141 }, { side: 1, kind: 'light', x: 300, z: 141 }]);
  const h = killHq(m, 1);
  damageStructure(m, h, 5, 1); // already destroyed: nothing more
  assert.deepEqual(m.soot, [{ x: h.x, z: h.z, r: RULES.soot.hq }]);
  assert.deepEqual(m.events.filter((e) => e.type === 'soot'), [{ type: 'soot', x: h.x, z: h.z, r: RULES.soot.hq }]);
});

// ---- the HQ's rocket launcher (hq_defence.js) ----

/** A side 0 tank standing `gap` metres in front of side 1's HQ, a match around it. */
function underFire(gap, { opts = {}, seed = 1, extra = [] } = {}) {
  const l = fixtureLevel(opts), hq = hqOf(matchWith(l, []), 1);
  const m = matchWith(l, [{ side: 0, kind: 'heavy', x: hq.x - hq.length / 2 - gap, z: hq.z }, ...extra]);
  m.rng = hqMatch(l, buildNavGrid(l), { mode: 'sandbox', seed }).rng;
  return m;
}
const hqShots = (ev) => ev.filter((e) => e.type === 'shot' && e.id >= STRUCTURE_ID);

test('the HQ fires at an enemy tank within RULES.hq.defence.range and sight, at most once per reload', () => {
  const d = RULES.hq.defence;
  const m = underFire(d.range - 5);
  const steps = [];
  for (let i = 0; i < 400; i++) { stepMatch(m); if (hqShots(drainEvents(m)).length) steps.push(i); }
  assert.ok(steps.length >= 2, 'it fired repeatedly');
  assert.ok(steps.length <= Math.ceil(20 / d.reload) + 1);
  for (let i = 1; i < steps.length; i++) assert.ok((steps[i] - steps[i - 1]) * 0.05 >= d.reload - 1e-6, 'never faster than the reload');
});

test('the HQ does not fire at a tank out of range, out of sight, own side, or after it is destroyed', () => {
  const d = RULES.hq.defence;
  assert.equal(hqShots(run(underFire(d.range + 6), 400)).length, 0, 'out of range');
  const hqx = hqOf(matchWith(fixtureLevel(), []), 1).x;
  const blocked = underFire(20, { opts: { cliffs: [{ x0: hqx - 18, z0: 40, x1: hqx - 14, z1: 230 }] } });
  assert.equal(hqShots(run(blocked, 400)).length, 0, 'a cliff between');
  const own = underFire(20);
  own.tanks[0].side = 1;
  assert.equal(hqShots(run(own, 400)).length, 0, 'own side');
  const dead = underFire(20);
  killHq(dead, 1);
  assert.equal(hqShots(run(dead, 400)).length, 0, 'destroyed');
});

test('HQ shots are deterministic per seed and deal RULES.hq.defence.damage per hit', () => {
  const a = run(underFire(15), 600), b = run(underFire(15), 600);
  assert.deepEqual(a, b);
  const hits = a.filter((e) => e.type === 'hit' && e.id < STRUCTURE_ID && e.damage > 0);
  assert.ok(hits.length >= 1);
  for (const h of hits) assert.equal(h.damage, RULES.hq.defence.damage * damageFactor('he', 'heavy')); // a Bison: HE x 1.5 on heavy armour (#170)
  assert.notDeepEqual(run(underFire(15, { seed: 7 }), 600), a);
});

test('Hornet rockets fly an arc: apex scales with distance, flight time is the arc length over the speed, damage 20', () => {
  const d = RULES.hq.defence;
  assert.equal(d.damage, 20);
  const m = underFire(25);
  const shots = hqShots(run(m, 100));
  assert.ok(shots.length >= 1);
  const e = shots[0], dist = Math.hypot(e.to.x - e.x, e.to.z - e.z);
  assert.ok(Math.abs(e.arc - d.arc * dist) < 1e-9, 'apex = arc * distance');
  assert.ok(e.arc > 3);
  const straight = Math.hypot(e.to.x - e.x, e.to.y - e.y, e.to.z - e.z);
  assert.ok(e.flight * d.shellSpeed > straight, 'longer than the straight line');
  assert.ok(Math.abs(arcLength({ x: e.x, y: e.y, z: e.z }, e.to, e.arc) / d.shellSpeed - e.flight) < 1e-9);
  const mid = shellAt({ x: e.x, y: e.y, z: e.z }, e.to, e.arc, 0.5);
  assert.ok(Math.abs(mid.y - ((e.y + e.to.y) / 2 + e.arc)) < 1e-9);
});

test('#171: the HQ launcher never fires inside minRange 12, fires between minRange and range, and drops a lock that drives inside', () => {
  const d = RULES.hq.defence;
  assert.equal(d.minRange, 12);
  assert.equal(hqShots(run(underFire(d.minRange - 2), 400)).length, 0, 'inside minRange');
  assert.ok(hqShots(run(underFire(d.minRange + 3), 400)).length >= 1, 'just outside it');
  assert.ok(hqShots(run(underFire(d.range - 3), 400)).length >= 1, 'near the range');
  const m = underFire(25, { extra: [{ side: 0, kind: 'heavy', x: 0, z: 0 }] }); // a second tank, far away (out of range)
  const hq = hqOf(m, 1), t = m.tanks[0], far = m.tanks[1];
  far.x = hq.x + 500; far.z = hq.z;
  run(m, 5);
  assert.equal(hq.lock, t.id, 'locked');
  t.x = hq.x - hq.length / 2 - (d.minRange - 4); // drives inside
  run(m, 1);
  assert.equal(hq.lock, null, 'released: nothing else valid, it holds fire');
  const other = underFire(25, { extra: [{ side: 0, kind: 'heavy', x: 0, z: 0 }] });
  const h2 = hqOf(other, 1), a = other.tanks[0], b = other.tanks[1];
  b.x = h2.x - h2.length / 2 - 30; b.z = h2.z + 3;
  run(other, 60);
  a.x = h2.x - h2.length / 2 - 2; a.z = h2.z;
  h2.lock = a.id;
  run(other, 60);
  assert.equal(h2.lock, b.id, 'picks another valid target');
});

test('hqState: none, rising, standing, fallen', () => {
  const level = fixtureLevel(), m = hqMatch(level, buildNavGrid(level), { hqs: false });
  assert.equal(hqState(m, 0), 'none');
  giveHq(m, 0).built = 0.5;
  assert.equal(hqState(m, 0), 'rising');
  hqOf(m, 0).built = 1;
  assert.equal(hqState(m, 0), 'standing');
  killHq(m, 0);
  assert.deepEqual([hqState(m, 0), hqState(m, 1)], ['fallen', 'none']);
});
