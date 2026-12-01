// Placement of trees, bushes and rocks: a deterministic list of props derived from the map.
//
// Prop = {id, kind, col, row, x, y, z, rot, scale, radius, blocks, tint}
//   id      index in the list, stable for the same map
//   kind    one of PROP_KINDS (a model name in assets/models/)
//   col,row the hex that contains (x, z) (worldToHex)
//   x,y,z   position in metres; y = sampleHeight(hf, x, z) exactly
//   rot     rotation around +Y in radians, [0, 2 pi)
//   scale   uniform scale of the model
//   radius  obstacle radius in metres: trunk 0.5, bush 0.7, rock the radius of its foot
//           (half the longer side of its footprint, times scale), stone 0.4 * scale
//   blocks  true when the prop is an obstacle for the tank (see applyObstacles in navgrid.js)
//   tint    [r, g, b] multiplier for the instance colour. Trees and bushes: brightness
//           0.85 to 1.1 with a small shift towards yellow (more red, less blue) or blue
//           (target T4). Rocks and stones: neutral grey, brightness 0.9 to 1.05.
//
// Placement (plan Task 10, issue #10):
//   - Forest hex: 5 to 8 pines within 5.5 m of the centre, at least 2.5 m apart: one within
//     0.9 m of the centre and the rest on a jittered ring 3.6 to 4.9 m out. Inner hexes (all
//     six neighbours forest) get 7 or 8 pines at scale 1.0-1.2, edge hexes 5 to 7 at 0.8-1.0
//     plus one or two bushes on the side facing open ground (target T5). Each connected
//     forest group has one dominant family (pointed pine_a-c or broad pine_d-e); a forest hex
//     has at most one tree of the other family, so the dominant one keeps at least 80 %.
//   - Rock hex: one to three rock_* centred within 3.5 m of the centre whose feet stay within
//     5.5 m, and three to eight stones around them (target K4). A rock hex on the coast gets
//     one or two boulders (small rock_*) in the shallow water beside it, y between -1.2 and
//     -0.3 (target K5): the only props that stand in the sea.
//   - Cliff (two land neighbours two or more levels apart): one or two rock_* on the shared
//     edge, half in the slope.
//   - Open terrain: a world-space grid of candidates (5 m, jittered) and a coarse density
//     noise, raised near forest and rock, chooses bush clusters of two to five, loose trees
//     and stones. More on grass than on sand, only stones on trails and mud. Nothing in the
//     sea, nothing below y = 0.3 and nothing within hex distance 3 of a base.
//
// Crossing guarantee: every cell touched by the straight line of a crossing canCross allows
// is protected. A prop from the cliff, coast or open-terrain rules whose obstacle circle
// (radius + TANK_RADIUS, the circle applyObstacles blocks) reaches a protected cell centre
// is not placed; a bush there is kept as decoration with blocks = false. This is the exact
// test, not a distance margin: segmentClear checks every touched cell, and a touched cell
// centre can be up to 1.41 m from the line. Forest and rock hex props need no check: a
// crossing line between two other hexes stays at least 10.5 m from their centre, while
// their obstacle circles plus the 1.41 m cell half-diagonal stay within 9.9 m of it (pines
// 5.5 + 2.4, edge bushes 5.9 + 2.6, rocks 5.5 + 1.9).
//
// All randomness comes from hash2 / mulberry32 seeded with the map seed, a salt per rule and
// the integer hex or grid coordinates.

import { hexCenter, hexDistance, neighbors, worldToHex } from '../sim/hex.js';
import { canCross, inBounds, indexOf, levelAt, terrainAt } from '../sim/hexmap.js';
import { fbm, hash2, mulberry32 } from '../sim/rng.js';
import { TERRAIN } from '../sim/terrain.js';
import { sampleHeight } from './heightfield.js';
import { TANK_RADIUS, forEachCellInCircle, forEachCellOnSegment } from './navgrid.js';

