// Island generator and the rules a generated map must meet.
// generateMap turns a seed into a HexMap; checkRules lists the rules a map breaks.
// All randomness comes from the seed (rng.js). Distances in the noise are in metres,
// so shapes are round in the world and do not follow the hex rows.

import { fbm, hash2, mulberry32 } from './rng.js';
import { HEX_SIZE, HEX_SPACING, hexCenter, hexDistance, neighbors, worldToHex } from './hex.js';
import { TERRAIN, isPassable } from './terrain.js';
import { MAX_LEVEL, canCross, createMap, inBounds, indexOf, terrainAt } from './hexmap.js';
import { findPath, stepCost } from './pathfind.js';

const MAX_ATTEMPTS = 40;

// ---------------------------------------------------------------------------
// Shared helpers

const tableCache = new Map();

/** Neighbour indices per hex (6 per hex, -1 outside the map), cached per map size. */
function neighborTable(cols, rows) {
  const key = `${cols}x${rows}`;
  let t = tableCache.get(key);
  if (!t) {
    t = new Int32Array(cols * rows * 6);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const base = (r * cols + c) * 6;
        neighbors(c, r).forEach((n, k) => {
          t[base + k] = n.col >= 0 && n.col < cols && n.row >= 0 && n.row < rows ? n.row * cols + n.col : -1;
        });
      }
    }
    tableCache.set(key, t);
  }
  return t;
}

const colOf = (map, i) => i % map.cols;
const rowOf = (map, i) => Math.floor(i / map.cols);
const hexOf = (map, i) => ({ col: i % map.cols, row: Math.floor(i / map.cols) });

/** Indices of all in-bounds hexes within `radius` steps of `center`. */
function hexesWithin(map, center, radius) {
  const out = [];
  for (let r = center.row - radius; r <= center.row + radius; r++) {
    for (let c = center.col - radius - 1; c <= center.col + radius + 1; c++) {
      if (inBounds(map, c, r) && hexDistance(center, { col: c, row: r }) <= radius) out.push(indexOf(map, c, r));
    }
  }
  return out;
}

// Binary min-heap of [priority, order, index]; `order` makes ties deterministic.
class Heap {
  constructor() { this.a = []; this.order = 0; }
  get size() { return this.a.length; }
  less(x, y) { return x[0] < y[0] || (x[0] === y[0] && x[1] < y[1]); }
  push(priority, index) {
    const a = this.a;
    a.push([priority, this.order++, index]);
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (!this.less(a[i], a[p])) break;
      [a[i], a[p]] = [a[p], a[i]];
      i = p;
    }
  }
  pop() {
    const a = this.a;
    const top = a[0];
    const last = a.pop();
    if (a.length) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < a.length && this.less(a[l], a[m])) m = l;
        if (r < a.length && this.less(a[r], a[m])) m = r;
        if (m === i) break;
        [a[i], a[m]] = [a[m], a[i]];
        i = m;
      }
    }
    return top;
  }
}

/** Drive time in seconds from `from` to every hex (Infinity where unreachable). */
function travelTimes(map, from) {
  const n = map.cols * map.rows;
  const time = new Float64Array(n).fill(Infinity);
  if (!inBounds(map, from.col, from.row) || !isPassable(terrainAt(map, from.col, from.row))) return time;
  const nb = neighborTable(map.cols, map.rows);
  const heap = new Heap();
  const start = indexOf(map, from.col, from.row);
  time[start] = 0;
  heap.push(0, start);
  while (heap.size) {
    const [t, , i] = heap.pop();
    if (t > time[i]) continue;
    const cur = hexOf(map, i);
    for (let k = 0; k < 6; k++) {
      const j = nb[i * 6 + k];
      if (j < 0) continue;
      const next = hexOf(map, j);
      if (!canCross(map, cur, next)) continue;
      const tj = t + stepCost(map, cur, next);
      if (tj < time[j]) {
        time[j] = tj;
        heap.push(tj, j);
      }
    }
  }
  return time;
}

// ---------------------------------------------------------------------------
// Rules

const isLand = (t) => t !== TERRAIN.SEA;

function ruleSeaBorder(map) {
  for (let r = 0; r < map.rows; r++) {
    for (let c = 0; c < map.cols; c++) {
      const border = c < 2 || r < 2 || c >= map.cols - 2 || r >= map.rows - 2;
      if (border && map.terrain[indexOf(map, c, r)] !== TERRAIN.SEA) return false;
    }
  }
  return true;
}

function ruleOneIsland(map) {
  const n = map.cols * map.rows;
  let land = 0, first = -1;
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (let i = 0; i < n; i++) {
    if (!isLand(map.terrain[i])) continue;
    land++;
    if (first < 0) first = i;
    const p = hexCenter(colOf(map, i), rowOf(map, i));
    minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
    minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z);
  }
  if (land < 0.3 * n || land > 0.6 * n) return false;
  // all land connected
  const nb = neighborTable(map.cols, map.rows);
  const seen = new Uint8Array(n);
  const queue = [first];
  seen[first] = 1;
  let reached = 0;
  while (queue.length) {
    const i = queue.pop();
    reached++;
    for (let k = 0; k < 6; k++) {
      const j = nb[i * 6 + k];
      if (j >= 0 && !seen[j] && isLand(map.terrain[j])) { seen[j] = 1; queue.push(j); }
    }
  }
  if (reached !== land) return false;
  // bounding rectangle of the land hexes themselves (centres plus one hex), in metres
  const width = maxX - minX + HEX_SPACING;
  const depth = maxZ - minZ + 2 * HEX_SIZE;
  return Math.max(width, depth) >= 1.6 * Math.min(width, depth);
}

