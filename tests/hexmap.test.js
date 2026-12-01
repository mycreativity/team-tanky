import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_LEVEL, LEVEL_HEIGHT, MAP_FORMAT, MAP_VERSION,
  createMap, inBounds, indexOf, terrainAt, levelAt, elevationOf, canCross,
  serializeMap, parseMap,
} from '../src/sim/hexmap.js';
import { TERRAIN } from '../src/sim/terrain.js';

test('saving and loading gives the same map', () => {
  const m = createMap(8, 6, 99);
  m.terrain[indexOf(m, 3, 2)] = TERRAIN.MUD; m.level[indexOf(m, 3, 2)] = 2;
  m.bases = [{ col: 1, row: 1 }, { col: 6, row: 4 }];
  const back = parseMap(serializeMap(m));
  assert.equal(back.cols, 8);
  assert.equal(back.rows, 6);
  assert.deepEqual([...back.terrain], [...m.terrain]);
  assert.deepEqual([...back.level], [...m.level]);
  assert.deepEqual(back.bases, m.bases);
  assert.equal(back.seed, 99);
  assert.equal(serializeMap(back), serializeMap(m));
});

test('a new map is all sea at level 0 with the documented constants', () => {
  const m = createMap(5, 4, 3);
  assert.ok(m.terrain instanceof Uint8Array && m.level instanceof Uint8Array);
  assert.equal(m.terrain.length, 20);
  assert.ok(m.terrain.every((t) => t === TERRAIN.SEA) && m.level.every((l) => l === 0));
  assert.equal(MAX_LEVEL, 6);
  assert.equal(LEVEL_HEIGHT, 4);
  assert.equal(MAP_FORMAT, 'team-tanky-map');
  assert.equal(MAP_VERSION, 1);
  assert.equal(m.bases.length, 2);
});

test('bounds, index, and out-of-map lookups', () => {
  const m = createMap(5, 4, 1);
  m.terrain[indexOf(m, 2, 3)] = TERRAIN.GRASS; m.level[indexOf(m, 2, 3)] = 3;
  assert.equal(indexOf(m, 2, 3), 3 * 5 + 2);
  assert.equal(inBounds(m, 4, 3), true);
  for (const [c, r] of [[-1, 0], [0, -1], [5, 0], [0, 4]]) {
    assert.equal(inBounds(m, c, r), false);
    assert.equal(terrainAt(m, c, r), TERRAIN.SEA);
    assert.equal(levelAt(m, c, r), 0);
  }
  assert.equal(terrainAt(m, 2, 3), TERRAIN.GRASS);
  assert.equal(levelAt(m, 2, 3), 3);
});

test('elevation: deep sea, shallow coast, land by level', () => {
  const m = createMap(7, 5, 1);
  m.terrain[indexOf(m, 3, 2)] = TERRAIN.GRASS; m.level[indexOf(m, 3, 2)] = 1;
  m.terrain[indexOf(m, 4, 2)] = TERRAIN.ROCK; m.level[indexOf(m, 4, 2)] = 3;
  assert.equal(elevationOf(m, 0, 0), -3);
  assert.equal(elevationOf(m, 2, 2), -1.5); // sea next to land
  assert.equal(elevationOf(m, 3, 2), 1.2);
  assert.ok(Math.abs(elevationOf(m, 4, 2) - 9.2) < 1e-9);
  assert.equal(elevationOf(m, -5, -5), -3); // outside the map
});

test('cliff: two levels apart cannot be crossed', () => {
  const m = createMap(4, 4, 1);
  for (const [c, l] of [[0, 1], [1, 2], [2, 4]]) { m.terrain[indexOf(m, c, 0)] = TERRAIN.GRASS; m.level[indexOf(m, c, 0)] = l; }
  assert.equal(canCross(m, { col: 0, row: 0 }, { col: 1, row: 0 }), true);
  assert.equal(canCross(m, { col: 1, row: 0 }, { col: 2, row: 0 }), false);
  assert.equal(canCross(m, { col: 2, row: 0 }, { col: 3, row: 0 }), false); // sea
  assert.equal(canCross(m, { col: 0, row: 0 }, { col: 2, row: 0 }), false); // not neighbours
  assert.equal(canCross(m, { col: 2, row: 0 }, { col: 3, row: 0 }), false);
});

test('cannot cross to or from out of bounds, forest or rock', () => {
  const m = createMap(4, 4, 1);
  for (const c of [0, 1, 2]) { m.terrain[indexOf(m, c, 0)] = TERRAIN.GRASS; m.level[indexOf(m, c, 0)] = 1; }
  m.terrain[indexOf(m, 1, 0)] = TERRAIN.FOREST;
  assert.equal(canCross(m, { col: 0, row: 0 }, { col: 1, row: 0 }), false);
  assert.equal(canCross(m, { col: 1, row: 0 }, { col: 2, row: 0 }), false);
  assert.equal(canCross(m, { col: 0, row: 0 }, { col: -1, row: 0 }), false);
});

test('broken maps give a clear error', () => {
  const good = JSON.parse(serializeMap(createMap(4, 3, 1)));
  const without = (key) => { const c = { ...good }; delete c[key]; return JSON.stringify(c); };
  const cases = [
    'not json',
    '[]',
    'null',
    '42',
    JSON.stringify({ ...good, format: 'something else' }),
    JSON.stringify({ ...good, version: 2 }),
    JSON.stringify({ ...good, terrain: good.terrain.slice(1) }),
    JSON.stringify({ ...good, terrain: ['00', ...good.terrain.slice(1)] }),
    JSON.stringify({ ...good, terrain: ['9000', ...good.terrain.slice(1)] }),
    JSON.stringify({ ...good, terrain: ['x000', ...good.terrain.slice(1)] }),
    JSON.stringify({ ...good, level: good.level.slice(1) }),
    JSON.stringify({ ...good, level: [...good.level, '0000'] }),
    JSON.stringify({ ...good, level: ['7000', ...good.level.slice(1)] }),
    JSON.stringify({ ...good, bases: [[0, 0]] }),
    JSON.stringify({ ...good, bases: [[0, 0], [99, 99]] }),
    JSON.stringify({ ...good, bases: [[0, 0], [1.5, 1]] }),
    JSON.stringify({ ...good, bases: 'nope' }),
    without('bases'),
    without('terrain'),
    without('level'),
    without('cols'),
    JSON.stringify({ ...good, cols: 0 }),
    JSON.stringify({ ...good, seed: 'abc' }),
  ];
  for (const text of cases) {
    assert.throws(() => parseMap(text), /^Error: Invalid map: /, text.slice(0, 60));
  }
});

test('error messages say what and where', () => {
  const good = JSON.parse(serializeMap(createMap(4, 3, 1)));
  assert.throws(() => parseMap(JSON.stringify({ ...good, terrain: ['0000', '0900', '0000'] })), /terrain row 1/);
  assert.throws(() => parseMap(JSON.stringify({ ...good, bases: [[0, 0], [99, 99]] })), /base 1/);
});
