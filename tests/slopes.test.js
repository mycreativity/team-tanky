// Slopes (polish task 18): uphill slows a tank by the grade along its heading, measured from
// sampleHeight at the nose and the tail of its hull (drive.js uphillAt): its speed is
// multiplied by max(RULES.uphillMin, 1 - uphillK * grade); flat ground and downhill 1. The
// heavy's uphillK is 1.25 times the light's. The router (navpath.js) costs a step with the
// same factor, so a route goes round a steep hill when that is quicker, and its estimate stays
// admissible.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNavGrid, speedAt } from '../src/world/navgrid.js';
import { createTank, createTrackLog, gradeAt, planRoute, routeProfile, stepDrive, uphillAt } from '../src/sim/drive.js';
import { findNavPath, segmentTime, uphillFactor } from '../src/sim/navpath.js';
import { RULES } from '../src/sim/rules.js';
import { fixtureLevel } from './helpers/level_fixture.js';

const Z = 141; // the line the tanks drive along
const RAMP = { x0: 150, x1: 250 }; // a ramp rising along +x between these, level beyond

/** The fixture with a ramp of `grade` across the whole island along x (flat grass elsewhere). */
function rampLevel(grade) {
  return fixtureLevel({ rise: false, pocket: false, shape: (x, z, h) => h + grade * (Math.min(RAMP.x1, Math.max(RAMP.x0, x)) - RAMP.x0) });
}

/** Drives a lone tank of `kind` from x0 to x1 along Z; returns its top speed between xa and xb. */
function topSpeed(level, kind, x0, x1, xa, xb) {
  const nav = buildNavGrid(level);
  const tank = createTank({ id: 1, side: 0, kind, x: x0, z: Z, heading: x1 > x0 ? 0 : Math.PI });
  // Straight up the ramp (the router would rather take a 40 % ramp at a slant).
  tank.path = [{ x: x1, z: Z }]; tank.dest = { x: x1, z: Z };
  const tracks = createTrackLog();
  let top = 0;
  for (let i = 0; i < 30 * 200 && tank.path; i++) {
    stepDrive(nav, tank, RULES[kind].speedFactor, [], tracks);
    if (tank.x >= Math.min(xa, xb) && tank.x <= Math.max(xa, xb)) top = Math.max(top, tank.speed);
  }
  assert.equal(tank.path, null, `the ${kind} arrives`);
  return { top, flat: speedAt(nav, x0, Z) * RULES[kind].speedFactor };
}

test('uphillFactor: 1 on flat ground and downhill, 1 - k * grade uphill, never below uphillMin', () => {
  assert.equal(uphillFactor(0, 1.6), 1);
  assert.equal(uphillFactor(-0.3, 1.6), 1);
  assert.ok(Math.abs(uphillFactor(0.1, 1.6) - 0.84) < 1e-9);
  assert.ok(Math.abs(uphillFactor(0.2, 1.6) - 0.68) < 1e-9, 'a 20 % grade drives at about 68 %');
  assert.equal(uphillFactor(0.9, 1.6), RULES.uphillMin, 'near MAX_SLOPE_TAN the tank crawls');
  assert.equal(RULES.uphillMin, 0.35);
  assert.equal(RULES.light.uphillK, 1.6);
  assert.ok(Math.abs(RULES.heavy.uphillK - 1.25 * RULES.light.uphillK) < 1e-9, 'the heavy feels it 1.25 times as much');
});

test('a tank on a ramp: speed on flat ground, uphill at 10 %, 20 % and 40 %, and downhill', () => {
  const rows = [];
  for (const kind of ['light', 'heavy', 'buggy']) {
    for (const grade of [0, 0.1, 0.2, 0.4]) {
      const level = rampLevel(grade);
      const up = topSpeed(level, kind, 110, 300, 185, 215);
      const want = up.flat * uphillFactor(grade, RULES[kind].uphillK);
      rows.push(`${kind} ${grade * 100} %: ${up.top.toFixed(2)} m/s (flat ${up.flat.toFixed(2)})`);
      assert.ok(Math.abs(up.top - want) < 0.02 * up.flat, `${kind} up ${grade * 100} %: ${up.top.toFixed(2)} m/s, want ${want.toFixed(2)}`);
      // The same ramp driven down: as fast as on flat ground.
      const down = topSpeed(level, kind, 300, 110, 215, 185);
      assert.ok(Math.abs(down.top - up.flat) < 0.02 * up.flat, `${kind} down ${grade * 100} %: ${down.top.toFixed(2)} m/s, want ${up.flat.toFixed(2)}`);
    }
  }
  console.log(`# ${rows.join('; ')}`);
});

