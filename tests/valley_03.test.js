// valley_03, the shot-up village on a dry riverbed (levels/valley_03/build.py, issue #357): valley_02's frame (210 x 252 m
// closed by a rock rim, HQs 150 m apart with a flat pad round each), grassland in the south, desert in the north. Three ways
// cross the bed (west, village, east) and each works alone. Fair by half-turn symmetry: only the looks differ.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { loadLevelFromDisk } from '../server/level_fs.js';
import { isTreeKind, propColliders, sampleHeight } from '../src/world/level.js';
import { buildNavGrid, regionAt, speedAt } from '../src/world/navgrid.js';
import { checkLevel } from '../src/world/level_check.js';
import { baseOf, createMatch } from '../src/sim/match.js';
import { canPlace, footprint, frontDir } from '../src/sim/structures.js';
import { findNavPath } from '../src/sim/navpath.js';
import { atlasFilesFor } from '../src/render/impostor_layout.js';
import { forEachCell, variant, weight } from './helpers/island.js';

const NAME = 'valley_03', ROOT = new URL('..', import.meta.url).pathname;
const CENTRE = { x: 105, z: 126 };
const FAIR = 0.05;
const EDGE = 4; // metres from the level's edge no unit comes
const PAD = { x: 20, z: 15 }; // half the flat room round each HQ the extensions need (40 x 30 m, as in valley_02)
const WAYS = { west: [43, 67], village: [90, 120], east: [143, 167] }; // where each way crosses the bed: x from, to
const TWIN_WAY = { west: 'east', village: 'village', east: 'west' }; // the way that is its half-turned twin
const FLANK_AT_MOST = 1.2; // a way round the village takes at most this many times the village road's time
const BETWEEN_WALLS = [12, 16]; // metres from house to house: a fight of three or four tanks fits, and the houses still make one village
const ROAD_FREE = 10; // metres the village road is free from wall to wall at least: two heavies pass each other
const LOOSE = ['rubble_', 'scrap_', 'bush_']; // the village's loose things: they block nothing and give no cover, so they need no twin

const level = await loadLevelFromDisk(ROOT, NAME), nav = buildNavGrid(level);
const bases = [0, 1].map((s) => baseOf(level, s));
const home = regionAt(nav, bases[0].x, bases[0].z);
const blocking = level.props.filter((p) => p.blocks);
const twin = (p) => ({ x: 2 * CENTRE.x - p.x, z: 2 * CENTRE.z - p.z });
const river = (x) => CENTRE.z + 9 * Math.sin((2 * Math.PI * (x - CENTRE.x)) / 140); // the bed's middle line (build.py river_z)
const houses = blocking.filter((p) => p.kind.startsWith('house_'));
const time = (a, b, n = nav) => findNavPath(n, a, b)?.cost ?? Infinity;
const village = metres(findNavPath(nav, bases[0], bases[1]).points).filter((p) => Math.abs(p.z - CENTRE.z) < 40); // the way from HQ to HQ through the village
const off = (a, b) => Math.abs(a - b) / Math.min(a, b);

/** The points of a route a metre apart. */
function metres(points) {
  return points.slice(1).flatMap((b, i) => {
    const a = points[i], n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z));
    return Array.from({ length: n }, (_, k) => ({ x: a.x + ((b.x - a.x) * k) / n, z: a.z + ((b.z - a.z) * k) / n }));
  });
}

test('valley_03: the level folder: valley_02\'s frame, 210 x 252 m, seen from behind the HQs, its own zoom, no scrap', () => {
  assert.equal(level.name, NAME);
  assert.deepEqual([level.minX, level.minZ, level.width, level.depth], [0, 0, 210, 252]);
  assert.equal(level.camera, 'behind');
  assert.deepEqual(level.field, { minX: 0, maxX: 210, minZ: 0, maxZ: 252 });
  assert.deepEqual(level.zoom, { min: 50, max: 270 });
  assert.deepEqual([bases[0].x, bases[0].z, bases[1].x, bases[1].z], [105, 201, 105, 51], 'side 0 south, side 1 north, centred, 150 m apart');
  assert.ok(!fs.existsSync(new URL(`../levels/${NAME}/scrap.json`, import.meta.url)), 'no scrap.json');
  assert.deepEqual(level.scrap ?? [], []);
});

