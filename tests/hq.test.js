// The HQ as an attackable target (src/sim/hq.js, combat.js, sight.js, result.js, protocol.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNavGrid } from '../src/world/navgrid.js';
import { BASE_HQ } from '../src/world/level.js';
import { RULES } from '../src/sim/rules.js';
import { createTank } from '../src/sim/drive.js';
import { baseOf, createMatch, drainEvents, stepMatch } from '../src/sim/match.js';
import { orderAttack } from '../src/sim/combat.js';
import { createHqs, damageHq, hqGap, hqId, isHqId, targetOf } from '../src/sim/hq.js';
import { duelResult } from '../src/sim/result.js';
import { createStats, tallyStep } from '../src/sim/stats.js';
import { encodeFull, encodeSnap } from '../src/net/protocol.js';
import { fixtureLevel } from './helpers/level_fixture.js';

const sited = (opts) => {
  const l = fixtureLevel(opts);
  l.baseSites = [
    { side: 0, x: baseOf(l, 0).x - 30, z: baseOf(l, 0).z, heading: 0, ...BASE_HQ },
    { side: 1, x: baseOf(l, 1).x + 30, z: baseOf(l, 1).z, heading: Math.PI, ...BASE_HQ },
  ];
  return l;
};

/** A match on `level` with only the `specs` tanks ({side, kind, x, z}). */
function matchWith(level, specs, mode = 'sandbox') {
  const m = createMatch(level, buildNavGrid(level), { mode, seed: 1 });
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

test('createHqs: one HQ per side with RULES.hq.hp, ids -1 and -2, on a level without baseSites a box at the base', () => {
  for (const level of [sited(), fixtureLevel()]) {
    const hqs = createHqs(level);
    assert.equal(hqs.length, 2);
    hqs.forEach((h, side) => {
      assert.equal(h.id, hqId(side));
      assert.equal(h.id, -1 - side);
      assert.equal(h.side, side);
      assert.equal(h.kind, 'hq');
      assert.equal(h.hp, RULES.hq.hp);
      assert.ok(isHqId(h.id));
    });
  }
  const level = fixtureLevel();
  const [h0] = createHqs(level);
  assert.equal(h0.x, baseOf(level, 0).x);
  assert.equal(h0.z, baseOf(level, 0).z);
  assert.equal(h0.length, BASE_HQ.length);
  assert.equal(h0.width, BASE_HQ.width);
  assert.ok(Math.abs(Math.cos(h0.heading) - 1) < 1e-9, 'faces the island centre');
  assert.equal(isHqId(5), false);
  assert.equal(createHqs(sited())[0].x, baseOf(sited(), 0).x - 30);
});

test('orderAttack on the enemy HQ is ok, on the own HQ or a dead HQ is invalid', () => {
  const m = matchWith(sited(), [{ side: 0, kind: 'light', x: 200, z: 141 }]);
  const id = m.tanks[0].id;
  assert.deepEqual(orderAttack(m, 0, [id], -1), { ok: false, reason: 'invalid' });
  assert.deepEqual(orderAttack(m, 0, [id], -2), { ok: true });
  assert.equal(m.tanks[0].target, -2);
  m.hqs[1].hp = 0;
  assert.equal(targetOf(m, -2), null);
  assert.deepEqual(orderAttack(m, 0, [id], -2), { ok: false, reason: 'invalid' });
});

test('a light tank in range and sight of the HQ shoots it: hp falls by RULES.light.damage per shell and every shell hits', () => {
  for (const level of [sited(), fixtureLevel()]) {
    const m = matchWith(level, [{ side: 0, kind: 'light', x: 0, z: 0 }]);
    const hq = m.hqs[1];
    const t = m.tanks[0];
    t.x = t.prevX = hq.x - hq.length / 2 - 20; t.z = t.prevZ = hq.z;
    assert.deepEqual(orderAttack(m, 0, [t.id], hq.id), { ok: true });
    const ev = run(m, 600);
    const hits = ev.filter((e) => e.type === 'hit' && e.id === hq.id);
    const shots = ev.filter((e) => e.type === 'shot');
    assert.ok(hits.length >= 5);
    assert.equal(ev.filter((e) => e.type === 'miss').length, 0);
    assert.equal(hq.hp, RULES.hq.hp - hits.length * RULES.light.damage);
    assert.ok(shots.length - hits.length <= 1, 'only a shell still in the air is not a hit');
    assert.deepEqual(hits[0], { type: 'hit', id: hq.id, shell: hits[0].shell, x: hits[0].x, y: hits[0].y, z: hits[0].z, damage: RULES.light.damage, hp: RULES.hq.hp - RULES.light.damage });
  }
});

test('range counts to the footprint, not the centre', () => {
  const m = matchWith(sited(), [{ side: 0, kind: 'light', x: 0, z: 0 }]);
  const hq = m.hqs[1], t = m.tanks[0];
  t.x = t.prevX = hq.x - hq.length / 2 - (light - 1); t.z = t.prevZ = hq.z;
  assert.ok(Math.hypot(hq.x - t.x, hq.z - t.z) > light + 4);
  assert.ok(hqGap(hq, t.x, t.z) < light);
  orderAttack(m, 0, [t.id], hq.id);
  const ev = run(m, 300);
  assert.ok(ev.some((e) => e.type === 'shot'));
  assert.ok(hq.hp < RULES.hq.hp);
});

test('a tank without line of sight to the HQ (a cliff between) chases until it sees it and then fires', () => {
  const level = sited({ cliffs: [{ x0: 345, z0: 40, x1: 352, z1: 170 }] });
  const m = matchWith(level, [{ side: 0, kind: 'light', x: 330, z: 141 }]);
  const hq = m.hqs[1], t = m.tanks[0];
  orderAttack(m, 0, [t.id], hq.id);
  const ev = run(m, 3000);
  assert.ok(ev.some((e) => e.type === 'shot'), 'it found a way to see the HQ and fired');
  assert.ok(hq.hp < RULES.hq.hp);
});

test('auto-aim never fires at an HQ', () => {
  const m = matchWith(sited(), [{ side: 0, kind: 'light', x: 0, z: 0 }]);
  const hq = m.hqs[1], t = m.tanks[0];
  t.x = t.prevX = hq.x - hq.length / 2 - 10; t.z = t.prevZ = hq.z;
  const ev = run(m, 300);
  assert.equal(ev.filter((e) => e.type === 'shot').length, 0);
  assert.equal(hq.hp, RULES.hq.hp);
});

test('the HQ at 0 hp adds destroyed(kind hq) and ends the match with winner = the other side, reason base', () => {
  const m = matchWith(sited(), [{ side: 0, kind: 'light', x: 200, z: 141 }, { side: 1, kind: 'light', x: 300, z: 141 }], 'duel');
  damageHq(m, m.hqs[1], RULES.hq.hp - 1, 1);
  assert.equal(m.hqs[1].hp, 1);
  assert.equal(drainEvents(m).filter((e) => e.kind === 'hq').length, 0);
  damageHq(m, m.hqs[1], 5, 1);
  assert.equal(m.hqs[1].hp, 0);
  const d = m.events.filter((e) => e.type === 'destroyed');
  assert.equal(d.length, 1);
  assert.equal(d[0].kind, 'hq');
  assert.equal(d[0].id, -2);
  assert.equal(d[0].side, 1);
  stepMatch(m);
  assert.deepEqual(m.result, { winner: 0, reason: 'base' });
  assert.equal(drainEvents(m).filter((e) => e.type === 'ended').length, 1);
});

test('two HQs at 0 hp in one step: draw; an HQ dying in the step the clock runs out: base wins', () => {
  const both = matchWith(sited(), [{ side: 0, kind: 'light', x: 200, z: 141 }], 'duel');
  both.hqs[0].hp = 0; both.hqs[1].hp = 0;
  stepMatch(both);
  assert.deepEqual(both.result, { winner: null, reason: 'draw' });
  const late = matchWith(sited(), [{ side: 0, kind: 'light', x: 200, z: 141 }], 'duel');
  late.time = RULES.matchTime;
  late.hqs[0].hp = 10; // would lose on damage
  late.hqs[1].hp = 0;
  stepMatch(late);
  assert.deepEqual(late.result, { winner: 0, reason: 'base' });
  const late2 = matchWith(sited(), [], 'duel');
  late2.time = RULES.matchTime;
  late2.hqs[0].hp = 0; // the side with more hp left loses nothing: the dead HQ loses
  stepMatch(late2);
  assert.deepEqual(late2.result, { winner: 1, reason: 'base' });
});

test('at matchTime the HQ with less hp loses (damage); equal hp is a draw', () => {
  const m = matchWith(sited(), [], 'duel');
  m.time = RULES.matchTime - 1;
  m.hqs[1].hp = 100;
  assert.equal(duelResult(m), null);
  m.time = RULES.matchTime;
  assert.deepEqual(duelResult(m), { winner: 0, reason: 'damage' });
  m.hqs[0].hp = 50;
  assert.deepEqual(duelResult(m), { winner: 1, reason: 'damage' });
  m.hqs[0].hp = 100;
  assert.deepEqual(duelResult(m), { winner: null, reason: 'draw' });
});

test('RULES.matchTime is 900 and duelStart is 2 light', () => {
  assert.equal(RULES.matchTime, 900);
  assert.deepEqual(RULES.duelStart, { light: 2, heavy: 0 });
  assert.equal(RULES.hq.hp, 1500);
  const l = fixtureLevel();
  const m = createMatch(l, buildNavGrid(l), { mode: 'duel', seed: 1 });
  assert.deepEqual([0, 1].map((s) => m.tanks.filter((t) => t.side === s).map((t) => t.kind)), [['light', 'light'], ['light', 'light']]);
});

test('a match that a tank cannot afford to continue is not eliminated: no tanks, no money, play goes on', () => {
  const m = matchWith(sited(), [], 'duel');
  m.money = [0, 0];
  run(m, 30);
  assert.equal(m.result, null);
});

test('stats ignore the HQ destroyed event', () => {
  const m = matchWith(sited(), [], 'duel');
  m.stats = createStats();
  m.events.push({ type: 'destroyed', id: -2, side: 1, kind: 'hq', x: 0, z: 0, heading: 0, by: 1 });
  tallyStep(m, 0);
  assert.deepEqual(m.stats[0], createStats()[0]);
  assert.deepEqual(m.stats[1], createStats()[1]);
});

test('encodeFull and encodeSnap carry hq hit points', () => {
  const m = matchWith(sited(), [], 'duel');
  assert.deepEqual(encodeFull(m, 0).hq, [RULES.hq.hp, RULES.hq.hp]);
  m.hqs[1].hp = 1234.5678;
  assert.deepEqual(encodeSnap(m, [], 0, 0).hq, [RULES.hq.hp, 1234.57]);
  assert.deepEqual(encodeFull(m, 0).hq, [RULES.hq.hp, 1234.57]);
});

test('a destroyed HQ adds one soot mark of RULES.soot.hq at its footprint centre, once', () => {
  const m = matchWith(sited(), [{ side: 0, kind: 'light', x: 200, z: 141 }, { side: 1, kind: 'light', x: 300, z: 141 }]);
  damageHq(m, m.hqs[1], RULES.hq.hp, 1);
  damageHq(m, m.hqs[1], 5, 1); // already destroyed: nothing more
  const h = m.hqs[1];
  assert.deepEqual(m.soot, [{ x: h.x, z: h.z, r: RULES.soot.hq }]);
  assert.deepEqual(m.events.filter((e) => e.type === 'soot'), [{ type: 'soot', x: h.x, z: h.z, r: RULES.soot.hq }]);
});
