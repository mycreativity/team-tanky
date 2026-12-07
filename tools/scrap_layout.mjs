#!/usr/bin/env node
// Lays out the neutral scrap of a level (polish task t38) and checks it: writes levels/<name>/scrap.json
// (never the exported level files; the owner may edit the JSON, `--check` re-runs the checks on it).
//
//   node tools/scrap_layout.mjs [--check] [level ...]     default: island_03
//
// The layout (generate): a central scrapyard of 12 items (4 heaps, 3 cars, 5 bars: 255 money) and extra
// small cars in mirrored pairs: PAIRS_ROUTE pairs beside the route between the bases, PAIRS_SCOUT pairs
// well off it. "Fair" means the route time of a salvage tank (RULES.salvage.uphillK, the grid without
// wrecks: what salvageNav is) from the point in front of its base's salvage door to the item. The yard lies
// along the band of cells where both doors' times agree (an item each is within FAIR of equal); a pair's two
// cars are within FAIR of each other, one near each base.
//
// A layout passes (checkLayout) when every item:
//   - is a known kind, on the level, on dry open drivable ground (every cell within its radius + a tank's + OPEN
//     is drivable, no water or mud), in the region of both salvage doors, and reachable from both;
//   - keeps clear of the plateau in front of side 0's base (PLATEAU: it would worsen that side's bias), the
//     base footprints (BASE_CLEAR), the salvage door approach points (DOOR_CLEAR), bridges (BRIDGE_CLEAR) and
//     the other items;
//   and the layout as a whole:
//   - with every item blocking its cells, the base-to-base route still exists and costs at most ROUTE_SLACK
//     more (no road, bridge or apron is cut);
//   - each yard item's out-trip times from the two doors differ by at most FAIR (share of their mean), each
//     pair's two cars' times (A from side 0's door, B from side 1's) likewise.
// Reports the times of every item (out, and the round trip with the tow's slower way back).

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadLevelFromDisk } from '../server/level_fs.js';
import { buildNavGrid, nearestDrivable, regionAt, relabelRegions, blockCircle, TANK_RADIUS, WATER_LEVEL, cellIndex } from '../src/world/navgrid.js';
import { baseDistance, sampleHeight, SCRAP_FILE, SCRAP_KINDS, GROUND } from '../src/world/level.js';
import { findNavPath, uphillFactor } from '../src/sim/navpath.js';
import { doorPlane } from '../src/sim/doors.js';
import { APPROACH } from '../src/sim/salvage.js';
import { RULES, bodyRadiusOf } from '../src/sim/rules.js';
import { mulberry32 } from '../src/sim/rng.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const PLATEAU = { x0: 170, x1: 230, z0: 100, z1: 170 }; // island_03: in front of side 0's base; nothing here (a bias already)
export const FAIR = 0.05; // the most two route times may differ, as a share of their mean
const GEN_FAIR = 0.049; // what the generator aims for (the grid search is not the smoothed route)
const ROUTE_SLACK = 0.03; // the base-to-base route may cost at most this much more with the scrap on it
const OPEN = 0.5; // metres of drivable ground beyond a tank's reach round an item
const ROUTE_CLEAR = 5.5; // metres an item keeps from the fastest route between the doors (its footprint adds to this)
const BASE_CLEAR = 25, DOOR_CLEAR = 22, BRIDGE_CLEAR = 10, GAP = 1.5; // metres
const SALVAGE_DOOR = 1;
const YARD = ['heap', 'car', 'bars', 'heap', 'bars', 'car', 'bars', 'heap', 'bars', 'car', 'heap', 'bars']; // 255 money
const PAIRS_ROUTE = 3, PAIRS_SCOUT = 2;
const YARD_REACH = 18; // metres: the radius in which the yard's centre counts balanced cells

const k = RULES.salvage.uphillK;
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