function ruleBases(map) {
  if (!Array.isArray(map.bases) || map.bases.length !== 2) return false;
  const [a, b] = map.bases;
  if (!(a.col < map.cols * 0.25) || !(b.col > map.cols * 0.75)) return false;
  for (const base of map.bases) {
    if (!inBounds(map, base.col, base.row)) return false;
    const level = map.level[indexOf(map, base.col, base.row)];
    for (let r = base.row - 3; r <= base.row + 3; r++) {
      for (let c = base.col - 4; c <= base.col + 4; c++) {
        if (hexDistance(base, { col: c, row: r }) > 3) continue;
        if (!inBounds(map, c, r)) return false;
        const i = indexOf(map, c, r);
        if (map.terrain[i] !== TERRAIN.GRASS || map.level[i] !== level) return false;
      }
    }
  }
  return true;
}

function rulePath(map) {
  const n = map.cols * map.rows;
  const nb = neighborTable(map.cols, map.rows);
  const [a, b] = map.bases;
  const isPath = (i) => map.terrain[i] === TERRAIN.PATH;
  // junctions: path hexes with three or more path neighbours
  let junctions = 0;
  for (let i = 0; i < n; i++) {
    if (!isPath(i)) continue;
    let count = 0;
    for (let k = 0; k < 6; k++) { const j = nb[i * 6 + k]; if (j >= 0 && isPath(j)) count++; }
    if (count >= 3) junctions++;
  }
  if (junctions < 2) return false;
  // a drivable chain of path hexes from near base 0 to near base 1
  const seen = new Uint8Array(n);
  const queue = [];
  for (let i = 0; i < n; i++) {
    if (isPath(i) && hexDistance(hexOf(map, i), a) <= 4) { seen[i] = 1; queue.push(i); }
  }
  while (queue.length) {
    const i = queue.pop();
    const cur = hexOf(map, i);
    if (hexDistance(cur, b) <= 4) return true;
    for (let k = 0; k < 6; k++) {
      const j = nb[i * 6 + k];
      if (j >= 0 && !seen[j] && isPath(j) && canCross(map, cur, hexOf(map, j))) { seen[j] = 1; queue.push(j); }
    }
  }
  return false;
}

function ruleTwoRoutes(map) {
  const [a, b] = map.bases;
  const fastest = findPath(map, a, b);
  if (!fastest) return false;
  const blocked = new Set();
  for (const h of fastest.hexes) {
    if (hexDistance(h, a) > 3 && hexDistance(h, b) > 3) blocked.add(indexOf(map, h.col, h.row));
  }
  return findPath(map, a, b, { blocked }) !== null;
}

function ruleFair(map) {
  const mid = Math.floor(map.cols / 2);
  const toMiddle = (base) => {
    const time = travelTimes(map, base);
    let best = Infinity;
    for (let r = 0; r < map.rows; r++) best = Math.min(best, time[indexOf(map, mid, r)]);
    return best;
  };
  const t0 = toMiddle(map.bases[0]);
  const t1 = toMiddle(map.bases[1]);
  if (!Number.isFinite(t0) || !Number.isFinite(t1) || t0 <= 0 || t1 <= 0) return false;
  if (Math.max(t0, t1) > 1.25 * Math.min(t0, t1)) return false;
  // share of passable hexes within 8 of each base; hexes outside the map count as impassable sea
  return Math.abs(passableShare(map, map.bases[0]) - passableShare(map, map.bases[1])) <= 0.15;
}

function ruleVariety(map) {
  const n = map.cols * map.rows;
  const nb = neighborTable(map.cols, map.rows);
  const count = new Array(7).fill(0);
  const levels = new Set();
  let land = 0, cliffs = 0;
  for (let i = 0; i < n; i++) {
    const t = map.terrain[i];
    if (!isLand(t)) continue;
    land++;
    count[t]++;
    levels.add(map.level[i]);
    for (let k = 0; k < 6; k++) {
      const j = nb[i * 6 + k];
      if (j > i && isLand(map.terrain[j]) && Math.abs(map.level[i] - map.level[j]) >= 2) cliffs++;
    }
  }
  if (land === 0) return false;
  const forest = count[TERRAIN.FOREST] / land;
  return forest >= 0.12 && forest <= 0.35 &&
    count[TERRAIN.MUD] / land >= 0.03 &&
    count[TERRAIN.ROCK] / land >= 0.02 &&
    count[TERRAIN.SAND] / land >= 0.05 &&
    levels.size >= 4 &&
    cliffs >= 10;
}

const RULES = [
  ['sea-border', ruleSeaBorder],
  ['one-island', ruleOneIsland],
  ['bases', ruleBases],
  ['path', rulePath],
  ['two-routes', ruleTwoRoutes],
  ['fair', ruleFair],
  ['variety', ruleVariety],
];

/** Names of the rules the map breaks; empty means the map is fine. */
export function checkRules(map) {
  const broken = [];
  for (const [name, rule] of RULES) {
    let ok = false;
    try { ok = rule(map); } catch { ok = false; }
    if (!ok) broken.push(name);
  }
  return broken;
}

// ---------------------------------------------------------------------------
// Generator

