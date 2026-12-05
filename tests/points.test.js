// Three capture points and the score meter (polish task 15): src/sim/capture.js with three
// bars, src/sim/score.js, the duel result by the meters. The single-point rule is
// tests/capture.test.js.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNavGrid } from '../src/world/navgrid.js';
import { SIM_DT, createTank } from '../src/sim/drive.js';
import { RULES } from '../src/sim/rules.js';
import { createMatch, drainEvents, stepMatch } from '../src/sim/match.js';
import { scoringSide } from '../src/sim/score.js';
import { fixtureLevel } from './helpers/level_fixture.js';

// The big point in the middle of the open fixture, the small ones 60 m north and south of it.
const BIG = { kind: 'capture', x: 240, z: 141, r: 12.5 };
const NORTH = { x: 240, z: 81, r: 8 }, SOUTH = { x: 240, z: 201, r: 8 };
const level = fixtureLevel({ sites: [BIG], smallPoints: [SOUTH, NORTH] });
const WEST = { x: 120, z: 141 }, EAST = { x: 360, z: 141 }; // in no ring

const steps = (seconds) => Math.round(seconds / SIM_DT);

function matchWith(specs, { seed = 1 } = {}) {
  const m = createMatch(level, buildNavGrid(level), { mode: 'duel', seed, combat: false });
  m.tanks = specs.map(({ hp, ...s }) => {
    const t = createTank({ id: m.nextId++, heading: 0, ...s });
    if (hp !== undefined) t.hp = hp;
    return t;
  });
  return m;
}

function run(m, n) {
  const out = [];
  for (let i = 1; i <= n; i++) {
    stepMatch(m);
    for (const e of drainEvents(m)) out.push({ step: i, ...e });
  }
  return out;
}

const pick = (events, types) => events.filter((e) => types.includes(e.type)).map(({ step, ...e }) => e);
const place = (t, p) => { t.x = p.x; t.z = p.z; t.prevX = p.x; t.prevZ = p.z; };
const own = (m, owners) => owners.forEach((o, i) => { m.capture[i].owner = o; m.capture[i].progress = o === 0 ? 1 : o === 1 ? -1 : 0; });

test('three points: the match has three bars in the order big, north, south', () => {
  const m = matchWith([{ side: 0, kind: 'light', ...WEST }, { side: 1, kind: 'light', ...EAST }]);
  assert.deepEqual(m.points.map((p) => [p.x, p.z, p.r, p.size]), [[240, 141, 12.5, 'big'], [240, 81, 8, 'small'], [240, 201, 8, 'small']]);
  assert.deepEqual(m.capture, [{ owner: null, progress: 0 }, { owner: null, progress: 0 }, { owner: null, progress: 0 }]);
  assert.deepEqual(m.score, [0, 0]);
});

test('three bars move independently: a small point fills in 10 s, the big one in 15 s', () => {
  const m = matchWith([{ side: 0, kind: 'light', x: BIG.x, z: BIG.z }, { side: 1, kind: 'light', x: NORTH.x, z: NORTH.z }]);
  let events = run(m, steps(RULES.captureTimeSmall));
  assert.deepEqual(m.capture[1], { owner: 1, progress: -1 }, 'north: side 1 in 10 s');
  assert.ok(Math.abs(m.capture[0].progress - RULES.captureTimeSmall / RULES.captureTime) < 1e-9, 'big: two thirds');
  assert.equal(m.capture[0].owner, null);
  assert.deepEqual(m.capture[2], { owner: null, progress: 0 }, 'south: nobody there, it stands still');
  assert.deepEqual(pick(events, ['captured', 'lost']), [{ type: 'captured', side: 1, point: 1 }]);
  events = run(m, steps(RULES.captureTime - RULES.captureTimeSmall));
  assert.deepEqual(m.capture[0], { owner: 0, progress: 1 });
  assert.deepEqual(pick(events, ['captured', 'lost']), [{ type: 'captured', side: 0, point: 0 }]);
});

test('a contested point and an empty point stand still', () => {
  const m = matchWith([
    { side: 0, kind: 'light', x: SOUTH.x - 2, z: SOUTH.z }, { side: 1, kind: 'light', x: SOUTH.x + 2, z: SOUTH.z },
  ]);
  m.capture[2].progress = 0.4;
  m.capture[1].progress = -0.3;
  run(m, steps(5));
  assert.equal(m.capture[2].progress, 0.4, 'contested');
  assert.equal(m.capture[1].progress, -0.3, 'empty: no drain');
  assert.equal(m.capture[0].progress, 0);
});

test('captured and lost carry the point index', () => {
  const m = matchWith([{ side: 0, kind: 'light', x: SOUTH.x, z: SOUTH.z }, { side: 1, kind: 'light', ...EAST }]);
  own(m, [null, null, 1]);
  const events = run(m, 2 * steps(RULES.captureTimeSmall));
  assert.deepEqual(pick(events, ['captured', 'lost']), [{ type: 'lost', side: 1, point: 2 }, { type: 'captured', side: 0, point: 2 }]);
});

test('scoringSide: the side that owns at least 2 points, else null', () => {
  const bars = (owners) => owners.map((o) => ({ owner: o, progress: 0 }));
  assert.equal(scoringSide(bars([0, 0, null])), 0);
  assert.equal(scoringSide(bars([1, 0, 1])), 1);
  assert.equal(scoringSide(bars([0, 1, null])), null);
  assert.equal(scoringSide(bars([0])), null, 'one point never scores');
  assert.equal(scoringSide([]), null);
});