test('valley_03: base_sites.json names the same HQ spots, each facing the other', () => {
  const sites = JSON.parse(fs.readFileSync(new URL(`../levels/${NAME}/base_sites.json`, import.meta.url), 'utf8')).bases;
  assert.deepEqual(sites.map((s) => s.side).sort(), [0, 1]);
  for (const s of sites) {
    const b = bases[s.side], other = bases[1 - s.side];
    assert.deepEqual([s.x, s.z], [b.x, b.z]);
    const facing = Math.atan2(other.z - b.z, other.x - b.x);
    assert.ok(Math.abs(s.heading - facing) < 1e-3, `side ${s.side}: heading ${s.heading}, facing ${facing}`);
  }
});

test('valley_03: breaks no rule of the level check', () => {
  assert.deepEqual(checkLevel(level, nav), []);
});

test('valley_03: one closed field: both HQs in one region, about 200 x 240 m of it, never near the level\'s edge', () => {
  let cells = 0, edge = Infinity, x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  const outside = [];
  forEachCell(nav, (o, x, z) => {
    if (nav.speed[o] > 0 && nav.region[o] !== home) outside.push(`(${x}, ${z})`);
    if (nav.region[o] !== home) return;
    cells++;
    edge = Math.min(edge, x - level.minX, z - level.minZ, level.minX + level.width - x, level.minZ + level.depth - z);
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z);
  });
  console.log(`# reachable ${(cells * nav.cell ** 2 / 1e4).toFixed(2)} ha, x ${x0} to ${x1}, z ${z0} to ${z1}, at least ${edge} m from the level's edge`);
  assert.equal(regionAt(nav, bases[1].x, bases[1].z), home);
  assert.ok(edge > EDGE, `${edge} m`);
  assert.ok(x1 - x0 >= 190 && x1 - x0 <= 210 && z1 - z0 >= 230 && z1 - z0 <= 250, `${x1 - x0} x ${z1 - z0} m`);
  assert.deepEqual(outside, [], 'no open cell outside the field');
});

test('valley_03: a flat pad of at least 40 x 30 m round each HQ, drivable all over, nothing that blocks on it', () => {
  for (const b of bases) {
    let lo = Infinity, hi = -Infinity;
    for (let x = b.x - PAD.x; x <= b.x + PAD.x; x += 1) for (let z = b.z - PAD.z; z <= b.z + PAD.z; z += 1) {
      const h = sampleHeight(level, x, z);
      lo = Math.min(lo, h); hi = Math.max(hi, h);
      assert.ok(speedAt(nav, x, z) > 0, `(${x}, ${z}) beside the HQ at (${b.x}, ${b.z}) is not drivable`);
    }
    console.log(`# pad round (${b.x}, ${b.z}): heights ${lo.toFixed(2)} to ${hi.toFixed(2)} m`);
    assert.ok(hi - lo < 0.5, `${(hi - lo).toFixed(2)} m of height on the pad`);
    const on = blocking.filter((p) => Math.abs(p.x - b.x) < PAD.x + 4 && Math.abs(p.z - b.z) < PAD.z + 4);
    assert.deepEqual(on.map((p) => p.kind), []);
  }
});

test('valley_03: a dry riverbed from the west rim to the east rim, below the land on either side, drivable everywhere', () => {
  let shallow = Infinity;
  for (let x = 8; x <= 202; x += 1) {
    for (let d = -5; d <= 5; d += 1) assert.ok(speedAt(nav, x, river(x) + d) > 0, `(${x}, ${(river(x) + d).toFixed(0)}) in the bed is not drivable`);
    if (x < 25 || x > 185) continue; // the bed rises to the rim at both ends
    const bed = sampleHeight(level, x, river(x));
    assert.ok(bed > 1, `${bed.toFixed(2)} m at x ${x}: dry (water stands below 0.3 m)`);
    shallow = Math.min(shallow, sampleHeight(level, x, river(x) - 26) - bed, sampleHeight(level, x, river(x) + 26) - bed);
  }
  console.log(`# the land beside the bed lies at least ${shallow.toFixed(2)} m above it`);
  assert.ok(shallow > 0.7, `${shallow.toFixed(2)} m`);
  assert.deepEqual(blocking.filter((p) => Math.abs(p.z - river(p.x)) < 8).map((p) => `${p.kind} (${p.x}, ${p.z})`), [], 'nothing that blocks stands in it');
});

