import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNavGrid } from '../src/world/navgrid.js';
import { SIM_DT, createTank } from '../src/sim/drive.js';
import { RULES } from '../src/sim/rules.js';
import { createMatch, drainEvents, orderAttack, stepMatch } from '../src/sim/match.js';
import { countDamage, createStats } from '../src/sim/stats.js';
import { blast } from '../src/sim/combat.js';
import { fixtureLevel } from '../tools/level_fixture.js';
import { hqMatch } from './helpers/hq.js';

const level = fixtureLevel();

/** A match with the tanks `specs` in place of the starting ones (combat on). */
function matchWith(specs, { mode = 'duel', seed = 3 } = {}) {
  const m = hqMatch(level, buildNavGrid(level), { mode, seed });
  m.tanks = specs.map((s) => createTank({ id: m.nextId++, heading: 0, ...s }));
  return m;
}

/**
 * A scripted duel: side 0's two heavies stand in the middle, side 1's three lights 62 m east (out
 * of every gun's range) for 20 s, then the tanks attack. Every tank
 * attacks the nearest enemy. Runs until the result; returns the match, all events and the side of each tank.
 */
function scriptedDuel(mode = 'duel') {
  const m = matchWith([
    { side: 0, kind: 'heavy', x: 238, z: 137, heading: 0 },
    { side: 0, kind: 'heavy', x: 238, z: 147, heading: 0 },
    { side: 1, kind: 'light', x: 300, z: 131, heading: Math.PI },
    { side: 1, kind: 'light', x: 300, z: 141, heading: Math.PI },
    { side: 1, kind: 'light', x: 300, z: 151, heading: Math.PI },
  ], { mode });
  const sideOf = new Map(m.tanks.map((t) => [t.id, t.side]));
  const attackAll = () => {
    for (const t of m.tanks) {
      if (t.hp <= 0) continue;
      let best = null, bestD = Infinity;
      for (const e of m.tanks) {
        if (e.side === t.side || e.hp <= 0) continue;
        const d = Math.hypot(e.x - t.x, e.z - t.z);
        if (d < bestD) { best = e; bestD = d; }
      }
      if (best && t.target === null) orderAttack(m, t.side, [t.id], best.id);
    }
  };
  const events = [];
  const limit = mode === 'duel' ? Math.round(RULES.matchTime / SIM_DT) + 5 : Math.round(120 / SIM_DT);
  for (let i = 0; i < limit && !m.result; i++) {
    if (i >= Math.round(20 / SIM_DT) && i % 15 === 0) attackAll();
    stepMatch(m);
    events.push(...drainEvents(m));
  }
  return { m, events, sideOf };
}

/** The statistics counted again from the event stream alone. */
function fromEvents(events, sideOf) {
  const s = createStats();
  for (const e of events) {
    if (e.type === 'shot') s[sideOf.get(e.id)].shots++;
    else if (e.type === 'hit' && !e.splash) s[1 - sideOf.get(e.id)].hits++; // a splash hit is no shell's own target (stats.js; the cannons splash since #170)
    else if (e.type === 'destroyed') { s[e.side].lost++; s[1 - e.side].destroyed++; }
  }
  return s;
}

test('a new match starts with zero statistics for both sides', () => {
  const m = hqMatch(level, buildNavGrid(level), { mode: 'duel' });
  const zero = { destroyed: 0, lost: 0, shots: 0, hits: 0, bought: 0, spent: 0, buildSpent: 0, boughtBy: { light: 0, heavy: 0, buggy: 0, mortar: 0, lynx: 0, artillery: 0, howitzer: 0, breaker: 0, airdefence: 0, atgm: 0, uav: 0, laser: 0, bomber: 0, radar: 0, raider: 0, picket: 0, superheavy: 0 }, lostBy: { light: 0, heavy: 0, buggy: 0, mortar: 0, lynx: 0, artillery: 0, howitzer: 0, breaker: 0, airdefence: 0, atgm: 0, uav: 0, laser: 0, bomber: 0, radar: 0, raider: 0, picket: 0, superheavy: 0 }, builtBy: {}, structuresLost: 0, structuresDestroyed: 0, turretKills: 0, extensionAt: null, hqLostAt: null, volleys: 0, artyDamage: 0, damageDone: 0, stopped: 0 };
  assert.deepEqual(m.stats, [zero, zero]);
  assert.deepEqual(createStats(), [zero, zero]);
});