/** A 32-bit seed derived from a seed and a small number. */
const derive = (seed, k) => Math.floor(hash2(seed >>> 0, k, 0x2545f491) * 4294967296) >>> 0;
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

/** The value below which `fraction` of `values` lie (values is not changed). */
function quantile(values, fraction) {
  if (!values.length) return Infinity;
  const sorted = Float64Array.from(values).sort();
  return sorted[clamp(Math.floor(fraction * sorted.length), 0, sorted.length - 1)];
}

/** Steps from each land hex to the nearest sea hex (1 = on the coast), 0 for sea. */
function coastDistance(map, land) {
  const n = map.cols * map.rows;
  const nb = neighborTable(map.cols, map.rows);
  const dist = new Int32Array(n);
  const queue = [];
  for (let i = 0; i < n; i++) {
    if (!land[i]) continue;
    for (let k = 0; k < 6; k++) {
      const j = nb[i * 6 + k];
      if (j < 0 || !land[j]) { dist[i] = 1; queue.push(i); break; }
    }
  }
  for (let q = 0; q < queue.length; q++) {
    const i = queue[q];
    for (let k = 0; k < 6; k++) {
      const j = nb[i * 6 + k];
      if (j >= 0 && land[j] && !dist[j]) { dist[j] = dist[i] + 1; queue.push(j); }
    }
  }
  return dist;
}

/** Step 1: an elongated, irregular island. Returns a Uint8Array with 1 for land. */
function shapeIsland(map, s, rand) {
  const { cols, rows } = map;
  const n = cols * rows;
  const nb = neighborTable(cols, rows);
  const far = hexCenter(cols - 1, rows - 1);
  const cx = (far.x + HEX_SPACING / 2) / 2, cz = far.z / 2;
  const halfLen = 36 * HEX_SPACING * (cols / 80);
  const halfWid = 17 * 1.5 * HEX_SIZE * (rows / 50);
  const sSpine = derive(s, 1), sWidth = derive(s, 2), sWarp = derive(s, 3), sCoast = derive(s, 4);
  const value = new Float64Array(n).fill(-Infinity);
  const inner = [];
  for (let i = 0; i < n; i++) {
    const c = colOf(map, i), r = rowOf(map, i);
    const border = Math.min(c, r, cols - 1 - c, rows - 1 - r);
    if (border < 2) continue;
    const { x, z } = hexCenter(c, r);
    // domain warp: bends the whole outline so it never reads as an ellipse
    const wx = x + (fbm(sWarp, x / 260, z / 260, 3) - 0.5) * 140;
    const wz = z + (fbm(sWarp + 7919, x / 260, z / 260, 3) - 0.5) * 200;
    const u = (wx - cx) / halfLen;
    // the centre line wanders and the width swells and narrows along the length
    const spine = (fbm(sSpine, u * 1.4 + 3.3, 0.7, 2) - 0.5) * 0.8 * halfWid;
    const width = halfWid * (0.4 + 0.55 * fbm(sWidth, u * 2.2 + 8.1, 2.9, 2));
    const v = (wz - cz - spine) / width;
    let f = 1 - Math.sqrt(u * u * u * u + v * v);
    f += (fbm(sCoast, wx / 130, wz / 130, 4) - 0.5) * 1.4; // bays and headlands
    f += (fbm(sCoast + 5, x / 32, z / 32, 3) - 0.5) * 1.0; // small coves and points
    // keep the coast off the straight map edge: a soft falloff measured in metres, from
    // warped coordinates so that its contours do not run along the hex rows
    const ex = wx + (fbm(sCoast + 11, x / 40, z / 40, 2) - 0.5) * 40;
    const ez = wz + (fbm(sCoast + 13, x / 40, z / 40, 2) - 0.5) * 40;
    const edge = Math.min(ex, far.x + HEX_SPACING / 2 - ex, ez, far.z - ez);
    const reach = 95 + 50 * fbm(sCoast + 9, x / 120, z / 120, 2);
    f -= 1.6 * Math.max(0, 1 - edge / reach) ** 2;
    value[i] = f;
    inner.push(f);
  }
  const share = 0.38 + (rand() - 0.5) * 0.06; // land share before cleanup
  const threshold = quantile(inner, 1 - share * n / inner.length);
  const land = new Uint8Array(n);
  for (let i = 0; i < n; i++) land[i] = value[i] > threshold ? 1 : 0;

  // no one-hex spits of land and no one-hex notches of sea (only the extreme cases,
  // since smoothing a hex mask more than this straightens the coast along the rows)
  const before = land.slice();
  for (let i = 0; i < n; i++) {
    if (value[i] === -Infinity) continue; // the outer two rings stay sea
    let count = 0;
    for (let k = 0; k < 6; k++) { const j = nb[i * 6 + k]; if (j >= 0 && before[j]) count++; }
    if (before[i] && count <= 1) land[i] = 0;
    else if (!before[i] && count >= 5) land[i] = 1;
  }

  // keep only the largest connected piece of land
  const comp = new Int32Array(n).fill(-1);
  let best = -1, bestSize = 0;
  for (let i = 0, id = 0; i < n; i++) {
    if (!land[i] || comp[i] >= 0) continue;
    const queue = [i];
    comp[i] = id;
    for (let q = 0; q < queue.length; q++) {
      for (let k = 0; k < 6; k++) {
        const j = nb[queue[q] * 6 + k];
        if (j >= 0 && land[j] && comp[j] < 0) { comp[j] = id; queue.push(j); }
      }
    }
    if (queue.length > bestSize) { bestSize = queue.length; best = id; }
    id++;
  }
  for (let i = 0; i < n; i++) land[i] = comp[i] === best ? 1 : 0;
  breakStraightEdges(map, land, (i) => value[i] > -Infinity, rand);

  // enclosed water becomes land: flood the sea from the map edge
  const sea = new Uint8Array(n);
  const queue = [];
  for (let i = 0; i < n; i++) {
    const c = colOf(map, i), r = rowOf(map, i);
    if ((c === 0 || r === 0 || c === cols - 1 || r === rows - 1) && !land[i]) { sea[i] = 1; queue.push(i); }
  }
  for (let q = 0; q < queue.length; q++) {
    for (let k = 0; k < 6; k++) {
      const j = nb[queue[q] * 6 + k];
      if (j >= 0 && !land[j] && !sea[j]) { sea[j] = 1; queue.push(j); }
    }
  }
  for (let i = 0; i < n; i++) if (!sea[i]) land[i] = 1;
  return land;
}

