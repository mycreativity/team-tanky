import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateMap } from '../src/sim/generator.js';
import { hexCenter, hexDistance, neighbors } from '../src/sim/hex.js';
import { canCross, indexOf, inBounds, terrainAt } from '../src/sim/hexmap.js';
import { TERRAIN } from '../src/sim/terrain.js';
import { buildHeightfield, sampleHeight } from '../src/world/heightfield.js';
import { buildGroundMap } from '../src/world/groundmap.js';
import {
  TANK_RADIUS, applyObstacles, buildNavGrid, nearestDrivable, regionAt, segmentClear, speedAt,
} from '../src/world/navgrid.js';
import { findNavPath } from '../src/sim/navpath.js';
import { scatterProps, PROP_KINDS } from '../src/world/scatter.js';
import { forEachNeighbourPair, grassMap, worldFrom } from './world-helpers.js';

// ---------------------------------------------------------------------------
// The plan's tests

const map = generateMap(7), hf = buildHeightfield(map), props = scatterProps(map, hf);

test('the same map gives the same placement, with ascending ids', () => {
  assert.deepEqual(scatterProps(map, hf), props);
  props.forEach((p, i) => assert.equal(p.id, i));
});

test('every forest hex has five to eight pines', () => {
  for (let i = 0; i < map.terrain.length; i++) if (map.terrain[i] === TERRAIN.FOREST) {
    const n = props.filter(p => p.col === i % map.cols && p.row === ((i / map.cols) | 0) && p.kind.startsWith('pine')).length;
    assert.ok(n >= 5 && n <= 8, `${i % map.cols},${(i / map.cols) | 0}: ${n}`);
  }
});

test('nothing floats; only boulders by a rocky coast stand in the water', () => {
  for (const p of props) {
    assert.ok(Math.abs(p.y - sampleHeight(hf, p.x, p.z)) < 0.01);
    if (p.y > 0) continue;
    assert.ok(p.kind.startsWith('stone') || p.kind.startsWith('rock'), p.kind);
    assert.ok(p.y > -1.5);
    assert.ok(neighbors(p.col, p.row).some(n => terrainAt(map, n.col, n.row) === TERRAIN.ROCK) || terrainAt(map, p.col, p.row) === TERRAIN.ROCK);
  }
});

test('with obstacles, every crossing the hex map allows can still be driven', () => {
  const nav = buildNavGrid(map, hf, buildGroundMap(map)); applyObstacles(nav, props);
  forEachNeighbourPair(map, (a, b) => {
    if (canCross(map, a, b)) assert.ok(segmentClear(nav, hexCenter(a.col, a.row), hexCenter(b.col, b.row)), `${a.col},${a.row}`);
  });
  const p = findNavPath(nav, hexCenter(map.bases[0].col, map.bases[0].row), hexCenter(map.bases[1].col, map.bases[1].row));
  assert.ok(p);
});

test('a dense forest stops the tank, loose trees do not', () => {
  const nav = buildNavGrid(map, hf, buildGroundMap(map)); applyObstacles(nav, props);
  let inner = 0;
  for (let i = 0; i < map.terrain.length; i++) {
    const a = { col: i % map.cols, row: (i / map.cols) | 0 };
    if (map.terrain[i] !== TERRAIN.FOREST || !neighbors(a.col, a.row).every(n => terrainAt(map, n.col, n.row) === TERRAIN.FOREST)) continue;
    inner++; const c = hexCenter(a.col, a.row);
    assert.equal(findNavPath(nav, hexCenter(map.bases[0].col, map.bases[0].row), c), null);
  }
  assert.ok(inner > 0);
});

test('open terrain has bushes in clusters and no hex pattern', () => {
  const shrubs = props.filter(p => p.kind.startsWith('shrub') && terrainAt(map, p.col, p.row) === TERRAIN.GRASS);
  assert.ok(shrubs.length > 150);
  // decoration is not tied to hex corners or centres: distances to the own hex centre are spread out
  const d = shrubs.map(p => { const c = hexCenter(p.col, p.row); return Math.hypot(p.x - c.x, p.z - c.z); });
  assert.ok(d.filter(v => v < 3).length > shrubs.length * 0.1);
  assert.ok(d.filter(v => v > 5).length > shrubs.length * 0.1);
});

