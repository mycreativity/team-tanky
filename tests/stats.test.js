import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNavGrid } from '../src/world/navgrid.js';
import { SIM_DT, createTank } from '../src/sim/drive.js';
import { RULES } from '../src/sim/rules.js';
import { createMatch, drainEvents, orderAttack, stepMatch } from '../src/sim/match.js';
import { createStats } from '../src/sim/stats.js';
import { fixtureLevel } from './helpers/level_fixture.js';

// The capture ring in the middle of the open fixture, as in capture.test.js.
const SITE = { kind: 'capture', x: 240, z: 141, r: 12.5 };
const level = fixtureLevel({ sites: [SITE] });

/** A match with the tanks `specs` in place of the starting ones (combat on). */
function matchWith(specs, { mode = 'duel', seed = 3 } = {}) {
  const m = createMatch(level, buildNavGrid(level), { mode, seed });
  m.tanks = specs.map((s) => createTank({ id: m.nextId++, heading: 0, ...s }));
  return m;
}

/**
 * A scripted duel: side 0's two heavies stand in the ring, side 1's three lights 62 m east (out
 * of every gun's range) until the point is held, then the tanks attack. Every tank
 * attacks the nearest enemy. Runs until the result; returns the match, all events and the
 * steps on which each side owned the point after the step.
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
  const events = [], owned = [0, 0];
  const limit = mode === 'duel' ? Math.round(RULES.matchTime / SIM_DT) + 5 : Math.round(120 / SIM_DT);
  for (let i = 0; i < limit && !m.result; i++) {
    if (i >= Math.round(20 / SIM_DT) && i % 15 === 0) attackAll();
    stepMatch(m);
    if (m.capture[0].owner === 0 || m.capture[0].owner === 1) owned[m.capture[0].owner]++;
    events.push(...drainEvents(m));
  }
  return { m, events, sideOf, owned };
}

/** The statistics counted again from the event stream alone. */
function fromEvents(events, sideOf) {
  const s = createStats();
  for (const e of events) {
    if (e.type === 'shot') s[sideOf.get(e.id)].shots++;
    else if (e.type === 'hit') s[1 - sideOf.get(e.id)].hits++;
    else if (e.type === 'destroyed') { s[e.side].lost++; s[1 - e.side].destroyed++; }
  }
  return s;
}

test('a new match starts with zero statistics for both sides', () => {
  const m = createMatch(level, buildNavGrid(level), { mode: 'duel' });
  const zero = { destroyed: 0, lost: 0, shots: 0, hits: 0, points: 0, bought: 0 };
  assert.deepEqual(m.stats, [zero, zero]);
  assert.deepEqual(createStats(), [zero, zero]);
});

test('a scripted duel: the statistics match the events and add up', () => {
  const { m, events, sideOf, owned } = scriptedDuel();
  assert.ok(m.result, 'the duel is decided');
  const want = fromEvents(events, sideOf);
  for (const side of [0, 1]) {
    const got = m.stats[side];
    assert.equal(got.shots, want[side].shots, `side ${side} shots`);
    assert.equal(got.hits, want[side].hits, `side ${side} hits`);
    assert.equal(got.destroyed, want[side].destroyed, `side ${side} destroyed`);
    assert.equal(got.lost, want[side].lost, `side ${side} lost`);
    assert.ok(Math.abs(got.points - owned[side] * SIM_DT) < 1e-6, `side ${side} points ${got.points} against ${owned[side]} steps`);
    // the invariants of the brief
    assert.equal(got.destroyed, m.stats[1 - side].lost, 'one side\'s destroyed is the other\'s lost');
    assert.ok(got.hits <= got.shots, 'hits never exceed shots');
    assert.ok(got.points <= m.time + 1e-6, 'time on points at most the match time');
  }
  assert.ok(m.stats[0].points + m.stats[1].points <= m.time + 1e-6, 'one owner at a time (single point)');
  assert.ok(m.stats[0].shots > 5 && m.stats[1].shots > 0, `they fought (${m.stats[0].shots} / ${m.stats[1].shots} shots)`);
  assert.ok(m.stats[0].points > 0, 'side 0 held the point for a while');
  assert.equal(m.stats[0].lost + m.stats[1].lost, m.wrecks.length, 'every wreck is one tank lost');
  console.log(`# scripted duel: ${JSON.stringify(m.result)} at ${m.time.toFixed(1)} s, stats ${JSON.stringify(m.stats)}`);
});

test('the statistics freeze with the result and are the same for the same seed', () => {
  const a = scriptedDuel(), b = scriptedDuel();
  assert.deepEqual(a.m.stats, b.m.stats);
  const frozen = JSON.stringify(a.m.stats);
  for (let i = 0; i < 30; i++) stepMatch(a.m);
  assert.equal(JSON.stringify(a.m.stats), frozen);
});

test('a sandbox match counts shots, hits and losses the same way (no points there)', () => {
  const { m, events, sideOf } = scriptedDuel('sandbox');
  const want = fromEvents(events, sideOf);
  for (const side of [0, 1]) {
    assert.equal(m.stats[side].shots, want[side].shots);
    assert.equal(m.stats[side].hits, want[side].hits);
    assert.equal(m.stats[side].destroyed, want[side].destroyed);
    assert.equal(m.stats[side].points, 0);
  }
  assert.ok(m.stats[0].shots > 0);
});