/**
 * An edge of `mask` (the coast, or the rim of a plateau) that follows one hex axis for
 * more than five hexes would show as a straight line in the landscape. Such runs get
 * small bumps every three or four hexes. `allowed(i)` says where a bump may go.
 */
function breakStraightEdges(map, mask, allowed, rand) {
  const isLand = (h) => inBounds(map, h.col, h.row) && mask[indexOf(map, h.col, h.row)] === 1;
  for (let k = 0; k < 3; k++) {
    for (const side of [[k + 1, k + 2], [(k + 4) % 6, (k + 5) % 6]]) {
      // a run hex is inside the mask with both hexes on this side of the axis outside
      const isRun = (h) => isLand(h) && side.every((q) => !isLand(neighbors(h.col, h.row)[q]));
      for (let r = 0; r < map.rows; r++) {
        for (let c = 0; c < map.cols; c++) {
          const start = { col: c, row: r };
          if (!isRun(start) || isRun(neighbors(c, r)[k + 3])) continue;
          const run = [];
          for (let h = start; isRun(h); h = neighbors(h.col, h.row)[k]) run.push(h);
          if (run.length < 6) continue;
          for (let m = 2 + Math.floor(rand() * 2); m < run.length - 1; m += 3 + Math.floor(rand() * 2)) {
            const bump = neighbors(run[m].col, run[m].row)[side[rand() < 0.5 ? 0 : 1]];
            if (inBounds(map, bump.col, bump.row) && allowed(indexOf(map, bump.col, bump.row))) {
              mask[indexOf(map, bump.col, bump.row)] = 1;
            }
          }
        }
      }
    }
  }
}

/** Step 3: height levels from rolling noise plus raised plateaus with cliff edges. */
function shapeHeights(map, s, land, coast, rand) {
  const n = map.cols * map.rows;
  const sHill = derive(s, 5), sPlateau = derive(s, 6);
  const hill = new Float64Array(n);
  const plateauNoise = new Float64Array(n);
  const landIdx = [];
  for (let i = 0; i < n; i++) {
    if (!land[i]) { map.level[i] = 0; continue; }
    const { x, z } = hexCenter(colOf(map, i), rowOf(map, i));
    hill[i] = fbm(sHill, x / 115, z / 115, 4);
    // a fine warp keeps the cliff edges ragged instead of following the hex rows
    const px = x + (fbm(sPlateau + 21, x / 35, z / 35, 2) - 0.5) * 50;
    const pz = z + (fbm(sPlateau + 23, x / 35, z / 35, 2) - 0.5) * 50;
    plateauNoise[i] = fbm(sPlateau, px / 260, pz / 260, 3);
    landIdx.push(i);
  }
  // rank the hill noise so every island gets the same spread of levels; the coast stays low
  landIdx.sort((p, q) => hill[p] - hill[q] || p - q);
  landIdx.forEach((i, rank) => {
    const t = clamp((coast[i] - 1) / 5, 0, 1);
    const ramp = t * t * (3 - 2 * t);
    map.level[i] = clamp(1 + Math.floor((rank / landIdx.length) * ramp * 4), 1, 4);
  });
  const candidates = landIdx.map((i) => plateauNoise[i]);
  const threshold = quantile(candidates, 1 - (0.1 + rand() * 0.08));
  const plateau = new Uint8Array(n);
  for (let i = 0; i < n; i++) plateau[i] = land[i] && plateauNoise[i] > threshold ? 1 : 0;
  breakStraightEdges(map, plateau, (i) => land[i] === 1, rand);
  for (let i = 0; i < n; i++) if (plateau[i]) map.level[i] = Math.min(MAX_LEVEL, map.level[i] + 2);
}