test('base sites are empty', () => {
  for (const base of map.bases) for (const p of props) assert.ok(hexDistance(base, p) > 3);
});

test('counts stay within what a phone can handle', () => {
  assert.ok(props.length > 1500 && props.length < 12000, `${props.length}`);
});

// ---------------------------------------------------------------------------
// Issue #10 criteria and controller rulings without a plan test

const kindOf = (p) => p.kind.replace(/_.*/, '');
const isInner = (col, row) => terrainAt(map, col, row) === TERRAIN.FOREST &&
  neighbors(col, row).every(n => terrainAt(map, n.col, n.row) === TERRAIN.FOREST);

test('every prop is well formed: known kind, own rotation and scale, blocks for all but stones', () => {
  const kinds = new Set(PROP_KINDS);
  for (const k of ['pine_a', 'pine_b', 'pine_c', 'pine_d', 'pine_e', 'shrub_a', 'shrub_b', 'rock_a', 'rock_b', 'rock_c', 'stone_a', 'stone_b']) {
    assert.ok(kinds.has(k), k);
  }
  for (const p of props) {
    assert.ok(kinds.has(p.kind), p.kind);
    for (const f of ['x', 'y', 'z', 'rot', 'scale', 'radius']) assert.ok(Number.isFinite(p[f]), `${p.id}.${f}`);
    assert.ok(p.rot >= 0 && p.rot < 2 * Math.PI);
    assert.ok(p.scale > 0 && p.radius > 0);
    assert.equal(typeof p.blocks, 'boolean');
    if (kindOf(p) === 'stone') assert.equal(p.blocks, false);
    if (kindOf(p) === 'pine' || kindOf(p) === 'rock') assert.equal(p.blocks, true);
    assert.ok(Array.isArray(p.tint) && p.tint.length === 3 && p.tint.every(Number.isFinite));
  }
  // rotations and scales differ from prop to prop
  assert.ok(new Set(props.map(p => p.rot.toFixed(6))).size > props.length * 0.95);
  assert.ok(new Set(props.map(p => p.scale.toFixed(3))).size > 200);
  // every kind is used
  for (const k of PROP_KINDS) assert.ok(props.some(p => p.kind === k), k);
});

test('obstacle radii: trunk 0.5, bush 0.7, rock from its footprint', () => {
  for (const p of props) {
    if (kindOf(p) === 'pine') assert.equal(p.radius, 0.5);
    if (kindOf(p) === 'shrub') assert.equal(p.radius, 0.7);
    if (kindOf(p) === 'rock') assert.ok(p.radius > 2 && p.radius < 12.5, `${p.radius}`);
  }
});

test('every tree has its own tint: brightness 0.85 to 1.1 with a small yellow or blue shift', () => {
  const pines = props.filter(p => kindOf(p) === 'pine');
  for (const p of pines) {
    const [r, g, b] = p.tint;
    const lum = (r + g + b) / 3;
    assert.ok(lum >= 0.84 && lum <= 1.11, `${lum}`);
    assert.ok(Math.abs(r - b) < 0.25 * lum, `${p.tint}`); // a small shift only
  }
  assert.ok(new Set(pines.map(p => p.tint.map(v => v.toFixed(6)).join())).size > pines.length * 0.9);
  assert.ok(pines.some(p => p.tint[0] > p.tint[2]) && pines.some(p => p.tint[0] < p.tint[2])); // both yellow and blue
});

test('forest pines stand within 5.5 m of the centre and at least 2.5 m apart', () => {
  const byHex = new Map();
  for (const p of props) if (kindOf(p) === 'pine' && terrainAt(map, p.col, p.row) === TERRAIN.FOREST) {
    const c = hexCenter(p.col, p.row);
    assert.ok(Math.hypot(p.x - c.x, p.z - c.z) <= 5.5 + 1e-9);
    const key = indexOf(map, p.col, p.row);
    if (!byHex.has(key)) byHex.set(key, []);
    byHex.get(key).push(p);
  }
  for (const list of byHex.values()) for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
    assert.ok(Math.hypot(list[i].x - list[j].x, list[i].z - list[j].z) >= 2.5 - 1e-9);
  }
});

