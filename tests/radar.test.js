// Issue #390: the Owl's beam as pure functions of the match's time (src/sim/radar.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { beamAngle, beamPassed } from '../src/sim/radar.js';
import { SIM_DT } from '../src/sim/drive.js';

const TURN = 3, RADAR = { x: 12, z: -7 };
const standing = (deg) => () => ({ x: RADAR.x + 40 * Math.cos((deg * Math.PI) / 180), z: RADAR.z + 40 * Math.sin((deg * Math.PI) / 180) });
const orbit = ({ r, speed, dir }) => (t) => ({ x: RADAR.x + r * Math.cos((dir * speed * t) / r), z: RADAR.z + r * Math.sin((dir * speed * t) / r) });

/** The times at which the beam passes a unit whose place is `at(time)`, over `seconds`; the time is summed step by step, as match.time is. */
function passTimes(at, seconds) {
  const out = [];
  let time = 0, prev = at(0);
  for (let i = 0; i < Math.round(seconds / SIM_DT); i++) {
    time += SIM_DT;
    const p = at(time);
    if (beamPassed(RADAR, { x: p.x, z: p.z, prevX: prev.x, prevZ: prev.z }, time, SIM_DT, TURN)) out.push(time);
    prev = p;
  }
  return out;
}
const passes = (at, seconds) => passTimes(at, seconds).length;

test('beamAngle: a heading in [0, 2 pi), one even turn every `turn` seconds', () => {
  assert.equal(beamAngle(0, 3), 0);
  assert.ok(Math.abs(beamAngle(0.75, 3) - Math.PI / 2) < 1e-12);
  assert.ok(Math.abs(beamAngle(302.25, 3) - 1.5 * Math.PI) < 1e-9, 'late in a match');
  for (let i = 0; i < 20000; i++) { const a = beamAngle(i * SIM_DT, 3); assert.ok(a >= 0 && a < 2 * Math.PI, `${i}: ${a}`); }
});

test('a standing unit is passed once a turn, at any angle', () => {
  for (let k = 0; k < 360; k++) assert.equal(passes(standing(k), 30), 10, `${k} degrees`); // turn 3 s, 30 s; angle 0 is the wrap
});

test('a unit driving with or against the beam is never passed twice within half a turn, nor missed for two turns', () => {
  for (const dir of [1, -1]) { const at = passTimes(orbit({ r: 40, speed: 12.6, dir }), 60); assert.ok(at.length > 15); for (let i = 1; i < at.length; i++) assert.ok(at[i] - at[i - 1] > 1.5 && at[i] - at[i - 1] < 6); }
});