test('a scripted duel: the statistics match the events and add up', () => {
  const { m, events, sideOf } = scriptedDuel();
  assert.ok(m.result, 'the duel is decided');
  const want = fromEvents(events, sideOf);
  for (const side of [0, 1]) {
    const got = m.stats[side];
    assert.equal(got.shots, want[side].shots, `side ${side} shots`);
    assert.equal(got.hits, want[side].hits, `side ${side} hits`);
    assert.equal(got.destroyed, want[side].destroyed, `side ${side} destroyed`);
    assert.equal(got.lost, want[side].lost, `side ${side} lost`);
    // the invariants of the brief
    assert.equal(got.destroyed, m.stats[1 - side].lost, 'one side\'s destroyed is the other\'s lost');
    assert.ok(got.hits <= got.shots, 'hits never exceed shots');
  }
  assert.ok(m.stats[0].shots > 5 && m.stats[1].shots > 0, `they fought (${m.stats[0].shots} / ${m.stats[1].shots} shots)`);
  assert.equal(m.stats[0].lost + m.stats[1].lost, m.scorch.length, 'every scorch mark is one tank lost (#294: no wrecks)');
  console.log(`# scripted duel: ${JSON.stringify(m.result)} at ${m.time.toFixed(1)} s, stats ${JSON.stringify(m.stats)}`);
});

test('the statistics freeze with the result and are the same for the same seed', () => {
  const a = scriptedDuel(), b = scriptedDuel();
  assert.deepEqual(a.m.stats, b.m.stats);
  const frozen = JSON.stringify(a.m.stats);
  for (let i = 0; i < 30; i++) stepMatch(a.m);
  assert.equal(JSON.stringify(a.m.stats), frozen);
});

test('a sandbox match counts shots, hits and losses the same way', () => {
  const { m, events, sideOf } = scriptedDuel('sandbox');
  const want = fromEvents(events, sideOf);
  for (const side of [0, 1]) {
    assert.equal(m.stats[side].shots, want[side].shots);
    assert.equal(m.stats[side].hits, want[side].hits);
    assert.equal(m.stats[side].destroyed, want[side].destroyed);
  }
  assert.ok(m.stats[0].shots > 0);
});

test('damageDone is the health taken off the enemy, never more than there was, and nothing for own units (#269)', () => {
  const { m, events } = scriptedDuel();
  const gone = (side) => m.tanks.filter((t) => t.side === side).reduce((n, t) => n + RULES[t.kind].hp - t.hp, 0)
    + events.filter((e) => e.type === 'exploded' && e.side === side).reduce((n, e) => n + RULES[e.kind].hp, 0) + m.structures.filter((b) => b.side === side).reduce((n, b) => n + RULES.structure[b.kind].hp - b.hp, 0); // the HQ is a building (#232)
  for (const side of [0, 1]) {
    assert.ok(m.stats[side].damageDone > 0);
    assert.ok(Math.abs(m.stats[side].damageDone - gone(1 - side)) < 1e-6, `side ${side}: ${m.stats[side].damageDone} of ${gone(1 - side)}`);
  }
  const b = matchWith([{ side: 0, kind: 'heavy', x: 238, z: 137 }, { side: 1, kind: 'light', x: 238, z: 137 }, { side: 1, kind: 'light', x: 244, z: 137 }]);
  b.tanks[1].hp = 5;
  const was = b.tanks.map((t) => t.hp);
  blast(b, 238, 137, 12, 40, 1, 0, b.tanks[0].id, null, [], 1, null, 1);
  assert.ok(b.tanks[0].hp < was[0], 'the own unit is hurt too');
  assert.ok(Math.abs(b.stats[0].damageDone - (5 + was[2] - b.tanks[2].hp)) < 1e-9);
  assert.equal(b.stats[1].damageDone, 0);
  countDamage(b, 0, { side: 1, hp: -3 }, 10);
  assert.ok(b.stats[0].damageDone < 50, 'a dead one gives nothing');
});