test('forest groups: one dominant pine family, larger trees in the middle, bushes at the edge', () => {
  const POINTED = new Set(['pine_a', 'pine_b', 'pine_c']);
  const group = new Int32Array(map.terrain.length).fill(-1);
  let groups = 0, checked = 0;
  for (let i = 0; i < map.terrain.length; i++) {
    if (map.terrain[i] !== TERRAIN.FOREST || group[i] >= 0) continue;
    const id = groups++, stack = [i];
    group[i] = id;
    while (stack.length) {
      const o = stack.pop();
      for (const n of neighbors(o % map.cols, (o / map.cols) | 0)) {
        if (!inBounds(map, n.col, n.row)) continue;
        const k = indexOf(map, n.col, n.row);
        if (map.terrain[k] === TERRAIN.FOREST && group[k] < 0) { group[k] = id; stack.push(k); }
      }
    }
  }
  const pointed = new Array(groups).fill(0), total = new Array(groups).fill(0);
  let edgeShrubs = 0;
  for (const p of props) {
    if (terrainAt(map, p.col, p.row) !== TERRAIN.FOREST) continue;
    const g = group[indexOf(map, p.col, p.row)];
    if (kindOf(p) === 'shrub' && !isInner(p.col, p.row)) edgeShrubs++;
    if (kindOf(p) !== 'pine') continue;
    total[g]++;
    if (POINTED.has(p.kind)) pointed[g]++;
    if (isInner(p.col, p.row)) assert.ok(p.scale >= 1.0 && p.scale <= 1.2, `${p.scale}`);
    else assert.ok(p.scale >= 0.8 && p.scale <= 1.0, `${p.scale}`);
  }
  for (let g = 0; g < groups; g++) {
    if (total[g] < 10) continue;
    checked++;
    const share = Math.max(pointed[g], total[g] - pointed[g]) / total[g];
    assert.ok(share >= 0.75, `group ${g}: ${share}`);
  }
  assert.ok(checked > 3);
  // both families are used across groups
  assert.ok(pointed.some((n, g) => total[g] >= 10 && n / total[g] >= 0.75));
  assert.ok(pointed.some((n, g) => total[g] >= 10 && n / total[g] <= 0.25));
  assert.ok(edgeShrubs > 50, `${edgeShrubs}`);
});

test('rock hexes: one to three rocks that stay within 5.5 m of the centre, with stones around them', () => {
  let hexes = 0;
  for (let i = 0; i < map.terrain.length; i++) {
    if (map.terrain[i] !== TERRAIN.ROCK) continue;
    hexes++;
    const col = i % map.cols, row = (i / map.cols) | 0, c = hexCenter(col, row);
    const rocks = props.filter(p => kindOf(p) === 'rock' && p.col === col && p.row === row &&
      Math.hypot(p.x - c.x, p.z - c.z) <= 3.5 + 1e-9);
    assert.ok(rocks.length >= 1 && rocks.length <= 3, `${col},${row}: ${rocks.length}`);
    for (const r of rocks) assert.ok(Math.hypot(r.x - c.x, r.z - c.z) + r.radius <= 5.5 + 1e-9);
    const stones = props.filter(p => kindOf(p) === 'stone' && Math.hypot(p.x - c.x, p.z - c.z) <= 7.5);
    assert.ok(stones.length >= 3, `${col},${row}: ${stones.length} stones`);
  }
  assert.ok(hexes > 0);
});

test('rocky coast hexes get one or two boulders in the shallow water next to them', () => {
  const boulders = props.filter(p => kindOf(p) === 'rock' && p.y <= 0);
  let coast = 0;
  for (let i = 0; i < map.terrain.length; i++) {
    if (map.terrain[i] !== TERRAIN.ROCK) continue;
    const col = i % map.cols, row = (i / map.cols) | 0;
    if (!neighbors(col, row).some(n => terrainAt(map, n.col, n.row) === TERRAIN.SEA)) continue;
    coast++;
    const c = hexCenter(col, row);
    assert.ok(boulders.some(p => Math.hypot(p.x - c.x, p.z - c.z) < 16), `${col},${row}`);
  }
  assert.ok(coast > 0);
  assert.ok(boulders.length >= coast * 0.5 && boulders.length <= coast * 2, `${boulders.length} for ${coast}`);
  for (const p of boulders) assert.ok(p.y > -1.5 && p.y <= 0);
});

