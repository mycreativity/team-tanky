import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stepCost, findPath } from '../src/sim/pathfind.js';
import { createMap, indexOf, terrainAt } from '../src/sim/hexmap.js';
import { HEX_SPACING } from '../src/sim/hex.js';
import { TERRAIN, SPEED } from '../src/sim/terrain.js';

// Builds a small map from rows of terrain digits, and optional rows of level digits (default 1 on land).
function mapFrom(rows, levels) {
  const m = createMap(rows[0].length, rows.length, 1);
  rows.forEach((text, r) => [...text].forEach((ch, c) => {
    const t = Number(ch);
    m.terrain[indexOf(m, c, r)] = t;
    m.level[indexOf(m, c, r)] = t === TERRAIN.SEA ? 0 : levels ? Number(levels[r][c]) : 1;
  }));
  return m;
}

test('chooses the fastest route, not the shortest', () => {
  // straight line through mud (4), detour over path (3)
  const m = mapFrom(['2444442', '2333332', '0000000']);
  const p = findPath(m, { col: 0, row: 0 }, { col: 6, row: 0 });
  assert.ok(p.hexes.some((h) => h.row === 1));
  assert.ok(p.hexes.every((h) => terrainAt(m, h.col, h.row) !== TERRAIN.MUD));
});

test('goes around a cliff', () => {
  const m = mapFrom(['222', '222', '222'], ['141', '111', '111']);
  const p = findPath(m, { col: 0, row: 0 }, { col: 2, row: 0 });
  assert.ok(p);
  assert.ok(p.hexes.every((h) => !(h.col === 1 && h.row === 0)));
});

test('unreachable, impassable and out-of-bounds give null', () => {
  const m = mapFrom(['20002', '20002']);
  assert.equal(findPath(m, { col: 0, row: 0 }, { col: 4, row: 0 }), null); // unreachable
  assert.equal(findPath(m, { col: 0, row: 0 }, { col: 2, row: 0 }), null); // sea
  assert.equal(findPath(m, { col: 0, row: 0 }, { col: 40, row: 0 }), null); // out of bounds
  assert.equal(findPath(m, { col: 40, row: 0 }, { col: 0, row: 0 }), null); // start out of bounds
  assert.equal(findPath(m, { col: 2, row: 0 }, { col: 0, row: 0 }), null); // start impassable
});

test('from equal to to gives a single hex at no cost', () => {
  const m = mapFrom(['222']);
  assert.deepEqual(findPath(m, { col: 1, row: 0 }, { col: 1, row: 0 }), { hexes: [{ col: 1, row: 0 }], cost: 0 });
});

test('cost is the sum of the steps', () => {
  const m = mapFrom(['2222']);
  const p = findPath(m, { col: 0, row: 0 }, { col: 3, row: 0 });
  assert.ok(Math.abs(p.cost - 3 * HEX_SPACING / SPEED[TERRAIN.GRASS]) < 1e-9);
  assert.deepEqual(p.hexes[0], { col: 0, row: 0 });
  assert.deepEqual(p.hexes.at(-1), { col: 3, row: 0 });
  let sum = 0;
  for (let i = 1; i < p.hexes.length; i++) sum += stepCost(m, p.hexes[i - 1], p.hexes[i]);
  assert.ok(Math.abs(p.cost - sum) < 1e-9);
});

test('step cost is half a hex at each terrain speed', () => {
  const m = mapFrom(['23']);
  const expected = (HEX_SPACING / 2) / SPEED[TERRAIN.GRASS] + (HEX_SPACING / 2) / SPEED[TERRAIN.PATH];
  assert.ok(Math.abs(stepCost(m, { col: 0, row: 0 }, { col: 1, row: 0 }) - expected) < 1e-9);
});

test('blocked hexes are avoided', () => {
  const m = mapFrom(['222', '222']);
  const p = findPath(m, { col: 0, row: 0 }, { col: 2, row: 0 }, { blocked: new Set([indexOf(m, 1, 0)]) });
  assert.ok(p);
  assert.ok(p.hexes.every((h) => !(h.col === 1 && h.row === 0)));
});

test('a blocked destination or a fully blocked route gives null', () => {
  const m = mapFrom(['222']);
  assert.equal(findPath(m, { col: 0, row: 0 }, { col: 2, row: 0 }, { blocked: new Set([indexOf(m, 2, 0)]) }), null);
  assert.equal(findPath(m, { col: 0, row: 0 }, { col: 2, row: 0 }, { blocked: new Set([indexOf(m, 1, 0)]) }), null);
});