/** Where a loaded salvage tank turns in for `side`'s salvage door (salvage.js goHome), on the grid. */
export function approachPoint(level, nav, side) {
  const site = level.baseSites.find((s) => s.side === side), p = doorPlane(site, SALVAGE_DOOR);
  const a = { x: p.x + p.nx * APPROACH, z: p.z + p.nz * APPROACH };
  const near = nearestDrivable(nav, a.x, a.z, 6) ?? a;
  return nearestDrivable(nav, near.x, near.z, 6, regionAt(nav, near.x, near.z)) ?? near;
}

/** Travel time in seconds from `from` to every cell of the grid (Dijkstra, the router's step costs; Infinity where unreachable). */
export function timeField(nav, from) {
  const { nx, nz, cell, speed, gx, gz } = nav, n = nx * nz, t = new Float64Array(n).fill(Infinity);
  const heap = [[0, cellIndex(nav, from.x, from.z)]];
  t[heap[0][1]] = 0;
  const push = (e) => { let i = heap.push(e) - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= e[0]) break; heap[i] = heap[p]; i = p; } heap[i] = e; };
  const pop = () => {
    const top = heap[0], last = heap.pop();
    if (heap.length) { let i = 0; for (;;) { let c = 2 * i + 1; if (c >= heap.length) break; if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++; if (heap[c][0] >= last[0]) break; heap[i] = heap[c]; i = c; } heap[i] = last; }
    return top;
  };
  const DX = [1, -1, 0, 0, 1, 1, -1, -1], DZ = [0, 0, 1, -1, 1, -1, 1, -1];
  while (heap.length) {
    const [d, o] = pop();
    if (d > t[o]) continue;
    const ix = o % nx, iz = (o - ix) / nx;
    for (let m = 0; m < 8; m++) {
      const jx = ix + DX[m], jz = iz + DZ[m];
      if (jx < 0 || jz < 0 || jx >= nx || jz >= nz) continue;
      const p = jz * nx + jx;
      if (speed[p] === 0 || (m >= 4 && (speed[iz * nx + jx] === 0 || speed[jz * nx + ix] === 0))) continue;
      const grade = ((gx[o] + gx[p]) * DX[m] + (gz[o] + gz[p]) * DZ[m]) / (m >= 4 ? 2 * Math.SQRT2 : 2);
      const s = ((speed[o] + speed[p]) / 2) * uphillFactor(grade, k);
      const c = d + ((m >= 4 ? Math.SQRT2 : 1) * cell) / s;
      if (c < t[p]) { t[p] = c; push([c, p]); }
    }
  }
  return t;
}

const shareDiff = (a, b) => Math.abs(a - b) / ((a + b) / 2);
const inPlateau = (x, z, m = 0) => x > PLATEAU.x0 - m && x < PLATEAU.x1 + m && z > PLATEAU.z0 - m && z < PLATEAU.z1 + m;
const pathWeight = (level, x, z) => {
  const g = level.ground, i = Math.min(g.nx - 1, Math.round((x - level.minX) / g.cell)), j = Math.min(g.nz - 1, Math.round((z - level.minZ) / g.cell));
  return g.data[(j * g.nx + i) * 8 + GROUND.indexOf('path')];
};

/** Everything the checks and the generator share about a level: grid, doors, time fields, bridges. */
export function context(level) {
  const nav = buildNavGrid(level);
  const door = [0, 1].map((s) => approachPoint(level, nav, s));
  const field = door.map((d) => timeField(nav, d));
  const bridges = level.props.filter((p) => String(p.kind).startsWith('bridge'));
  const route = findNavPath(nav, door[0], door[1], k);
  return { level, nav, door, field, bridges, route };
}