/** Step 4: a base site near each end of the island, flattened to one level. */
function placeBases(map, coast) {
  const { cols, rows } = map;
  const n = cols * rows;
  const offset = Math.round(cols * 0.125);
  const targets = [{ col: offset, row: Math.floor(rows / 2) }, { col: cols - offset, row: Math.floor(rows / 2) }];
  const midX = hexCenter(Math.floor(cols / 2), Math.floor(rows / 2)).x;
  // Candidate sites per side. Closeness to the target decides: only sites at most two
  // hex spacings further from it than the nearest valid site are considered, and among
  // those flatness and fairness break the tie.
  const sides = targets.map((target, side) => {
    const t = hexCenter(target.col, target.row);
    const list = [];
    for (let i = 0; i < n; i++) {
      if (coast[i] < 5) continue; // radius 4 all land, and the flat site not on the beach
      const c = colOf(map, i);
      if (side === 0 ? !(c < cols * 0.25) : !(c > cols * 0.75)) continue;
      const h = hexOf(map, i);
      const p = hexCenter(h.col, h.row);
      // prefer sites that are already flat, so the site does not become a terrace
      let bumps = 0;
      for (const j of hexesWithin(map, h, 4)) bumps += Math.abs(map.level[j] - map.level[i]);
      let landNear = 0, total = 0;
      for (let r = h.row - 8; r <= h.row + 8; r++) {
        for (let cc = h.col - 9; cc <= h.col + 9; cc++) {
          if (hexDistance(h, { col: cc, row: r }) > 8) continue;
          total++;
          if (inBounds(map, cc, r) && coast[indexOf(map, cc, r)] > 0) landNear++;
        }
      }
      const dist = Math.hypot(p.x - t.x, p.z - t.z);
      list.push({ h, dist, score: dist + bumps * 3, dx: Math.abs(p.x - midX), land: landNear / total });
    }
    const nearest = Math.min(...list.map((c) => c.dist));
    return list.filter((c) => c.dist <= nearest + 2 * HEX_SPACING);
  });
  // within those, the pair that is flattest and fairest: as far from the middle, as much land around
  let pick = null, pickScore = Infinity;
  for (const p of sides[0]) {
    for (const q of sides[1]) {
      const score = p.score + q.score + 2 * Math.abs(p.dx - q.dx) + 500 * Math.max(0, Math.abs(p.land - q.land) - 0.04);
      if (score < pickScore) { pickScore = score; pick = [p.h, q.h]; }
    }
  }
  const bases = pick ?? [null, null];
  if (!bases[0] || !bases[1]) return null;
  const zone = new Uint8Array(n); // 1 = within 3 of a base
  for (const b of bases) {
    const level = map.level[indexOf(map, b.col, b.row)];
    for (const j of hexesWithin(map, b, 4)) {
      if (hexDistance(hexOf(map, j), b) <= 3) { map.level[j] = level; zone[j] = 1; }
      else map.level[j] = clamp(map.level[j], level - 1, level + 1);
    }
  }
  map.bases = bases;
  return zone;
}

/** Turns isolated single hexes of `type` into grass, so groups stay groups. */
function despeckle(map, type) {
  const nb = neighborTable(map.cols, map.rows);
  const lonely = [];
  for (let i = 0; i < map.terrain.length; i++) {
    if (map.terrain[i] !== type) continue;
    let same = 0;
    for (let k = 0; k < 6; k++) { const j = nb[i * 6 + k]; if (j >= 0 && map.terrain[j] === type) same++; }
    if (same === 0) lonely.push(i);
  }
  for (const i of lonely) map.terrain[i] = TERRAIN.GRASS;
}

/** Picks the `share * land` best-scoring eligible hexes and gives them terrain `type`. */
function paintByScore(map, eligible, score, landCount, share, type) {
  const values = [];
  for (let i = 0; i < map.terrain.length; i++) if (eligible(i)) values.push(score[i]);
  const want = Math.min(values.length, Math.round(share * landCount));
  if (want <= 0) return;
  const threshold = quantile(values, 1 - want / values.length);
  for (let i = 0; i < map.terrain.length; i++) if (eligible(i) && score[i] >= threshold) map.terrain[i] = type;
}

/** Step 5: sand, rock, mud, forest and grass. */
function paintGround(map, s, land, coast, zone) {
  const n = map.cols * map.rows;
  const nb = neighborTable(map.cols, map.rows);
  const sBeach = derive(s, 7), sRock = derive(s, 8), sMud = derive(s, 9), sForest = derive(s, 10);
  let landCount = 0;
  const beach = new Float64Array(n), rock = new Float64Array(n), mud = new Float64Array(n), forest = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    if (!land[i]) { map.terrain[i] = TERRAIN.SEA; continue; }
    landCount++;
    map.terrain[i] = TERRAIN.GRASS;
    const { x, z } = hexCenter(colOf(map, i), rowOf(map, i));
    beach[i] = fbm(sBeach, x / 90, z / 90, 3);
    let higherEdge = 0, lowerSum = 0, count = 0;
    for (let k = 0; k < 6; k++) {
      const j = nb[i * 6 + k];
      if (j < 0 || !land[j]) continue;
      if (map.level[i] - map.level[j] >= 2) higherEdge = 1;
      lowerSum += map.level[j] - map.level[i];
      count++;
    }
    rock[i] = fbm(sRock, x / 55, z / 55, 2) + 0.25 * higherEdge;
    // mud gathers in hollows: lower than the neighbours scores higher
    mud[i] = fbm(sMud, x / 65, z / 65, 3) - 0.1 * (map.level[i] - 1) + 0.06 * (count ? lowerSum / count : 0);
    forest[i] = 0.8 * fbm(sForest, x / 40, z / 40, 2) + 0.2 * fbm(sForest + 31, x / 130, z / 130, 2);
  }
  for (let i = 0; i < n; i++) {
    if (!land[i] || zone[i]) continue;
    if (coast[i] === 1 && map.level[i] === 1 && beach[i] > 0.3) map.terrain[i] = TERRAIN.SAND;
    else if (coast[i] === 2 && map.level[i] === 1 && beach[i] > 0.62) map.terrain[i] = TERRAIN.SAND;
    else if (coast[i] === 1 && map.level[i] >= 3) map.terrain[i] = TERRAIN.ROCK; // cliffs into the sea
  }
  const open = (i) => land[i] && !zone[i] && map.terrain[i] === TERRAIN.GRASS;
  paintByScore(map, (i) => open(i) && coast[i] >= 2, rock, landCount, 0.03, TERRAIN.ROCK);
  paintByScore(map, (i) => open(i) && coast[i] >= 3 && map.level[i] <= 2, mud, landCount, 0.06, TERRAIN.MUD);
  despeckle(map, TERRAIN.MUD);
  paintByScore(map, (i) => open(i) && coast[i] >= 2, forest, landCount, 0.22, TERRAIN.FOREST);
  despeckle(map, TERRAIN.FOREST);
  return forest;
}