test('valley_03: three ways across the middle, west, village and east: each works alone, the ways round the village are little slower, each takes as long as its twin', () => {
  const [south, north] = bases, times = {};
  for (const [name, [x0, x1]] of Object.entries(WAYS)) {
    // Close the bed but for this way's crossing.
    const alone = variant(nav, (n) => forEachCell(n, (o, x, z) => { if (Math.abs(z - river(x)) < 5 && (x < x0 || x > x1)) n.speed[o] = 0; }));
    times[name] = { there: time(south, north, alone), back: time(north, south, alone) };
    console.log(`# by the ${name} way alone: ${times[name].there.toFixed(1)} s from the south, ${times[name].back.toFixed(1)} s from the north`);
    assert.ok(Number.isFinite(times[name].there) && Number.isFinite(times[name].back), `the ${name} way alone joins the HQs`);
  }
  for (const [name, t] of Object.entries(times)) {
    assert.ok(t.there <= times.village.there * FLANK_AT_MOST && t.back <= times.village.back * FLANK_AT_MOST, `${name}: ${t.there.toFixed(1)} and ${t.back.toFixed(1)} s`);
    const other = times[TWIN_WAY[name]];
    assert.ok(off(t.there, other.back) <= FAIR, `${name} from the south ${t.there.toFixed(1)} s, its twin from the north ${other.back.toFixed(1)} s`);
  }
});

test('valley_03: both HQs are as far from the village and from each other, within 5 %', () => {
  const village = CENTRE, a = time(bases[0], village), b = time(bases[1], village);
  console.log(`# HQ to the village: south ${a.toFixed(1)} s, north ${b.toFixed(1)} s (${(100 * off(a, b)).toFixed(1)} %)`);
  assert.ok(off(a, b) <= FAIR, `${a.toFixed(1)} and ${b.toFixed(1)} s`);
  const ab = time(bases[0], bases[1]), ba = time(bases[1], bases[0]);
  console.log(`# HQ to HQ: south ${ab.toFixed(1)} s, north ${ba.toFixed(1)} s (${(100 * off(ab, ba)).toFixed(1)} %)`);
  assert.ok(off(ab, ba) <= FAIR);
});

test('valley_03: half-turn symmetry: every prop that blocks has its twin, a pine\'s may be a palm of the same size', () => {
  for (const p of blocking) {
    const t = twin(p);
    const q = blocking.find((o) => Math.hypot(o.x - t.x, o.z - t.z) < 0.02);
    assert.ok(q, `${p.kind} at (${p.x}, ${p.z}) has no twin`);
    assert.ok(q.kind === p.kind || (isTreeKind(q.kind) && isTreeKind(p.kind)), `${p.kind} at (${p.x}, ${p.z}): its twin is a ${q.kind}`);
    assert.ok(q.scale === p.scale && q.radius === p.radius, `${p.kind} at (${p.x}, ${p.z}): its twin has another size`);
    assert.ok(Math.cos(q.rot - p.rot) < -0.9999, `${p.kind} at (${p.x}, ${p.z}): its twin is not turned half round`);
  }
});