/** Why a spot cannot hold an item of `kind` (a string), or null. Shared by the generator and checkLayout. */
export function spotProblem(c, kind, x, z) {
  const { level, nav } = c, r = bodyRadiusOf(kind);
  if (!(x >= level.minX && x <= level.minX + level.width && z >= level.minZ && z <= level.minZ + level.depth)) return 'off the level';
  if (inPlateau(x, z, r)) return 'on the plateau in front of side 0\'s base';
  const o = cellIndex(nav, x, z);
  if (o < 0 || nav.speed[o] === 0) return 'on blocked ground';
  if (nav.mud[o] > 64 || sampleHeight(level, x, z) < WATER_LEVEL + 0.3) return 'in water or mud';
  if (nav.region[o] !== regionAt(nav, c.door[0].x, c.door[0].z) || nav.region[o] !== regionAt(nav, c.door[1].x, c.door[1].z)) return 'in a region the doors do not reach';
  let open = true;
  const reach = r + TANK_RADIUS + OPEN;
  for (let dz = -reach; dz <= reach && open; dz += nav.cell) for (let dx = -reach; dx <= reach; dx += nav.cell) {
    if (dx * dx + dz * dz > reach * reach) continue;
    const q = cellIndex(nav, x + dx, z + dz);
    if (q < 0 || nav.speed[q] === 0) { open = false; break; }
  }
  if (!open) return 'not on open ground (an obstacle within its reach)';
  for (const b of level.baseSites) if (baseDistance(b, x, z) < BASE_CLEAR) return 'too near a base';
  for (const d of c.door) if (dist(d, { x, z }) < DOOR_CLEAR) return 'too near a salvage door';
  for (const b of c.bridges) if (Math.hypot(b.x - x, b.z - z) < BRIDGE_CLEAR + r) return 'on a bridge';
  if (pathWeight(level, x, z) > 100) return 'on a road';
  if (nearRoute(c, { x, z }) < ROUTE_CLEAR + r) return 'on the route between the bases';
  return null;
}

/** The out-trip and back-trip times of an item at (x, z) for both doors: {out: [s0, s1], round: [s0, s1]} (Infinity when a route is missing). */
export function itemTimes(c, it) {
  const out = [], round = [];
  for (const side of [0, 1]) {
    const a = c.door[side];
    const go = findNavPath(c.nav, a, it, k), back = findNavPath(c.nav, it, a, k);
    out.push(go ? go.cost : Infinity);
    round.push(go && back ? go.cost + back.cost / RULES.salvage.towSpeedFactor : Infinity);
  }
  return { out, round };
}

/** A copy of the grid with every item's footprint blocked (as reblockWrecks does). */
function blocked(nav, items) {
  const n = { ...nav, speed: Float32Array.from(nav.speed), region: new Int32Array(nav.region.length) };
  for (const it of items) blockCircle(n, it.x, it.z, bodyRadiusOf(it.kind) + TANK_RADIUS);
  relabelRegions(n);
  return n;
}

/**
 * Checks `items` ([{kind, x, z, heading, group, pair}]; group 'yard', 'route', 'scout'; pair: the id shared by a
 * pair's two cars, side 0's car (base 0) first) on the context `c`. Returns {problems: [string], rows: [{item, out, round, fair}], pairs: [...], route}.
 */
export function checkLayout(c, items) {
  const problems = [], rows = [], pairs = [];
  items.forEach((it, i) => {
    const tag = `item ${i} (${it.kind} at ${it.x}, ${it.z})`;
    if (!SCRAP_KINDS.includes(it.kind)) { problems.push(`${tag}: unknown kind`); return; }
    const why = spotProblem(c, it.kind, it.x, it.z);
    if (why) problems.push(`${tag}: ${why}`);
    items.forEach((o, j) => { if (j > i && dist(it, o) < bodyRadiusOf(it.kind) + bodyRadiusOf(o.kind) + GAP) problems.push(`${tag}: touches item ${j}`); });
    const t = itemTimes(c, it);
    if (!t.out.every(Number.isFinite)) problems.push(`${tag}: no route from a door`);
    rows.push({ item: it, ...t, fair: shareDiff(t.out[0], t.out[1]) });
  });
  for (const r of rows) if (r.item.group === 'yard' && r.fair > FAIR) problems.push(`yard item at ${r.item.x}, ${r.item.z}: door times ${r.out[0].toFixed(1)} / ${r.out[1].toFixed(1)} s differ by ${(r.fair * 100).toFixed(1)} %`);
  const ids = [...new Set(items.filter((it) => it.pair !== undefined).map((it) => it.pair))];
  for (const id of ids) {
    const [a, b] = rows.filter((r) => r.item.pair === id);
    if (!a || !b) { problems.push(`pair ${id}: not two cars`); continue; }
    const f = shareDiff(a.out[0], b.out[1]); // side 0's car from side 0's door, side 1's from side 1's
    pairs.push({ id, group: a.item.group, a: a.out[0], b: b.out[1], fair: f, round: shareDiff(a.round[0], b.round[1]) });
    if (f > FAIR) problems.push(`pair ${id}: ${a.out[0].toFixed(1)} s from door 0 and ${b.out[1].toFixed(1)} s from door 1 differ by ${(f * 100).toFixed(1)} %`);
  }
  const nb = blocked(c.nav, items);
  const [d0, d1] = c.door;
  const after = regionAt(nb, d0.x, d0.z) === regionAt(nb, d1.x, d1.z) ? findNavPath(nb, d0, d1, k) : null;
  if (!after) problems.push('with the scrap on it the doors are no longer connected');
  else if (after.cost > c.route.cost * (1 + ROUTE_SLACK)) problems.push(`the route between the doors costs ${(after.cost / c.route.cost * 100 - 100).toFixed(1)} % more with the scrap on it`);
  return { problems, rows, pairs, route: { before: c.route.cost, after: after?.cost ?? Infinity } };
}