/** Share of passable hexes within 8 of a base; hexes outside the map count as sea. */
function passableShare(map, base) {
  let total = 0, passable = 0;
  for (let r = base.row - 8; r <= base.row + 8; r++) {
    for (let c = base.col - 9; c <= base.col + 9; c++) {
      if (hexDistance(base, { col: c, row: r }) > 8) continue;
      total++;
      if (isPassable(terrainAt(map, c, r))) passable++;
    }
  }
  return passable / total;
}

/**
 * Fairness pass: when one base has clearly less open ground around it, thin the forest
 * there, starting at the edges of the groups (lowest forest score), until both are close.
 */
function balanceSurroundings(map, forestScore) {
  const share = map.bases.map((b) => passableShare(map, b));
  const poor = share[0] < share[1] ? 0 : 1;
  const base = map.bases[poor];
  let missing = Math.abs(share[0] - share[1]) - 0.06;
  if (missing <= 0) return;
  const trees = hexesWithin(map, base, 8).filter((i) => map.terrain[i] === TERRAIN.FOREST);
  trees.sort((p, q) => forestScore[p] - forestScore[q] || p - q);
  const perHex = 1 / (1 + 3 * 8 * 9); // hexes within 8 steps
  for (const i of trees) {
    if (missing <= 0) break;
    map.terrain[i] = TERRAIN.GRASS;
    missing -= perHex;
  }
  despeckle(map, TERRAIN.FOREST);
}

/**
 * Cheapest route for laying a trail, from any hex in `starts` until `isGoal`.
 * Forest and rock are expensive rather than forbidden; `wiggle` makes the trail wind.
 * Returns a list of indices from start to goal, or null.
 */
function trailRoute(map, coast, starts, isGoal, wiggle, extra) {
  const n = map.cols * map.rows;
  const nb = neighborTable(map.cols, map.rows);
  const cost = new Float64Array(n).fill(Infinity);
  const prev = new Int32Array(n).fill(-1);
  const heap = new Heap();
  for (const s of starts) { cost[s] = 0; heap.push(0, s); }
  const factor = [Infinity, 3, 1, 0.45, 2.5, 5, 12];
  while (heap.size) {
    const [c, , i] = heap.pop();
    if (c > cost[i]) continue;
    if (isGoal(i)) {
      const out = [];
      for (let k = i; k !== -1; k = prev[k]) out.push(k);
      return out.reverse();
    }
    for (let k = 0; k < 6; k++) {
      const j = nb[i * 6 + k];
      if (j < 0 || map.terrain[j] === TERRAIN.SEA) continue;
      const d = Math.abs(map.level[i] - map.level[j]);
      const shore = coast[j] === 1 ? 3 : coast[j] === 2 ? 1.5 : 1; // trails keep off the shore
      const step = factor[map.terrain[j]] * wiggle[j] * shore * (extra ? extra[j] : 1) + (d <= 1 ? d * 0.6 : (d - 1) * 8);
      if (c + step < cost[j]) { cost[j] = c + step; prev[j] = i; heap.push(c + step, j); }
    }
  }
  return null;
}

/**
 * Makes the route a trail: every hex outside the base sites becomes PATH, with levels
 * pulled so that neighbours on the route differ at most one level. Hexes that are
 * already PATH, and the base sites, keep their level and act as anchors.
 */
function layTrail(map, route, zone) {
  const fixed = (i) => zone[i] || map.terrain[i] === TERRAIN.PATH;
  const isFixed = route.map(fixed);
  const nearBase = (i) => {
    for (const b of map.bases) {
      if (hexDistance(hexOf(map, i), b) <= 4) return map.level[indexOf(map, b.col, b.row)];
    }
    return 0;
  };
  for (let k = 0; k < route.length; k++) {
    if (isFixed[k]) continue;
    let end = k;
    while (end + 1 < route.length && !isFixed[end + 1]) end++;
    const right = end + 1 < route.length ? map.level[route[end + 1]] : 0;
    for (let m = k; m <= end; m++) {
      let lo = 1, hi = MAX_LEVEL;
      if (m > 0) { const p = map.level[route[m - 1]]; lo = Math.max(lo, p - 1); hi = Math.min(hi, p + 1); }
      const loPrev = lo, hiPrev = hi;
      if (right) { const steps = end + 1 - m; lo = Math.max(lo, right - steps); hi = Math.min(hi, right + steps); }
      const base = nearBase(route[m]);
      if (base) { lo = Math.max(lo, base - 1); hi = Math.min(hi, base + 1); }
      if (lo > hi) { lo = loPrev; hi = hiPrev; }
      map.level[route[m]] = clamp(map.level[route[m]], lo, hi);
    }
    k = end;
  }
  for (const i of route) if (!zone[i]) map.terrain[i] = TERRAIN.PATH;
}