test('valley_03: the halves drive the same: every cell of the ground has its twin\'s speed and height', () => {
  const speeds = [];
  forEachCell(nav, (o, x, z) => {
    const t = twin({ x, z }), s = nav.speed[o], u = nav.speed[Math.round((t.z - nav.minZ) / nav.cell) * nav.nx + Math.round((t.x - nav.minX) / nav.cell)];
    if (s !== u) speeds.push(`(${x}, ${z}) ${s} and ${u} m/s`);
  });
  assert.deepEqual(speeds.slice(0, 10), []);
  let worst = 0;
  for (let x = 0; x <= 210; x += 2) for (let z = 0; z <= 126; z += 2) {
    const t = twin({ x, z });
    worst = Math.max(worst, Math.abs(sampleHeight(level, x, z) - sampleHeight(level, t.x, t.z)));
  }
  console.log(`# the largest height difference to a twin: ${worst.toFixed(3)} m`);
  assert.ok(worst < 0.05, `${worst} m`);
});

test('valley_03: green against desert: grass in the south half, none in the north half, sand there', () => {
  const share = { south: { grass: 0, sand: 0, n: 0 }, north: { grass: 0, sand: 0, n: 0 } };
  forEachCell(nav, (o, x, z) => {
    if (nav.region[o] !== home || Math.abs(z - river(x)) < 26) return; // the land beyond the banks
    const s = share[z > river(x) ? 'south' : 'north'];
    s.n++; s.grass += weight(level, 0, x, z) + weight(level, 1, x, z); s.sand += weight(level, 5, x, z) + weight(level, 6, x, z);
  });
  for (const [name, s] of Object.entries(share)) { s.grass /= s.n; s.sand /= s.n; console.log(`# ${name}: grass ${(100 * s.grass).toFixed(0)} %, sand ${(100 * s.sand).toFixed(0)} % of the ground's paint`); }
  assert.ok(share.south.grass > 0.5 && share.north.grass < 0.02, `grass: ${share.south.grass} and ${share.north.grass}`);
  assert.ok(share.north.sand > 0.35 && share.south.sand < 0.1, `sand: ${share.north.sand} and ${share.south.sand}`);
});

test('valley_03: a village: four houses on either bank round the village road, each 12 to 16 m from the wall of the next', () => {
  const gap = (a, b) => Math.min(...propColliders(a).flatMap((c) => propColliders(b).map((d) => Math.hypot(c.x - d.x, c.z - d.z) - c.r - d.r)));
  assert.equal(houses.length, 8);
  for (const bank of [houses.filter((p) => p.z > river(p.x)), houses.filter((p) => p.z < river(p.x))]) {
    assert.equal(bank.length, 4);
    for (const p of bank) {
      const near = Math.min(...bank.filter((q) => q !== p).map((q) => gap(p, q)));
      console.log(`# ${p.kind} (${p.x}, ${p.z}): ${near.toFixed(1)} m to the next house`);
      assert.ok(near >= BETWEEN_WALLS[0] && near <= BETWEEN_WALLS[1], `${p.kind} at (${p.x}, ${p.z}): ${near.toFixed(1)} m to the next house`);
    }
    const x = bank.map((p) => p.x), road = river(105) + (bank[0].z > river(bank[0].x) ? 24 : -24); // both sides of the road where it passes them
    const at = village.filter((p) => Math.abs(p.z - road) < 2);
    assert.ok(at.length > 0 && at.every((p) => Math.min(...x) < p.x - 8 && Math.max(...x) > p.x + 8), 'the road runs between the houses');
  }
});

test('valley_03: the village road is at least 10 m free from wall to wall everywhere', () => {
  const circles = blocking.flatMap(propColliders);
  // How far a straight line from (x, z) runs free, to 40 m.
  const free = (x, z, dx, dz) => circles.reduce((t, c) => {
    const along = (c.x - x) * dx + (c.z - z) * dz, beside = (c.x - x) ** 2 + (c.z - z) ** 2 - along ** 2;
    return along > 0 && beside < c.r ** 2 ? Math.min(t, along - Math.sqrt(c.r ** 2 - beside)) : t;
  }, 40);
  let least = { width: Infinity };
  for (const { x, z } of village) for (let a = 0; a < Math.PI; a += Math.PI / 60) { // the narrowest line across through each metre of it
    const width = free(x, z, Math.cos(a), Math.sin(a)) + free(x, z, -Math.cos(a), -Math.sin(a));
    if (width < least.width) least = { width, x, z };
  }
  console.log(`# the village road is ${least.width.toFixed(1)} m free at its narrowest, at (${least.x.toFixed(0)}, ${least.z.toFixed(0)})`);
  assert.ok(least.width >= ROAD_FREE, `${least.width.toFixed(1)} m at (${least.x.toFixed(0)}, ${least.z.toFixed(0)})`);
});

