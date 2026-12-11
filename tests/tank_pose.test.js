import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lerpAngle, tankPose } from '../src/render/tank_pose.js';

const DIMS = { length: 6, width: 3.2 };
const near = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps;
const still = (x, z, heading, turret = heading) => ({ x, z, heading, turret, prevX: x, prevZ: z, prevHeading: heading, prevTurret: turret });

test('lerpAngle takes the shorter way round', () => {
  assert.ok(near(lerpAngle(0, 1, 0.5), 0.5));
  // From just below +pi to just above -pi: across pi, not back through 0.
  assert.ok(near(lerpAngle(3.0, -3.0, 0.5), Math.PI, 1e-9) || near(lerpAngle(3.0, -3.0, 0.5), -Math.PI, 1e-9));
  assert.ok(near(lerpAngle(-3.0, 3.0, 0.5), -Math.PI, 1e-9));
  assert.ok(near(lerpAngle(0.1, 2 * Math.PI - 0.1, 0.5), 0, 1e-9));
});

test('tankPose interpolates position, heading and turret by alpha', () => {
  const u = { x: 10, z: 20, heading: 1, turret: 2, prevX: 8, prevZ: 16, prevHeading: 0.5, prevTurret: 1 };
  const p = tankPose(u, 0.25, () => 3, DIMS);
  assert.ok(near(p.x, 8.5) && near(p.z, 17) && near(p.y, 3));
  assert.ok(near(p.heading, 0.625) && near(p.turret, 1.25));
  assert.deepEqual(tankPose(u, 1, () => 0, DIMS).x, 10);
  assert.equal(tankPose(u, 7, () => 0, DIMS).x, 10, 'alpha is clamped');
});

test('on flat ground the hull stands upright', () => {
  const p = tankPose(still(0, 0, 0.7), 1, () => 5, DIMS);
  assert.ok(near(p.normal.x, 0) && near(p.normal.y, 1) && near(p.normal.z, 0));
  assert.equal(p.y, 5);
});

test('on a slope rising along +x the hull pitches with it, whatever its heading', () => {
  const slope = 0.3; // y = 0.3 x
  const ground = (x) => slope * x;
  const expect = { x: -slope / Math.hypot(slope, 1), y: 1 / Math.hypot(slope, 1) };
  for (const heading of [0, Math.PI / 2, Math.PI, -2.2]) {
    const p = tankPose(still(10, 4, heading), 1, ground, DIMS);
    assert.ok(near(p.normal.x, expect.x, 1e-9) && near(p.normal.y, expect.y, 1e-9) && near(p.normal.z, 0, 1e-9),
      `heading ${heading}: ${JSON.stringify(p.normal)}`);
    assert.ok(near(p.y, 3, 1e-9));
  }
});

test('on a crest the hull rests on its middle, in a dip on its ends', () => {
  const crest = (x) => 10 - Math.abs(x); // ridge along z at x = 0
  assert.equal(tankPose(still(0, 0, 0), 1, crest, DIMS).y, 10);
  const dip = (x) => Math.abs(x);
  assert.equal(tankPose(still(0, 0, 0), 1, dip, DIMS).y, 1.5); // mean of 3, 3, 0, 0
});

test('#143 recoilDip: a quick dip of about 0.15 m that is gone after 0.25 s, none before the shot', async () => {
  const { recoilDip, RECOIL_DIP } = await import('../src/render/tank_pose.js');
  assert.equal(RECOIL_DIP.depth, 0.15);
  assert.equal(RECOIL_DIP.time, 0.25);
  assert.equal(recoilDip(-0.1), 0);
  assert.equal(recoilDip(0.25), 0);
  assert.equal(recoilDip(Infinity), 0);
  let max = 0, at = 0;
  for (let t = 0; t < 0.25; t += 0.005) { const d = recoilDip(t); if (d > max) { max = d; at = t; } }
  assert.ok(max > 0.12 && max <= 0.15, `depth ${max}`);
  assert.ok(at < 0.08, 'quick: deepest early, then easing back');
});