// ---------------------------------------------------------------------------
// Generating

/** Every spot on a 1 m lattice that can hold a `kind` item, as {x, z, o, t0, t1} (o and the times of the grid cell under it). */
function candidates(c, kind) {
  const { nav, level } = c, out = [];
  for (let z = level.minZ; z <= level.minZ + level.depth; z += 1) for (let x = level.minX; x <= level.minX + level.width; x += 1) {
    const o = cellIndex(nav, x, z);
    if (o < 0) continue;
    const t0 = c.field[0][o], t1 = c.field[1][o];
    if (!Number.isFinite(t0) || !Number.isFinite(t1)) continue;
    if (spotProblem(c, kind, x, z) === null) out.push({ x, z, o: out.length, t0, t1 });
  }
  return out;
}

function nearRoute(c, p) { return Math.min(...c.route.points.slice(1).map((b, i) => distToSegment(p, c.route.points[i], b))); }
function distToSegment(p, a, b) {
  const dx = b.x - a.x, dz = b.z - a.z, l2 = dx * dx + dz * dz;
  const t = l2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / l2)) : 0;
  return Math.hypot(p.x - a.x - t * dx, p.z - a.z - t * dz);
}
/** The point `s` seconds along the route from door 0 (side 0), or from door 1 when `side` is 1. */
function routePoint(c, s, side) {
  const pts = side === 0 ? c.route.points : [...c.route.points].reverse();
  let left = s;
  for (let i = 1; i < pts.length; i++) {
    const t = findNavPath(c.nav, pts[i - 1], pts[i], k)?.cost ?? Infinity;
    if (left <= t) { const f = left / t; return { x: pts[i - 1].x + (pts[i].x - pts[i - 1].x) * f, z: pts[i - 1].z + (pts[i].z - pts[i - 1].z) * f }; }
    left -= t;
  }
  return pts[pts.length - 1];
}