export const PROP_KINDS = [
  'pine_a', 'pine_b', 'pine_c', 'pine_d', 'pine_e',
  'shrub_a', 'shrub_b',
  'rock_a', 'rock_b', 'rock_c',
  'stone_a', 'stone_b',
];

const POINTED = ['pine_a', 'pine_b', 'pine_c'];
const BROAD = ['pine_d', 'pine_e'];
const SHRUBS = ['shrub_a', 'shrub_b'];
const ROCKS = ['rock_a', 'rock_b', 'rock_c'];
const STONES = ['stone_a', 'stone_b'];
// Half the longer side of each rock's footprint at scale 1 (Task 9: 12.5 x 9.6, 14.0 x 8.3, 13.0 x 10.6 m).
const ROCK_FOOT = { rock_a: 6.25, rock_b: 7.0, rock_c: 6.5 };

const TRUNK_RADIUS = 0.5, SHRUB_RADIUS = 0.7, STONE_RADIUS = 0.4;
const ROCK_SCALE_MIN = 0.5, ROCK_SCALE_MAX = 1.7;
const HEX_LIMIT = 5.5; // forest pines and rock-hex rocks stay this close to the centre
const BASE_CLEAR = 3; // nothing within this hex distance of a base
const LAND_MIN_Y = 0.3; // land props stand at least this high (the water lies at y = 0)
const BOULDER_TRIES = 24; // jittered tries per rocky coast hex
const BOULDER_GAP = 0.5; // a boulder may lean on the formation but not stand inside it
const OTHER_FAMILY_CHANCE = 0.5; // chance that a forest hex has one tree of the other family
const TWO_PI = Math.PI * 2;

// Salts per rule, so the streams differ.
const S_GROUP = 0x1f3a, S_FOREST = 0x2b71, S_ROCK = 0x3c55, S_COAST = 0x4d09, S_CLIFF = 0x5e83;
const S_OPEN = 0x6f27, S_NOISE = 0x7a41;

// Open terrain.
const OPEN_CELL = 5; // metres between candidates
const TREE_TRIES = 4; // spots tried per loose tree
const NOISE_SCALE = 90; // metres per unit of the density noise
const NEAR_FULL = 6, NEAR_ZERO = 26; // distance to forest/rock hex centres, metres
// Chances per candidate, before the density factor: bush cluster, loose tree, stone.
const OPEN_CHANCE = {
  [TERRAIN.GRASS]: [0.13, 0.06, 0.05],
  [TERRAIN.SAND]: [0.03, 0.004, 0.07],
  [TERRAIN.PATH]: [0, 0, 0.22],
  [TERRAIN.MUD]: [0, 0, 0.14],
};

function stream(seed, salt, a, b) {
  return mulberry32(Math.floor(hash2((seed ^ Math.imul(salt, 0x9e3779b1)) >>> 0, a, b) * 4294967296));
}

const pick = (list, r) => list[Math.min(list.length - 1, Math.floor(r * list.length))];
const lerp = (a, b, t) => a + (b - a) * t;
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

function greenTint(rnd) {
  const b = 0.85 + rnd() * 0.25, s = rnd() * 2 - 1; // s > 0 yellow, s < 0 blue
  return [b * (1 + 0.05 * s), b * (1 + 0.02 * s), b * (1 - 0.08 * s)];
}

function greyTint(rnd) {
  const b = 0.9 + rnd() * 0.15;
  return [b, b, b];
}

/** Deterministic list of props for the map and its heightfield. See the header. */
export function scatterProps(map, hf) {
  const seed = map.seed >>> 0;
  const props = [];
  const spacing = new SpacingGrid(8);
  const protectedCells = crossingCells(map, hf);
  const nearBase = baseZone(map);
  const clearOfCrossings = (x, z, radius) =>
    forEachCellInCircle(hf, x, z, radius + TANK_RADIUS, (o) => !protectedCells[o]);

  const add = (kind, x, z, rot, scale, radius, blocks, tint, footprint) => {
    const h = worldToHex(x, z);
    props.push({ id: props.length, kind, col: h.col, row: h.row, x, y: sampleHeight(hf, x, z), z, rot, scale, radius, blocks, tint });
    spacing.add(x, z, footprint);
  };

  placeForests(map, hf, seed, add);
  placeRockHexes(map, hf, seed, add, nearBase);
  placeCoastBoulders(map, hf, seed, add, nearBase, clearOfCrossings, spacing);
  placeCliffRocks(map, hf, seed, add, nearBase, clearOfCrossings, spacing);
  placeOpenTerrain(map, hf, seed, add, nearBase, clearOfCrossings, spacing);
  return props;
}

