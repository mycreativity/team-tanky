import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  HEX_SIZE, HEX_SPACING, ROW_SPACING,
  hexCenter, worldToHex, neighbors, hexDistance, hexCorners, edgeMidpoint,
} from '../src/sim/hex.js';
import { TERRAIN, SPEED, isPassable, TERRAIN_NAMES } from '../src/sim/terrain.js';

test('round trip: the centre of every hex belongs to that hex', () => {
  for (let row = 0; row < 50; row++) for (let col = 0; col < 80; col++) {
    const c = hexCenter(col, row);
    assert.deepEqual(worldToHex(c.x, c.z), { col, row });
    assert.deepEqual(worldToHex(c.x + 3, c.z - 3), { col, row });
  }
});

test('six neighbours at exactly one hex spacing', () => {
  for (const [col, row] of [[10, 10], [10, 11], [0, 0]]) {
    const c = hexCenter(col, row);
    const ns = neighbors(col, row);
    assert.equal(ns.length, 6);
    for (const n of ns) {
      const p = hexCenter(n.col, n.row);
      assert.ok(Math.abs(Math.hypot(p.x - c.x, p.z - c.z) - HEX_SPACING) < 1e-9);
      assert.equal(hexDistance({ col, row }, n), 1);
    }
  }
});

test('neighbour order is E, NE, NW, W, SW, SE', () => {
  const c = hexCenter(10, 10);
  const dirs = neighbors(10, 10).map((n) => {
    const p = hexCenter(n.col, n.row);
    // angle counter-clockwise on the map with N up, in degrees 0..359
    return (Math.round(Math.atan2(-(p.z - c.z), p.x - c.x) * 180 / Math.PI) + 360) % 360;
  });
  assert.deepEqual(dirs, [0, 60, 120, 180, 240, 300]);
});

test('hex constants match the design', () => {
  assert.equal(HEX_SIZE, 7);
  assert.ok(Math.abs(HEX_SPACING - 7 * Math.sqrt(3)) < 1e-12);
  assert.equal(ROW_SPACING, 10.5);
  assert.deepEqual(hexCenter(0, 1), { x: 0.5 * HEX_SPACING, z: ROW_SPACING });
});

test('distance over several hexes', () => {
  assert.equal(hexDistance({ col: 0, row: 0 }, { col: 5, row: 0 }), 5);
  assert.equal(hexDistance({ col: 0, row: 0 }, { col: 0, row: 4 }), 4);
});

test('corners lie HEX_SIZE from the centre', () => {
  const c = hexCenter(4, 7);
  const corners = hexCorners(4, 7);
  assert.equal(corners.length, 6);
  for (const p of corners) assert.ok(Math.abs(Math.hypot(p.x - c.x, p.z - c.z) - HEX_SIZE) < 1e-9);
});

test('edge midpoint lies half a spacing from both centres', () => {
  const a = { col: 4, row: 7 }, b = neighbors(4, 7)[1];
  const m = edgeMidpoint(a, b);
  const ca = hexCenter(a.col, a.row), cb = hexCenter(b.col, b.row);
  assert.ok(Math.abs(Math.hypot(m.x - ca.x, m.z - ca.z) - HEX_SPACING / 2) < 1e-9);
  assert.ok(Math.abs(Math.hypot(m.x - cb.x, m.z - cb.z) - HEX_SPACING / 2) < 1e-9);
});

test('speed order matches the design', () => {
  assert.ok(SPEED[TERRAIN.PATH] > SPEED[TERRAIN.GRASS]);
  assert.ok(SPEED[TERRAIN.GRASS] > SPEED[TERRAIN.SAND]);
  assert.ok(SPEED[TERRAIN.SAND] > SPEED[TERRAIN.MUD]);
  for (const t of [TERRAIN.SEA, TERRAIN.FOREST, TERRAIN.ROCK]) assert.equal(isPassable(t), false);
  for (const t of [TERRAIN.SAND, TERRAIN.GRASS, TERRAIN.PATH, TERRAIN.MUD]) assert.equal(isPassable(t), true);
});

test('terrain numbers, speeds and names', () => {
  assert.deepEqual(SPEED, [0, 5, 7, 9, 2.5, 0, 0]);
  assert.deepEqual(TERRAIN_NAMES, ['Sea', 'Sand', 'Grass', 'Path', 'Mud', 'Forest', 'Rock']);
  assert.deepEqual(Object.values(TERRAIN), [0, 1, 2, 3, 4, 5, 6]);
});