/** The fair layout for the context `c` (see the header): an array of items. */
export function generate(c) {
  const rand = mulberry32(38);
  const heading = () => Math.round((rand() * 2 * Math.PI - Math.PI) * 1e3) / 1e3;
  const items = [];
  const memo = new Map();
  const realFair = (u) => { const key = u.x * 1e4 + u.z; if (!memo.has(key)) { const t = itemTimes(c, u).out; memo.set(key, shareDiff(t[0], t[1])); } return memo.get(key); };
  const free = (p, kind) => items.every((o) => dist(p, o) >= bodyRadiusOf(kind) + bodyRadiusOf(o.kind) + GAP + 0.5);
  // The yard: the centre with the most well-balanced cells round it, then each item (heaps first) on the free
  // balanced cell of its kind nearest to the centre.
  const fair = (t) => shareDiff(t.t0, t.t1);
  const byKind = Object.fromEntries(SCRAP_KINDS.map((kind) => [kind, candidates(c, kind).filter((t) => fair(t) <= GEN_FAIR)]));
  const bal = byKind.heap;
  const scored = bal.map((t) => ({ t, n: bal.filter((u) => dist(t, u) <= YARD_REACH).length })).sort((a, b) => b.n - a.n || a.t.o - b.t.o);
  const order = YARD.map((kind, i) => ({ kind, i })).sort((a, b) => bodyRadiusOf(b.kind) - bodyRadiusOf(a.kind) || a.i - b.i);
  let yard = null, centre = null;
  for (const { t: ctr } of scored.slice(0, 60)) { // the first centre (most balanced cells round it) where all items fit
    const placed = [];
    const fits = (u, kind) => placed.every((o) => dist(u, o) >= bodyRadiusOf(kind) + bodyRadiusOf(o.kind) + GAP + 0.5);
    for (const { kind, i } of order) {
      const t = byKind[kind].filter((u) => dist(u, ctr) <= 3 * YARD_REACH && fits(u, kind)).sort((a, b) => dist(a, ctr) - dist(b, ctr) || a.o - b.o).find((u) => realFair(u) <= GEN_FAIR);
      if (!t) break;
      placed.push({ kind, x: t.x, z: t.z, heading: heading(), group: 'yard', i });
    }
    if (placed.length === YARD.length) { yard = placed.sort((a, b) => a.i - b.i); centre = ctr; break; }
  }
  if (!yard) throw new Error('no balanced ground for a scrapyard of this size');
  items.push(...yard.map(({ i, ...it }) => it));
  const best = { t: centre };
  // Pairs beside the route: two cars the same route time from their doors, ROUTE_OFF metres off the road.
  const small = candidates(c, 'car').filter((t) => items.every((o) => dist(t, o) > 40));
  const take = (list, p, fairTo, side, group) => {
    // The candidate nearest to the wanted point whose real route time is within GEN_FAIR of `fairTo` (null: any).
    for (const t of list.slice().sort((a, b) => dist(a, p) - dist(b, p) || a.o - b.o)) {
      if (!free(t, 'car')) continue;
      if (fairTo !== null) {
        const real = itemTimes(c, t).out[side];
        if (shareDiff(real, fairTo) > GEN_FAIR) continue;
      }
      return t;
    }
    throw new Error(`no spot for a ${group} car near ${p.x.toFixed(0)}, ${p.z.toFixed(0)}`);
  };
  const total = c.route.cost;
  let pairId = 1;
  for (let i = 0; i < PAIRS_ROUTE; i++) {
    const s = total * (0.22 + 0.17 * i), flip = i % 2 ? -1 : 1;
    const wantA = routePoint(c, s, 0), wantB = routePoint(c, s, 1);
    const roadside = (p) => { const d = nearRoute(c, p); return d <= 18; };
    const A = take(small.filter((t) => roadside(t) && t.t0 > 0), { x: wantA.x, z: wantA.z + flip * 8 }, null, 0, 'route');
    const tA = itemTimes(c, A).out[0];
    const B = take(small.filter((t) => roadside(t)), { x: wantB.x, z: wantB.z - flip * 8 }, tA, 1, 'route');
    items.push({ kind: 'car', x: A.x, z: A.z, heading: heading(), group: 'route', pair: pairId }, { kind: 'car', x: B.x, z: B.z, heading: heading(), group: 'route', pair: pairId });
    pairId++;
  }
  // Pairs off the route: scouting spots, 45 to 95 m from the road and the yard, far from each other.
  const far = small.filter((t) => { const d = nearRoute(c, t); return d >= 45 && d <= 95 && dist(t, best.t) > 70; });
  for (let i = 0; i < PAIRS_SCOUT; i++) {
    const s = total * (0.25 + 0.2 * i);
    const apart = (t) => Math.min(...items.map((o) => dist(t, o)));
    const sideA = far.filter((t) => t.t0 > s * 0.8 && t.t0 < s * 1.2 && t.t0 < t.t1);
    const pa = sideA.reduce((b, t) => (!b || apart(t) > apart(b) ? t : b), null);
    if (!pa) throw new Error('no off-route spot for a scouting pair');
    const A = take([pa], pa, null, 0, 'scout');
    const tA = itemTimes(c, A).out[0];
    const sideB = far.filter((t) => t.t1 > tA * 0.9 && t.t1 < tA * 1.1 && t.t1 < t.t0 && free(t, 'car'));
    const pb = sideB.reduce((b, t) => (!b || apart(t) > apart(b) ? t : b), null);
    if (!pb) throw new Error('no off-route spot for the other car of a scouting pair');
    const B = take(sideB.sort((x, y) => dist(x, pb) - dist(y, pb)), pb, tA, 1, 'scout');
    items.push({ kind: 'car', x: A.x, z: A.z, heading: heading(), group: 'scout', pair: pairId }, { kind: 'car', x: B.x, z: B.z, heading: heading(), group: 'scout', pair: pairId });
    pairId++;
  }
  return items.map((it) => ({ ...it, x: Math.round(it.x * 10) / 10, z: Math.round(it.z * 10) / 10 }));
}