test('valley_03: clear: few trees in groups, a few loose things in the village only, open ground on both flanks', () => {
  const trees = blocking.filter((p) => isTreeKind(p.kind)), loose = level.props.filter((p) => !p.blocks);
  console.log(`# ${houses.length} houses, ${trees.length} trees, ${blocking.length} blocking props, ${level.props.length} props in all`);
  assert.ok(trees.length <= 16, `${trees.length} trees`);
  assert.ok(blocking.length <= 24, `${blocking.length} blocking props`);
  assert.ok(loose.length <= 8, `${loose.length} loose props`);
  for (const p of loose) {
    assert.ok(LOOSE.some((k) => p.kind.startsWith(k)), `${p.kind} at (${p.x}, ${p.z})`);
    assert.ok(houses.some((h) => Math.hypot(h.x - p.x, h.z - p.z) < 16), `${p.kind} at (${p.x}, ${p.z}) lies away from the houses`);
  }
  for (const p of trees) assert.ok(trees.filter((q) => q !== p && Math.hypot(q.x - p.x, q.z - p.z) < 14).length <= 2, `the tree at (${p.x}, ${p.z}) stands in a wood`);
  // Room for targets later (the issue): 30 x 20 m free beside each ford.
  for (const at of [{ x: 27, z: 121 }, twin({ x: 27, z: 121 })]) {
    for (let x = at.x - 15; x <= at.x + 15; x += 1) for (let z = at.z - 10; z <= at.z + 10; z += 1) assert.ok(speedAt(nav, x, z) > 0, `(${x}, ${z}) on the flank is not free`);
  }
});

test('valley_03: light on a phone: few kinds of props, each one that blocks with a middle and a far model, no atlas of tree pictures to load', () => {
  const kinds = new Set(level.props.map((p) => p.kind)), big = new Set(blocking.map((p) => p.kind));
  console.log(`# ${kinds.size} kinds: ${[...kinds].join(', ')}`);
  assert.ok(kinds.size <= 9 && big.size <= 6, `${big.size} kinds that block, ${kinds.size} in all`);
  for (const kind of big) for (const lod of ['', '_mid', '_far']) assert.ok(fs.existsSync(`${ROOT}assets/models/${kind}${lod}.glb`), `${kind}${lod}.glb`);
  assert.deepEqual(atlasFilesFor(level), [], 'six pines and six palms are cheaper as far models (impostor_layout.js IMPOSTOR_MIN_TREES)');
});

test('valley_03: the HQ stands on its base point, facing the enemy, its snapped footprint a half-turned twin of the other one, and may be placed there', () => {
  // A fresh grid and no start HQ (the match places it itself and blocks its cells): only the ground is asked here.
  const match = createMatch(level, buildNavGrid(level), { mode: 'duel', seed: 1, startHq: false });
  const fps = bases.map((b, side) => footprint(level, 'hq', b.x, b.z, frontDir(level, side)));
  assert.deepEqual(fps.map((f) => f.dir), [3, 1], 'side 0 faces north (-z), side 1 south (+z)');
  for (const [side, f] of fps.entries()) {
    assert.ok(Math.hypot(f.x - bases[side].x, f.z - bases[side].z) <= 1, `side ${side}: snapped to (${f.x}, ${f.z})`);
    const r = canPlace(match, side, 'hq', f.x, f.z, f.dir);
    assert.ok(r.ok, `side ${side}: ${r.reason}`);
  }
  const t = twin(fps[0]);
  assert.ok(Math.abs(t.x - fps[1].x) < 1e-9 && Math.abs(t.z - fps[1].z) < 1e-9, `(${fps[0].x}, ${fps[0].z}) and (${fps[1].x}, ${fps[1].z})`);
});
