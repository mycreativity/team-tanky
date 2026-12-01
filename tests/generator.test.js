import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateMap, generateMapDetailed, checkRules } from '../src/sim/generator.js';
import { createMap, indexOf, serializeMap, terrainAt } from '../src/sim/hexmap.js';
import { TERRAIN } from '../src/sim/terrain.js';
import { HEX_SPACING, hexCenter, hexDistance, neighbors } from '../src/sim/hex.js';

test('the same seed gives exactly the same map', () => {
  assert.equal(serializeMap(generateMap(7)), serializeMap(generateMap(7)));
  assert.notEqual(serializeMap(generateMap(7)), serializeMap(generateMap(8)));
});

test('default size', () => {
  const m = generateMap(7);
  assert.equal(m.cols, 80); assert.equal(m.rows, 50); assert.equal(m.seed, 7);
});

test('generateMap returns the map of generateMapDetailed', () => {
  assert.equal(serializeMap(generateMap(11)), serializeMap(generateMapDetailed(11).map));
});

test('200 seeds meet all rules, on a real attempt (no fewest-violations fallback)', () => {
  for (let seed = 0; seed < 200; seed++) {
    const onAttempt = (k, broken, map, error) => assert.equal(error, null, `seed ${seed} attempt ${k} threw: ${error}`);
    const { map, fallback } = generateMapDetailed(seed, { onAttempt });
    assert.equal(fallback, false, `seed ${seed} needed the fallback`);
    assert.equal(map.seed, seed);
    assert.deepEqual(checkRules(map), [], `seed ${seed}`);
  }
});

test('checkRules reports a broken map', () => {
  const m = generateMap(7);
  m.terrain[indexOf(m, m.bases[0].col, m.bases[0].row)] = TERRAIN.ROCK;
  assert.ok(checkRules(m).includes('bases'));
  assert.ok(checkRules(createMap(80, 50, 1)).includes('one-island'));
});

test('checkRules on an all-sea map reports every rule and does not throw', () => {
  const broken = checkRules(createMap(80, 50, 1));
  for (const rule of ['one-island', 'bases', 'path', 'two-routes', 'fair', 'variety']) {
    assert.ok(broken.includes(rule), rule);
  }
});

test('checkRules reports land on the sea border', () => {
  const m = generateMap(7);
  m.terrain[indexOf(m, 1, 25)] = TERRAIN.GRASS;
  m.level[indexOf(m, 1, 25)] = 1;
  assert.ok(checkRules(m).includes('sea-border'));
});

test('checkRules reports a cut path', () => {
  const m = generateMap(7);
  for (let i = 0; i < m.terrain.length; i++) if (m.terrain[i] === TERRAIN.PATH) m.terrain[i] = TERRAIN.GRASS;
  assert.ok(checkRules(m).includes('path'));
});

test('checkRules reports too little forest', () => {
  const m = generateMap(7);
  for (let i = 0; i < m.terrain.length; i++) if (m.terrain[i] === TERRAIN.FOREST) m.terrain[i] = TERRAIN.GRASS;
  assert.ok(checkRules(m).includes('variety'));
});

test('generateMap never throws, also for odd seeds and sizes', () => {
  for (const seed of [0, 0xffffffff, 123456789]) assert.equal(generateMap(seed).seed, seed);
  const small = generateMap(3, { cols: 20, rows: 12 });
  assert.equal(small.cols, 20); assert.equal(small.rows, 12);
  const odd = generateMap(5, { cols: -4, rows: 1.5 });
  assert.equal(odd.cols, 80); assert.equal(odd.rows, 50);
});

test('checkRules reports unfair base sites', () => {
  const m = generateMap(7);
  // wall in base 0 with rock just outside its site: no way out, and little open ground
  for (let r = 0; r < m.rows; r++) {
    for (let c = 0; c < m.cols; c++) {
      const d = hexDistance(m.bases[0], { col: c, row: r });
      if (d >= 4 && d <= 6 && m.terrain[indexOf(m, c, r)] !== TERRAIN.SEA) m.terrain[indexOf(m, c, r)] = TERRAIN.ROCK;
    }
  }
  const broken = checkRules(m);
  assert.ok(broken.includes('fair'));
  assert.ok(broken.includes('two-routes'));
});

// Steps from each land hex to the sea (1 = on the coast), 0 for sea.
function coastDistances(m) {
  const land = (c, r) => terrainAt(m, c, r) !== TERRAIN.SEA;
  const dist = new Int32Array(m.cols * m.rows);
  const queue = [];
  for (let r = 0; r < m.rows; r++) {
    for (let c = 0; c < m.cols; c++) {
      if (land(c, r) && neighbors(c, r).some((h) => !land(h.col, h.row))) { dist[indexOf(m, c, r)] = 1; queue.push({ col: c, row: r }); }
    }
  }
  for (let q = 0; q < queue.length; q++) {
    const h = queue[q];
    for (const n of neighbors(h.col, h.row)) {
      if (!land(n.col, n.row) || dist[indexOf(m, n.col, n.row)]) continue;
      dist[indexOf(m, n.col, n.row)] = dist[indexOf(m, h.col, h.row)] + 1;
      queue.push(n);
    }
  }
  return dist;
}

test('base sites lie near the island ends: within two hexes of the nearest valid site to column 10 / 70', () => {
  for (let seed = 0; seed < 60; seed++) {
    const m = generateMap(seed);
    const coast = coastDistances(m);
    m.bases.forEach((base, side) => {
      const target = hexCenter(side ? 70 : 10, 25);
      const away = (h) => { const p = hexCenter(h.col, h.row); return Math.hypot(p.x - target.x, p.z - target.z); };
      let nearest = Infinity;
      for (let r = 0; r < m.rows; r++) {
        for (let c = 0; c < m.cols; c++) {
          const inBand = side ? c > m.cols * 0.75 : c < m.cols * 0.25;
          if (inBand && coast[indexOf(m, c, r)] >= 5) nearest = Math.min(nearest, away({ col: c, row: r }));
        }
      }
      assert.ok(away(base) <= nearest + 2 * HEX_SPACING + 1e-6,
        `seed ${seed} base ${side}: ${((away(base) - nearest) / HEX_SPACING).toFixed(2)} hexes further than needed`);
    });
  }
});