// ---------------------------------------------------------------------------

const fileOf = (name) => path.join(ROOT, 'levels', name, SCRAP_FILE);
const json = (items) => '{\n  "items": [\n' + items.map((it) => '    ' + JSON.stringify(it)).join(',\n') + '\n  ]\n}\n';

function report(name, items, res) {
  const value = items.reduce((s, it) => s + RULES.scrap[it.kind], 0), yard = items.filter((it) => it.group === 'yard');
  console.log(`${name}: ${items.length} items, ${value} money (yard ${yard.length} items, ${yard.reduce((s, it) => s + RULES.scrap[it.kind], 0)})`);
  console.log('  group  kind   x       z       door0 s  door1 s  diff    round-trip s (0 / 1)');
  for (const r of res.rows) console.log(`  ${(r.item.group ?? '').padEnd(6)} ${r.item.kind.padEnd(5)} ${String(r.item.x).padStart(6)}  ${String(r.item.z).padStart(6)}  ${r.out[0].toFixed(1).padStart(7)}  ${r.out[1].toFixed(1).padStart(7)}  ${(r.fair * 100).toFixed(1).padStart(4)} %   ${r.round[0].toFixed(1)} / ${r.round[1].toFixed(1)}`);
  for (const p of res.pairs) console.log(`  pair ${p.id} (${p.group}): car A ${p.a.toFixed(1)} s from door 0, car B ${p.b.toFixed(1)} s from door 1: ${(p.fair * 100).toFixed(1)} % (round trip ${(p.round * 100).toFixed(1)} %)`);
  const yf = res.rows.filter((r) => r.item.group === 'yard').map((r) => r.fair), pf = res.pairs.map((p) => p.fair);
  console.log(`  worst yard item ${(Math.max(...yf) * 100).toFixed(1)} %, worst pair ${(Math.max(...pf) * 100).toFixed(1)} % (limit ${FAIR * 100} %); base-to-base route ${res.route.before.toFixed(1)} s, ${res.route.after.toFixed(1)} s with the scrap`);
}

async function main(argv) {
  const check = argv.includes('--check');
  const names = argv.filter((a) => !a.startsWith('--'));
  let failed = false;
  for (const name of names.length ? names : ['island_03']) {
    const level = await loadLevelFromDisk(ROOT, name);
    const c = context(level);
    let items;
    if (check) {
      if (!fs.existsSync(fileOf(name))) { console.log(`${name}: no ${SCRAP_FILE}`); failed = true; continue; }
      items = JSON.parse(fs.readFileSync(fileOf(name), 'utf8')).items;
    } else {
      items = generate(c);
    }
    const res = checkLayout(c, items);
    report(name, items, res);
    if (res.problems.length) { console.log(`${name}: FAILS\n  ${res.problems.join('\n  ')}`); failed = true; continue; }
    console.log(`${name}: passes`);
    if (!check) { fs.writeFileSync(fileOf(name), json(items)); console.log(`${name}: wrote ${path.relative(ROOT, fileOf(name))}`); }
  }
  if (failed) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv.slice(2));