/**
 * Bends a route into a smooth, meandering curve and turns it back into a chain of
 * neighbouring hexes. A search on hexes alone gives long runs along the hex rows,
 * which would show as straight ribbons in the landscape. The ends stay where they
 * are. Where the full swing would touch the sea, smaller swings are tried, and the
 * original route is kept when even those do.
 */
function meander(map, route, seed) {
  if (route.length < 6) return route;
  for (const swing of [20, 12, 6]) {
    const bent = bend(map, route, seed, swing);
    if (bent) return bent;
  }
  return route;
}

/** The route bent with a swing of up to `swing` metres, or null when it touches the sea. */
function bend(map, route, seed, swing) {
  const n = route.length;
  const pts = route.map((i) => hexCenter(colOf(map, i), rowOf(map, i)));
  // smooth the corners: average over a window that shrinks towards the fixed ends
  const smooth = pts.map((_, k) => {
    const w = Math.min(3, k, n - 1 - k);
    let x = 0, z = 0;
    for (let m = k - w; m <= k + w; m++) { x += pts[m].x; z += pts[m].z; }
    return { x: x / (2 * w + 1), z: z / (2 * w + 1) };
  });
  const arc = [0];
  for (let k = 1; k < n; k++) arc.push(arc[k - 1] + Math.hypot(smooth[k].x - smooth[k - 1].x, smooth[k].z - smooth[k - 1].z));
  const total = arc[n - 1];
  const curve = smooth.map((p, k) => {
    const a = smooth[Math.max(0, k - 1)], b = smooth[Math.min(n - 1, k + 1)];
    const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    const taper = clamp(Math.min(arc[k], total - arc[k]) / 30, 0, 1);
    // a swing of irregular length and size, so the bends never repeat
    const phase = (arc[k] / 100) * 2 * Math.PI + 2 * fbm(seed, arc[k] / 160, 0.5, 2);
    const offset = swing * (0.6 + 0.6 * fbm(seed + 1, arc[k] / 90, 0.5, 2)) * Math.sin(phase) * taper;
    return { x: p.x - ((b.z - a.z) / len) * offset, z: p.z + ((b.x - a.x) / len) * offset };
  });
  // back to hexes: sample the curve finely and keep every new hex
  const out = [route[0]];
  const isNeighbor = (i, j) => neighbors(colOf(map, i), rowOf(map, i)).some((h) => h.col === colOf(map, j) && h.row === rowOf(map, j));
  for (let k = 1; k < n; k++) {
    const a = curve[k - 1], b = curve[k];
    const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 1.5));
    for (let m = 1; m <= steps; m++) {
      const t = m / steps;
      const h = worldToHex(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t);
      if (!inBounds(map, h.col, h.row)) return null;
      const i = indexOf(map, h.col, h.row);
      const last = out[out.length - 1];
      if (i === last) continue;
      if (!isNeighbor(last, i)) {
        // the curve passed exactly through a corner: step through a shared neighbour
        const shared = neighbors(colOf(map, last), rowOf(map, last))
          .filter((q) => inBounds(map, q.col, q.row))
          .map((q) => indexOf(map, q.col, q.row))
          .find((j) => isNeighbor(j, i));
        if (shared === undefined) return null;
        out.push(shared);
      }
      out.push(i);
    }
  }
  if (out[out.length - 1] !== route[n - 1]) return null;
  // cut loops where the curve came back to a hex it already visited
  const chain = [];
  const at = new Map();
  for (const i of out) {
    if (at.has(i)) {
      const keep = at.get(i);
      for (const j of chain.splice(keep + 1)) at.delete(j);
      continue;
    }
    at.set(i, chain.length);
    chain.push(i);
  }
  return chain.some((i) => map.terrain[i] === TERRAIN.SEA) ? null : chain;
}

/**
 * Meanders only the stretches of a route that are not trail yet, so a new trail joins
 * and follows existing ones instead of running beside them.
 */
function meanderNew(map, route, seed) {
  const isTrail = (i) => map.terrain[i] === TERRAIN.PATH;
  const out = [];
  let k = 0;
  while (k < route.length) {
    if (isTrail(route[k])) { out.push(route[k++]); continue; }
    let e = k;
    while (e + 1 < route.length && !isTrail(route[e + 1])) e++;
    // bend the new stretch between its anchors on existing trail (or the route ends)
    const a = k > 0 ? k - 1 : k, b = e + 1 < route.length ? e + 1 : e;
    const bent = meander(map, route.slice(a, b + 1), seed + k);
    out.push(...bent.slice(a === k ? 0 : 1, b === e ? bent.length : bent.length - 1));
    k = e + 1;
  }
  return out;
}