/** 1 for every heightfield / nav cell touched by the line of a crossing canCross allows. */
function crossingCells(map, hf) {
  const cells = new Uint8Array(hf.nx * hf.nz);
  for (let row = 0; row < map.rows; row++) for (let col = 0; col < map.cols; col++) {
    const a = { col, row }, pa = hexCenter(col, row);
    for (const b of neighbors(col, row)) {
      if (b.row < row || (b.row === row && b.col < col)) continue;
      if (!canCross(map, a, b)) continue;
      forEachCellOnSegment(hf, pa, hexCenter(b.col, b.row), (o) => { cells[o] = 1; return true; });
    }
  }
  return cells;
}

/** 1 for every hex within BASE_CLEAR of a base. */
function baseZone(map) {
  const zone = new Uint8Array(map.cols * map.rows);
  for (let row = 0; row < map.rows; row++) for (let col = 0; col < map.cols; col++) {
    if (map.bases.some((b) => hexDistance(b, { col, row }) <= BASE_CLEAR)) zone[indexOf(map, col, row)] = 1;
  }
  return (h) => inBounds(map, h.col, h.row) && zone[indexOf(map, h.col, h.row)] === 1;
}

const isForest = (map, col, row) => terrainAt(map, col, row) === TERRAIN.FOREST;

