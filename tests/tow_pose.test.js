import { test } from 'node:test';
import assert from 'node:assert/strict';
import { towedPose } from '../src/render/tank_pose.js';

const near = (a, b) => Math.abs(a - b) < 1e-9;
const salvage = (tow) => ({ id: 1, side: 0, kind: 'salvage', x: 0, z: 0, heading: 0, tow });

test('towedPose is null without a tow', () => {
  assert.equal(towedPose(salvage(null), 1), null);
  assert.equal(towedPose({ ...salvage(), tow: undefined }, 1), null);
});

test('towedPose is the tow pose of the unit (a trailer pose, not straight behind the tank)', () => {
  const p = towedPose(salvage({ id: 9, side: 1, kind: 'heavy', x: 92.7, z: 53, heading: 0.4 }), 1);
  assert.ok(near(p.x, 92.7) && near(p.z, 53) && near(p.heading, 0.4), JSON.stringify(p));
});

test('with prev* it is interpolated by alpha, angles the short way round', () => {
  const tow = { id: 9, side: 1, kind: 'heavy', x: 10, z: 20, heading: -3, prevX: 0, prevZ: 0, prevHeading: 3 };
  const p = towedPose(salvage(tow), 0.5);
  assert.ok(near(p.x, 5) && near(p.z, 10), JSON.stringify(p));
  assert.ok(near(Math.abs(p.heading), Math.PI), JSON.stringify(p));
  assert.ok(near(towedPose(salvage(tow), 0).x, 0));
});
