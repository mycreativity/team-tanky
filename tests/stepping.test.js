import './helpers/old_opening.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNavGrid } from '../src/world/navgrid.js';
import { SIM_DT } from '../src/sim/drive.js';
import { createMatch, orderMove, stepMatch } from '../src/sim/match.js';
import { keepStepping, stillAt, STILL_SLEEP } from '../src/sim/stepping.js';
import { fixtureLevel } from './helpers/level_fixture.js';

const level = fixtureLevel();

/** Steps `match` while keepStepping says so, at most `seconds`; returns the match time it stopped at (or reached). */
function runWhileBusy(match, still, seconds) {
  for (let i = 0; i < Math.round(seconds / SIM_DT); i++) {
    if (!keepStepping(match, still)) return match.time;
    stepMatch(match);
  }
  return match.time;
}

test('a duel steps with nobody driving, all the way to its result, and then stops', () => {
  const m = createMatch(level, buildNavGrid(level), { mode: 'duel', opening: false, seed: 1 });
  const still = stillAt(m);
  // Nobody moves for far longer than the sandbox's safety net: the clock still runs.
  assert.equal(runWhileBusy(m, still, STILL_SLEEP * 3) >= STILL_SLEEP * 3 - SIM_DT, true, 'the duel clock runs');
  assert.equal(keepStepping(m, still), true);
  m.result = { winner: 0, reason: 'eliminated' }; // the deciding step
  assert.equal(keepStepping(m, still), false, 'no stepping after the result');
});

test('a sandbox match steps while a tank drives, and sleeps when everything is still', () => {
  const m = createMatch(level, buildNavGrid(level), { mode: 'sandbox', opening: false, seed: 1, combat: false });
  const still = stillAt(m);
  assert.equal(keepStepping(m, still), false, 'nothing to do at the start');
  const t = m.tanks.find((u) => u.side === 0);
  const x0 = t.x;
  assert.equal(orderMove(m, 0, [t.id], t.x + 30, t.z).ok, true);
  stillAt(m, still); // the order wakes the page
  const stopped = runWhileBusy(m, still, 60);
  assert.ok(stopped > 1 && stopped < 60, `drove, arrived, slept at ${stopped.toFixed(1)} s`);
  assert.ok(t.x - x0 > 20, `the tank drove: ${(t.x - x0).toFixed(1)} m`);
  assert.equal(keepStepping(m, still), false, 'and stays asleep');
});

test('the safety net: a sandbox match whose tank keeps a route but never moves sleeps after STILL_SLEEP', () => {
  const m = createMatch(level, buildNavGrid(level), { mode: 'sandbox', opening: false, seed: 1, combat: false });
  const t = m.tanks[0];
  // A liveness bug: a route that never makes the tank move (frozen pose, a path left over).
  t.path = [{ x: t.x + 50, z: t.z }];
  const still = stillAt(m);
  for (let steps = 0; steps < Math.round((STILL_SLEEP * 3) / SIM_DT); steps++) {
    if (!keepStepping(m, still)) break;
    m.time += SIM_DT; // the rules frozen: time passes, no pose changes
  }
  assert.ok(Math.abs(m.time - STILL_SLEEP) <= 2 * SIM_DT, `slept after ${m.time.toFixed(2)} s`);
});