/** Connected forest groups: group number per hex (-1 outside forest). */
function forestGroups(map) {
  const group = new Int32Array(map.cols * map.rows).fill(-1);
  let next = 0;
  for (let i = 0; i < group.length; i++) {
    if (map.terrain[i] !== TERRAIN.FOREST || group[i] >= 0) continue;
    const id = next++, stack = [i];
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
  return group;
}

function placeForests(map, hf, seed, add) {
  const group = forestGroups(map);
  const firstHex = new Map(); // group -> its first hex index, which seeds its family
  for (let i = 0; i < group.length; i++) if (group[i] >= 0 && !firstHex.has(group[i])) firstHex.set(group[i], i);
  const pointedGroup = (g) => hash2(seed ^ S_GROUP, firstHex.get(g), 0) < 0.55;

  for (let row = 0; row < map.rows; row++) for (let col = 0; col < map.cols; col++) {
    if (!isForest(map, col, row)) continue;
    const rnd = stream(seed, S_FOREST, col, row);
    const c = hexCenter(col, row);
    const ns = neighbors(col, row);
    const inner = ns.every((n) => isForest(map, n.col, n.row));
    const dominant = pointedGroup(group[indexOf(map, col, row)]) ? POINTED : BROAD;
    const other = dominant === POINTED ? BROAD : POINTED;
    const count = inner ? 7 + (rnd() < 0.5 ? 1 : 0) : 5 + Math.floor(rnd() * 3);
    const trees = [];
    // At most one tree per hex from the other family, so the dominant one keeps at least 80 %.
    const odd = rnd() < OTHER_FAMILY_CHANCE ? Math.floor(rnd() * count) : -1;
    const tree = (x, z) => {
      const kind = pick(trees.length === odd ? other : dominant, rnd());
      const scale = inner ? 1.0 + rnd() * 0.2 : 0.8 + rnd() * 0.2;
      add(kind, x, z, rnd() * TWO_PI, scale, TRUNK_RADIUS, true, greenTint(rnd), 1.0);
      trees.push({ x, z });
    };
    // One tree near the centre: its obstacle covers the centre cell, so the inside of a dense
    // forest cannot be entered (0.9 + 1.41 cell half-diagonal < 0.5 + TANK_RADIUS).
    {
      const a = rnd() * TWO_PI, d = rnd() * 0.9;
      tree(c.x + Math.cos(a) * d, c.z + Math.sin(a) * d);
    }
    // The ring: angles jittered by at most a tenth of a step and radii 3.6-4.9 m keep every
    // pair at least 2.5 m apart for up to seven ring trees (chord 2 * 3.6 * sin(0.4 * pi / 7)).
    const m = count - 1, step = TWO_PI / m, phase = rnd() * TWO_PI;
    for (let k = 0; k < m; k++) {
      const a = phase + (k + (rnd() - 0.5) * 0.2) * step;
      // Pull the tree inwards where the ground at the coast is too low.
      for (let r = 3.6 + rnd() * 1.3; r >= 3.6 - 1e-9; r -= 0.4) {
        const x = c.x + Math.cos(a) * r, z = c.z + Math.sin(a) * r;
        if (sampleHeight(hf, x, z) > LAND_MIN_Y) { tree(x, z); break; }
      }
    }
    if (inner) continue;
    // Edge hex: one or two bushes on the side facing open ground, 5.0-5.9 m out.
    const open = ns.filter((n) => !isForest(map, n.col, n.row));
    const bushes = 1 + (rnd() < 0.5 ? 1 : 0);
    let placed = 0;
    for (let attempt = 0; attempt < 8 && placed < bushes; attempt++) {
      const n = pick(open, rnd()), nc = hexCenter(n.col, n.row);
      const a = Math.atan2(nc.z - c.z, nc.x - c.x) + (rnd() - 0.5) * 0.9;
      const r = 5.0 + rnd() * 0.9;
      const x = c.x + Math.cos(a) * r, z = c.z + Math.sin(a) * r;
      const rot = rnd() * TWO_PI, scale = 0.85 + rnd() * 0.35, kind = pick(SHRUBS, rnd()), tint = greenTint(rnd);
      if (sampleHeight(hf, x, z) <= LAND_MIN_Y) continue;
      if (trees.some((t) => Math.hypot(t.x - x, t.z - z) < 1.5)) continue;
      add(kind, x, z, rot, scale, SHRUB_RADIUS, true, tint, 0.6);
      trees.push({ x, z });
      placed++;
    }
  }
}

function placeRockHexes(map, hf, seed, add, nearBase) {
  for (let row = 0; row < map.rows; row++) for (let col = 0; col < map.cols; col++) {
    if (terrainAt(map, col, row) !== TERRAIN.ROCK) continue;
    const rnd = stream(seed, S_ROCK, col, row);
    const c = hexCenter(col, row);
    const count = 1 + Math.floor(rnd() * 3);
    for (let k = 0; k < count; k++) {
      const kind = pick(ROCKS, rnd()), foot = ROCK_FOOT[kind];
      // The first rock is the big one near the middle; the others lean against it.
      const maxD = Math.min(3.5, HEX_LIMIT - ROCK_SCALE_MIN * foot);
      const d = (k === 0 ? 0.4 : 1) * rnd() * maxD, a = rnd() * TWO_PI;
      const maxScale = Math.min(ROCK_SCALE_MAX, (HEX_LIMIT - d) / foot);
      const scale = lerp(ROCK_SCALE_MIN, maxScale, k === 0 ? 0.6 + rnd() * 0.4 : rnd() * 0.7);
      add(kind, c.x + Math.cos(a) * d, c.z + Math.sin(a) * d, rnd() * TWO_PI, scale, foot * scale, true, greyTint(rnd), foot * scale * 0.8);
    }
    // Three to eight stones around the formation.
    const stones = 3 + Math.floor(rnd() * 6);
    let placed = 0;
    for (let attempt = 0; attempt < 40 && placed < stones; attempt++) {
      const a = rnd() * TWO_PI, d = 4.5 + rnd() * 2.5;
      const x = c.x + Math.cos(a) * d, z = c.z + Math.sin(a) * d;
      const kind = pick(STONES, rnd()), rot = rnd() * TWO_PI, scale = 0.6 + rnd() * 0.9, tint = greyTint(rnd);
      if (nearBase(worldToHex(x, z)) || sampleHeight(hf, x, z) <= -1.2) continue;
      add(kind, x, z, rot, scale, STONE_RADIUS * scale, false, tint, 0.3);
      placed++;
    }
  }
}

function placeCoastBoulders(map, hf, seed, add, nearBase, clearOfCrossings, spacing) {
  for (let row = 0; row < map.rows; row++) for (let col = 0; col < map.cols; col++) {
    if (terrainAt(map, col, row) !== TERRAIN.ROCK) continue;
    const sea = neighbors(col, row).filter((n) => terrainAt(map, n.col, n.row) === TERRAIN.SEA);
    if (!sea.length) continue;
    const rnd = stream(seed, S_COAST, col, row);
    const c = hexCenter(col, row);
    const wanted = 1 + (rnd() < 0.5 ? 1 : 0), first = Math.floor(rnd() * sea.length);
    let placed = 0;
    // Jittered tries towards each sea neighbour in turn, then, if none worked, one straight
    // try per sea neighbour that may touch the formation: every rocky coast gets a boulder.
    const tries = BOULDER_TRIES + sea.length;
    for (let attempt = 0; attempt < tries && placed < wanted; attempt++) {
      const fallback = attempt >= BOULDER_TRIES;
      if (fallback && placed > 0) break;
      const n = sea[(first + attempt) % sea.length], nc = hexCenter(n.col, n.row);
      const jitter = (rnd() - 0.5) * 0.9, extra = rnd() * 2;
      const a = Math.atan2(nc.z - c.z, nc.x - c.x) + (fallback ? 0 : jitter);
      const kind = pick(ROCKS, rnd()), scale = 0.5 + rnd() * 0.2, rot = rnd() * TWO_PI, tint = greyTint(rnd);
      const radius = ROCK_FOOT[kind] * scale;
      // March outwards to the first point under the water, then a little further.
      let at = null;
      for (let d = 5; d <= 14; d += 0.25) {
        if (sampleHeight(hf, c.x + Math.cos(a) * d, c.z + Math.sin(a) * d) < -0.3) { at = d; break; }
      }
      if (at === null) continue;
      let x = 0, z = 0, ok = false;
      for (let d = at + (fallback ? 0.5 : extra); d >= at - 1e-9; d -= 0.25) {
        x = c.x + Math.cos(a) * d; z = c.z + Math.sin(a) * d;
        const y = sampleHeight(hf, x, z);
        if (y < -0.3 && y > -1.2) { ok = true; break; }
      }
      if (!ok) continue;
      const h = worldToHex(x, z);
      if (hexDistance(h, { col, row }) > 1 || nearBase(h)) continue;
      if (!fallback && !spacing.clear(x, z, BOULDER_GAP)) continue;
      if (!clearOfCrossings(x, z, radius)) continue;
      add(kind, x, z, rot, scale, radius, true, tint, radius * 0.8);
      placed++;
    }
  }
}

function placeCliffRocks(map, hf, seed, add, nearBase, clearOfCrossings, spacing) {
  for (let row = 0; row < map.rows; row++) for (let col = 0; col < map.cols; col++) {
    if (terrainAt(map, col, row) === TERRAIN.SEA) continue;
    for (const n of neighbors(col, row)) {
      if (n.row < row || (n.row === row && n.col < col)) continue; // each edge once
      if (!inBounds(map, n.col, n.row) || terrainAt(map, n.col, n.row) === TERRAIN.SEA) continue;
      const la = levelAt(map, col, row), lb = levelAt(map, n.col, n.row);
      if (Math.abs(la - lb) < 2) continue;
      const rnd = stream(seed, S_CLIFF, indexOf(map, col, row), indexOf(map, n.col, n.row));
      const pa = hexCenter(col, row), pb = hexCenter(n.col, n.row);
      const mx = (pa.x + pb.x) / 2, mz = (pa.z + pb.z) / 2;
      const len = Math.hypot(pb.x - pa.x, pb.z - pa.z);
      const ux = (pb.x - pa.x) / len, uz = (pb.z - pa.z) / len; // across the edge
      const wanted = 1 + (rnd() < 0.4 ? 1 : 0);
      let placed = 0;
      for (let attempt = 0; attempt < 4 && placed < wanted; attempt++) {
        const along = (rnd() - 0.5) * 4.4, across = (rnd() - 0.5) * 1.6;
        const x = mx - uz * along + ux * across, z = mz + ux * along + uz * across;
        const kind = pick(ROCKS, rnd()), rot = rnd() * TWO_PI, tint = greyTint(rnd);
        let scale = 0.5 + rnd() * 0.5;
        if (nearBase(worldToHex(x, z)) || sampleHeight(hf, x, z) <= LAND_MIN_Y) continue;
        // Shrink the rock until it leaves every crossing open; drop it if even the smallest does not.
        while (scale > ROCK_SCALE_MIN && !clearOfCrossings(x, z, ROCK_FOOT[kind] * scale)) scale = Math.max(ROCK_SCALE_MIN, scale - 0.1);
        const radius = ROCK_FOOT[kind] * scale;
        if (!clearOfCrossings(x, z, radius) || !spacing.clear(x, z, radius * 0.5)) continue;
        add(kind, x, z, rot, scale, radius, true, tint, radius * 0.8);
        placed++;
      }
    }
  }
}

function placeOpenTerrain(map, hf, seed, add, nearBase, clearOfCrossings, spacing) {
  const maxX = hf.minX + (hf.nx - 1) * hf.cell, maxZ = hf.minZ + (hf.nz - 1) * hf.cell;
  const ni = Math.floor((maxX - hf.minX) / OPEN_CELL), nj = Math.floor((maxZ - hf.minZ) / OPEN_CELL);
  // Open ground is grass or sand; trails and mud carry only stones.
  const groundAt = (x, z) => {
    const h = worldToHex(x, z);
    if (nearBase(h)) return -1;
    const t = terrainAt(map, h.col, h.row);
    if (t !== TERRAIN.GRASS && t !== TERRAIN.SAND && t !== TERRAIN.PATH && t !== TERRAIN.MUD) return -1;
    return sampleHeight(hf, x, z) > LAND_MIN_Y ? t : -1;
  };
  for (let j = 0; j < nj; j++) for (let i = 0; i < ni; i++) {
    const rnd = stream(seed, S_OPEN, i, j);
    const x = hf.minX + (i + rnd()) * OPEN_CELL, z = hf.minZ + (j + rnd()) * OPEN_CELL;
    const t = groundAt(x, z);
    if (t < 0) continue;
    const density = 0.25 + 0.75 * clamp01((fbm(seed ^ S_NOISE, x / NOISE_SCALE, z / NOISE_SCALE, 3) - 0.35) / 0.3);
    const near = nearness(map, x, z);
    const f = density * (0.35 + 1.3 * near);
    const [cBush, cTree, cStone] = OPEN_CHANCE[t];
    const r = rnd();
    if (r < cBush * f) {
      // A cluster of two to five bushes.
      const n = 2 + Math.floor(rnd() * 4), a0 = rnd() * TWO_PI;
      for (let k = 0; k < n; k++) {
        const a = a0 + k * (TWO_PI / (n - 1)) + (rnd() - 0.5) * 0.8, d = k === 0 ? 0 : 1.3 + rnd() * 1.3;
        const bx = x + Math.cos(a) * d, bz = z + Math.sin(a) * d;
        const kind = pick(SHRUBS, rnd()), rot = rnd() * TWO_PI, scale = 0.8 + rnd() * 0.4, tint = greenTint(rnd);
        const bt = groundAt(bx, bz);
        if (bt !== TERRAIN.GRASS && bt !== TERRAIN.SAND) continue;
        if (!spacing.clear(bx, bz, 0.6)) continue;
        add(kind, bx, bz, rot, scale, SHRUB_RADIUS, clearOfCrossings(bx, bz, SHRUB_RADIUS), tint, 0.6);
      }
    } else if (r < (cBush + cTree) * f) {
      // A loose tree. Most open ground lies close to a crossing line, so try a few spots in
      // this candidate's cell; trees end up where no crossing runs, mostly by forest edges.
      const kind = pick(rnd() < 0.5 ? POINTED : BROAD, rnd()), rot = rnd() * TWO_PI, scale = 0.8 + rnd() * 0.15, tint = greenTint(rnd);
      for (let attempt = 0; attempt < TREE_TRIES; attempt++) {
        const tx = attempt ? hf.minX + (i + rnd()) * OPEN_CELL : x, tz = attempt ? hf.minZ + (j + rnd()) * OPEN_CELL : z;
        if (groundAt(tx, tz) !== TERRAIN.GRASS && groundAt(tx, tz) !== TERRAIN.SAND) continue;
        if (!spacing.clear(tx, tz, 1.5) || !clearOfCrossings(tx, tz, TRUNK_RADIUS)) continue;
        add(kind, tx, tz, rot, scale, TRUNK_RADIUS, true, tint, 1.0);
        break;
      }
    } else if (r < (cBush + cTree) * f + cStone * (0.6 + 0.6 * near)) {
      const n = 1 + (rnd() < 0.35 ? 1 : 0);
      for (let k = 0; k < n; k++) {
        const sx = x + (k ? (rnd() - 0.5) * 2.4 : 0), sz = z + (k ? (rnd() - 0.5) * 2.4 : 0);
        const kind = pick(STONES, rnd()), rot = rnd() * TWO_PI, scale = 0.5 + rnd() * 0.8, tint = greyTint(rnd);
        if (groundAt(sx, sz) < 0 || !spacing.clear(sx, sz, 0.3)) continue;
        add(kind, sx, sz, rot, scale, STONE_RADIUS * scale, false, tint, 0.3);
      }
    }
  }
}

/** 1 at a forest or rock hex, falling to 0 at NEAR_ZERO metres from the nearest one's centre. */
function nearness(map, x, z) {
  const h = worldToHex(x, z);
  let best = Infinity;
  for (let row = h.row - 2; row <= h.row + 2; row++) for (let col = h.col - 3; col <= h.col + 3; col++) {
    const t = terrainAt(map, col, row);
    if (t !== TERRAIN.FOREST && t !== TERRAIN.ROCK) continue;
    const c = hexCenter(col, row);
    const d = Math.hypot(c.x - x, c.z - z);
    if (d < best) best = d;
  }
  return clamp01(1 - (best - NEAR_FULL) / (NEAR_ZERO - NEAR_FULL));
}

/** Spacing between props: a bucket grid of placed footprints. */
class SpacingGrid {
  constructor(size) {
    this.size = size;
    this.cells = new Map();
  }

  key(i, j) {
    return i * 65536 + j;
  }

  add(x, z, r) {
    const k = this.key(Math.floor(x / this.size), Math.floor(z / this.size));
    let list = this.cells.get(k);
    if (!list) this.cells.set(k, (list = []));
    list.push(x, z, r);
  }

  /** True when a footprint of radius r at (x, z) overlaps no placed footprint (up to 8 m reach). */
  clear(x, z, r) {
    const i0 = Math.floor(x / this.size), j0 = Math.floor(z / this.size);
    for (let j = j0 - 1; j <= j0 + 1; j++) for (let i = i0 - 1; i <= i0 + 1; i++) {
      const list = this.cells.get(this.key(i, j));
      if (!list) continue;
      for (let k = 0; k < list.length; k += 3) {
        const dx = list[k] - x, dz = list[k + 1] - z, rr = list[k + 2] + r;
        if (dx * dx + dz * dz < rr * rr) return false;
      }
    }
    return true;
  }
}