test('heavy against light: the heavy loses more of its speed on the same grade', () => {
  const nav = buildNavGrid(rampLevel(0.2));
  const light = createTank({ id: 1, side: 0, kind: 'light', x: 200, z: Z, heading: 0 });
  const heavy = createTank({ id: 2, side: 0, kind: 'heavy', x: 200, z: Z, heading: 0 });
  assert.ok(Math.abs(gradeAt(nav, light) - 0.2) < 0.005 && Math.abs(gradeAt(nav, heavy) - 0.2) < 0.005, 'both read the 20 % grade');
  assert.ok(Math.abs(uphillAt(nav, light) - 0.68) < 0.01, `light ${uphillAt(nav, light).toFixed(3)}`);
  assert.ok(Math.abs(uphillAt(nav, heavy) - 0.6) < 0.01, `heavy ${uphillAt(nav, heavy).toFixed(3)}`);
  // Turned across the slope the grade is gone, turned down it the tank drives at full speed.
  light.heading = Math.PI / 2;
  assert.ok(Math.abs(gradeAt(nav, light)) < 0.005 && uphillAt(nav, light) === 1);
  light.heading = Math.PI;
  assert.equal(uphillAt(nav, light), 1);
});

test('the router goes round a steep hill when that is quicker, and over it costs more', () => {
  // A round hill 14 m high (steepest about 67 %, drivable) right on the line between a and b.
  const hill = { x: 240, z: Z, h: 14, r: 18 };
  const level = fixtureLevel({ rise: false, pocket: false, hills: [hill] });
  const nav = buildNavGrid(level);
  const a = { x: 160, z: Z }, b = { x: 320, z: Z };
  const route = findNavPath(nav, a, b, routeProfile('heavy'));
  const off = Math.max(...route.points.map((p) => Math.abs(p.z - Z)));
  const over = segmentTime(nav, a, b, routeProfile('heavy'));
  console.log(`# round the hill: ${route.cost.toFixed(1)} s, ${off.toFixed(0)} m off the line; straight over it ${over.toFixed(1)} s`);
  assert.ok(off > hill.r * 0.8, `the route bends round the hill (${off.toFixed(1)} m off the line)`);
  assert.ok(route.cost < over, 'and is quicker than straight over the top');
  // Without the uphill cost (k 0) the straight line is the fastest: one segment.
  const blind = findNavPath(nav, a, b, { uphillK: 0, waterFactor: 1 });
  assert.equal(blind.points.length, 2, 'blind to slopes the route runs straight over the hill');
  // The estimate never overestimates: no route beats the straight line at the fastest ground.
  assert.ok(route.cost >= Math.hypot(b.x - a.x, b.z - a.z) / 9);
  // A tank ordered there follows the bent route.
  const tank = createTank({ id: 1, side: 0, kind: 'heavy', x: a.x, z: a.z });
  assert.equal(planRoute(nav, tank, b.x, b.z).ok, true);
  assert.ok(Math.max(...tank.path.map((p) => Math.abs(p.z - Z))) > hill.r * 0.8, 'planRoute uses the uphill cost of the tank\'s kind');
});

test('the buggy keeps 82 % of its speed on a 20 % grade (the light tank 68 %)', () => {
  const nav = buildNavGrid(rampLevel(0.2));
  const buggy = createTank({ id: 1, side: 0, kind: 'buggy', x: 200, z: Z, heading: 0 });
  assert.ok(Math.abs(uphillAt(nav, buggy) - 0.82) < 0.01, `buggy ${uphillAt(nav, buggy).toFixed(3)}`);
});