test('the meter runs only with 2 or more points, +1 a second, and never drains', () => {
  const m = matchWith([{ side: 0, kind: 'light', ...WEST }, { side: 1, kind: 'light', ...EAST }]);
  own(m, [0, null, null]);
  let events = run(m, steps(5));
  assert.deepEqual(m.score, [0, 0], 'one point: it stands still');
  assert.deepEqual(pick(events, ['scoring']), []);
  own(m, [0, null, 0]);
  events = run(m, steps(10));
  assert.ok(Math.abs(m.score[0] - 10) < 1e-9, `two points: 10 s give 10 (${m.score[0]})`);
  assert.equal(m.score[1], 0);
  assert.deepEqual(pick(events, ['scoring']), [{ type: 'scoring', side: 0, on: true }]);
  own(m, [0, 1, 1]);
  events = run(m, steps(4));
  assert.ok(Math.abs(m.score[0] - 10) < 1e-9, 'lost a point: side 0 keeps its 10, no drain');
  assert.ok(Math.abs(m.score[1] - 4) < 1e-9, 'side 1 with two points runs');
  assert.deepEqual(pick(events, ['scoring']), [{ type: 'scoring', side: 0, on: false }, { type: 'scoring', side: 1, on: true }]);
  own(m, [null, null, null]);
  events = run(m, 3);
  assert.deepEqual(pick(events, ['scoring']), [{ type: 'scoring', side: 1, on: false }]);
  assert.deepEqual(m.scoring, [false, false]);
});

test('a meter reaching scoreTarget wins at once, reason points', () => {
  const m = matchWith([{ side: 0, kind: 'light', ...WEST }, { side: 1, kind: 'light', ...EAST }]);
  own(m, [1, 1, null]);
  m.score[1] = RULES.scoreTarget - 1;
  const n = steps(1);
  const events = run(m, n);
  assert.deepEqual(m.result, { winner: 1, reason: 'points' });
  assert.ok(m.time < RULES.matchTime, 'before the clock');
  assert.equal(m.score[1], RULES.scoreTarget);
  assert.deepEqual(pick(events, ['ended']), [{ type: 'ended', winner: 1, reason: 'points' }]);
  assert.equal(events.find((e) => e.type === 'ended').step, n, 'in the step that reached it');
});

test('a whole match: holding 2 points from the start reaches scoreTarget at 180 s', () => {
  const m = matchWith([{ side: 0, kind: 'light', ...WEST }, { side: 1, kind: 'light', ...EAST }]);
  own(m, [0, 0, null]);
  run(m, steps(RULES.scoreTarget) - 1);
  assert.equal(m.result, null, 'one step short');
  run(m, 1);
  assert.deepEqual(m.result, { winner: 0, reason: 'points' });
});

test('at the end of the clock the higher meter wins; equal meters go to health, then a draw', () => {
  const end = (score, hp) => {
    const m = matchWith([{ side: 0, kind: 'light', ...WEST, hp: hp[0] }, { side: 1, kind: 'light', ...EAST, hp: hp[1] }]);
    own(m, [0, 1, null]); // nobody holds 2: the meters stand
    m.score = [...score];
    m.time = RULES.matchTime - SIM_DT / 2;
    run(m, 1);
    return m.result;
  };
  assert.deepEqual(end([40, 90], [100, 20]), { winner: 1, reason: 'points' }, 'higher meter, less health');
  assert.deepEqual(end([90, 40], [20, 100]), { winner: 0, reason: 'points' });
  assert.deepEqual(end([50, 50], [100, 20]), { winner: 0, reason: 'health' });
  assert.deepEqual(end([0, 0], [20, 100]), { winner: 1, reason: 'health' });
  assert.deepEqual(end([50, 50], [60, 60]), { winner: null, reason: 'draw' });
});

test('a level without capture_points.json keeps the single point and its rule', () => {
  const single = fixtureLevel({ sites: [BIG] });
  const m = createMatch(single, buildNavGrid(single), { mode: 'duel', combat: false });
  m.tanks = [createTank({ id: 90, side: 0, kind: 'light', x: BIG.x, z: BIG.z }), createTank({ id: 91, side: 1, kind: 'light', ...EAST })];
  m.tanks[0].hp = 10;
  assert.equal(m.capture.length, 1);
  run(m, steps(RULES.captureTime) + 1);
  assert.equal(m.capture[0].owner, 0);
  m.time = RULES.matchTime - SIM_DT / 2;
  run(m, 1);
  assert.deepEqual(m.score, [0, 0], 'the meter never runs');
  assert.deepEqual(m.result, { winner: 0, reason: 'plateau' }, 'the owner wins on time, despite less health');
});

test('statistics: seconds on points count once per side that holds a point', () => {
  const m = matchWith([{ side: 0, kind: 'light', ...WEST }, { side: 1, kind: 'light', ...EAST }]);
  own(m, [0, 0, 1]);
  run(m, steps(3));
  assert.ok(Math.abs(m.stats[0].points - 3) < 1e-9, `two points for 3 s: 3, not 6 (${m.stats[0].points})`);
  assert.ok(Math.abs(m.stats[1].points - 3) < 1e-9);
});