test('cliffs between land hexes carry rocks', () => {
  const cliffRocks = props.filter(p => kindOf(p) === 'rock' && p.y > 0 && terrainAt(map, p.col, p.row) !== TERRAIN.ROCK);
  assert.ok(cliffRocks.length > 10, `${cliffRocks.length}`);
});

test('open terrain: bushes come in clusters, more on grass than on sand, only stones on trails and mud', () => {
  const open = props.filter(p => [TERRAIN.SAND, TERRAIN.GRASS, TERRAIN.PATH, TERRAIN.MUD].includes(terrainAt(map, p.col, p.row)));
  for (const p of open) {
    const t = terrainAt(map, p.col, p.row);
    if (t === TERRAIN.PATH || t === TERRAIN.MUD) assert.ok(kindOf(p) === 'stone' || kindOf(p) === 'rock', `${p.kind} on ${t}`);
  }
  const shrubs = open.filter(p => kindOf(p) === 'shrub');
  const clustered = shrubs.filter(p => shrubs.some(q => q !== p && Math.hypot(p.x - q.x, p.z - q.z) < 4));
  assert.ok(clustered.length >= shrubs.length * 0.9, `${clustered.length} of ${shrubs.length}`);
  const perArea = (t) => {
    let hexes = 0;
    for (let i = 0; i < map.terrain.length; i++) if (map.terrain[i] === t) hexes++;
    return open.filter(p => kindOf(p) !== 'stone' && terrainAt(map, p.col, p.row) === t).length / hexes;
  };
  assert.ok(perArea(TERRAIN.GRASS) > perArea(TERRAIN.SAND) * 1.5);
  assert.ok(open.some(p => kindOf(p) === 'pine'), 'loose trees');
  assert.ok(open.some(p => kindOf(p) === 'stone' && terrainAt(map, p.col, p.row) === TERRAIN.PATH), 'stones on trails');
});

test('open ground with loose trees stays reachable', () => {
  const nav = buildNavGrid(map, hf, buildGroundMap(map)); applyObstacles(nav, props);
  const home = hexCenter(map.bases[0].col, map.bases[0].row);
  const region = regionAt(nav, home.x, home.z);
  assert.ok(region > 0);
  const loose = props.filter(p => kindOf(p) === 'pine' && terrainAt(map, p.col, p.row) === TERRAIN.GRASS);
  let near = 0;
  for (const p of loose) if (nearestDrivable(nav, p.x, p.z, p.radius + TANK_RADIUS + 3, region)) near++;
  assert.ok(loose.length > 0);
  assert.ok(near >= loose.length * 0.9, `${near} of ${loose.length}`);
});

test('applyObstacles blocks a circle of radius + tank radius around blocking props only', () => {
  const w = worldFrom(grassMap());
  const h = hexCenter(10, 6), { minX, minZ, cell } = w.nav;
  const c = { x: minX + Math.round((h.x - minX) / cell) * cell, z: minZ + Math.round((h.z - minZ) / cell) * cell }; // a cell centre
  const base = { kind: 'pine_a', col: 10, row: 6, y: 0, rot: 0, scale: 1, tint: [1, 1, 1] };
  applyObstacles(w.nav, [
    { ...base, id: 0, x: c.x, z: c.z, radius: 0.5, blocks: true },
    { ...base, id: 1, kind: 'stone_a', x: c.x + 30, z: c.z, radius: 0.4, blocks: false },
  ]);
  assert.equal(speedAt(w.nav, c.x, c.z), 0);
  assert.equal(speedAt(w.nav, c.x + 2, c.z), 0); // the next cell centre lies within 0.5 + 1.9
  assert.ok(speedAt(w.nav, c.x + 4, c.z) > 0);
  assert.ok(speedAt(w.nav, c.x + 30, c.z) > 0); // stones do not block
  assert.equal(regionAt(w.nav, c.x, c.z), 0); // regions were relabelled
});

test('a different seed gives a different placement', () => {
  const m = generateMap(8), h = buildHeightfield(m);
  const other = scatterProps(m, h);
  assert.notDeepEqual(other.slice(0, 50), props.slice(0, 50));
});