/** Steps 6 to 8: main trail, a second route around its middle, and side branches. */
function layTrails(map, s, zone, coast, rand) {
  const n = map.cols * map.rows;
  const sWiggle = derive(s, 11);
  const wiggle = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const { x, z } = hexCenter(colOf(map, i), rowOf(map, i));
    // cheap along the contour lines of a noise field, so trails meander like real ones
    const d1 = Math.abs(fbm(sWiggle, x / 60, z / 60, 3) - 0.5);
    const d2 = Math.abs(fbm(sWiggle + 17, x / 60, z / 60, 3) - 0.5);
    wiggle[i] = 0.2 + 3 * Math.min(1, Math.min(d1, d2) / 0.06);
  }
  const [a, b] = map.bases;
  const ia = indexOf(map, a.col, a.row), ib = indexOf(map, b.col, b.row);
  const sBend = derive(s, 12);
  const found = trailRoute(map, coast, [ia], (i) => i === ib, wiggle, null);
  if (!found) return false;
  const main = meander(map, found, sBend);
  layTrail(map, main, zone);

  // second route: the middle of the main trail and its surroundings are six times as expensive
  const middle = main.slice(Math.floor(main.length * 0.25), Math.ceil(main.length * 0.75)).map((i) => hexOf(map, i));
  const extra = new Float64Array(n).fill(1);
  for (const h of middle) for (const j of hexesWithin(map, h, 3)) extra[j] = 6;
  const second = trailRoute(map, coast, [ia], (i) => i === ib, wiggle, extra);
  if (second) layTrail(map, meanderNew(map, second, sBend + 1), zone);

  // side branches from a grass hex at least 8 from any trail back to the nearest trail
  const nb = neighborTable(map.cols, map.rows);
  const branches = 2 + Math.floor(rand() * 3);
  for (let k = 0; k < branches; k++) {
    const dist = new Int32Array(n).fill(-1);
    const queue = [];
    for (let i = 0; i < n; i++) if (map.terrain[i] === TERRAIN.PATH) { dist[i] = 0; queue.push(i); }
    for (let q = 0; q < queue.length; q++) {
      for (let m = 0; m < 6; m++) {
        const j = nb[queue[q] * 6 + m];
        if (j >= 0 && dist[j] < 0) { dist[j] = dist[queue[q]] + 1; queue.push(j); }
      }
    }
    const leftHalf = k % 2 === 0;
    const candidates = [];
    for (let i = 0; i < n; i++) {
      if (map.terrain[i] !== TERRAIN.GRASS || zone[i] || dist[i] < 8 || coast[i] < 2) continue;
      const h = hexOf(map, i);
      if (leftHalf !== h.col < map.cols / 2) continue;
      if (hexDistance(h, a) <= 6 || hexDistance(h, b) <= 6) continue;
      candidates.push(i);
    }
    if (!candidates.length) continue;
    const target = candidates[Math.floor(rand() * candidates.length)];
    const awayFromBases = (i) => hexDistance(hexOf(map, i), a) > 4 && hexDistance(hexOf(map, i), b) > 4;
    const route = trailRoute(map, coast, [target], (i) => map.terrain[i] === TERRAIN.PATH && awayFromBases(i), wiggle, null);
    if (route) layTrail(map, meanderNew(map, route.reverse(), sBend + 2 + k), zone);
  }
  return true;
}

/** One full attempt with seed `s`. Returns the map, or null when a step finds no solution. */
function attempt(s, cols, rows) {
  const map = createMap(cols, rows, s);
  const rand = mulberry32(derive(s, 0));
  const land = shapeIsland(map, s, rand);
  const coast = coastDistance(map, land);
  shapeHeights(map, s, land, coast, rand);
  const zone = placeBases(map, coast);
  if (!zone) return null;
  const forestScore = paintGround(map, s, land, coast, zone);
  if (!layTrails(map, s, zone, coast, rand)) return null;
  balanceSurroundings(map, forestScore);
  return map;
}

/**
 * Like generateMap, plus how it went: attempts used, and whether no attempt met all
 * rules so the attempt with the fewest broken rules was returned (fallback).
 * opts.onAttempt(k, broken, map, error) is called after every attempt, for tuning and
 * diagnostics: broken and map are null when the attempt found no solution, and error is
 * set when it threw (which would be a bug; the tests check that it never happens).
 */
export function generateMapDetailed(seed, opts = {}) {
  const size = (v, fallback) => (Number.isInteger(v) && v > 0 && v <= 1000 ? v : fallback);
  const cols = size(opts.cols, 80), rows = size(opts.rows, 50);
  let best = null, bestBroken = null;
  for (let k = 0; k < MAX_ATTEMPTS; k++) {
    let map = null, error = null;
    try {
      map = attempt(k === 0 ? seed >>> 0 : derive(seed, 1000 + k), cols, rows);
    } catch (e) {
      error = e; // never throw to the caller: count it as a failed attempt and go on
    }
    if (!map) { if (opts.onAttempt) opts.onAttempt(k, null, null, error); continue; }
    map.seed = seed;
    const broken = checkRules(map);
    if (opts.onAttempt) opts.onAttempt(k, broken, map, null);
    if (!broken.length) return { map, attempts: k + 1, fallback: false, broken };
    if (!best || broken.length < bestBroken.length) { best = map; bestBroken = broken; }
  }
  if (best) return { map: best, attempts: MAX_ATTEMPTS, fallback: true, broken: bestBroken };
  return { map: createMap(cols, rows, seed), attempts: MAX_ATTEMPTS, fallback: true, broken: checkRules(createMap(cols, rows, seed)) };
}

/** A playable island for `seed`, the same map for the same seed. Never throws. */
export function generateMap(seed, opts = {}) {
  return generateMapDetailed(seed, opts).map;
}
