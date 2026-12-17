// island_04, the open island (levels/island_04/build.py; the design in wiki
// Spec-2026-12-16-island-04-design): it loads, everything on land can be driven over except props,
// buildings and the sides of the Old Bridge, the village is equally far (within 5 %) from both HQs,
// the riverbed is dry and drivable from the north coast to the south coast and crossed anywhere, the
// mud pools and the oasis are inland water, the village streets are 8 m wide, both sides can build
// about as much, and a tank drives from base to base over every road.
//
// The level check's `bay` and `massif` rules ask for a deep bay and a high massif beside the bases:
// this island has neither by design (no harbour, no fort, open ground round both HQs; agreed with
// the owner in #219), so exactly those two are broken here and every other rule must hold.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { baseDistance, propColliders, sampleHeight, sampleNormal } from '../src/world/level.js';
import { TANK_RADIUS, buildNavGrid, regionAt, speedAt } from '../src/world/navgrid.js';
import { checkLevel } from '../src/world/level_check.js';
import { createTank, createTrackLog, planRoute, stepDrive } from '../src/sim/drive.js';
import { baseOf, createMatch } from '../src/sim/match.js';
import { findNavPath } from '../src/sim/navpath.js';
import { canPlace, candidateHexes } from '../src/sim/structures.js';
import { context, checkLayout } from '../tools/scrap_layout.mjs';
import { loadLevelFromDisk } from '../server/level_fs.js';
import { loadLevelFolder } from './helpers/level_folder.js';
import { closeBox, emptyWindows, forEachCell, joined, variant, weight } from './helpers/island.js';
import { checkInlandWater } from './helpers/water_bodies.js';

const NAME = 'island_04';
const VILLAGE = { x: 271, z: 160 };
const BRIDGE = { x: 276, z: 74, half: 11 }; // the Old Bridge's deck, along x
// Where the bridge closes the ground: its deck's strip, its sides and a tank's radius round them.
const BRIDGE_BOX = { x0: BRIDGE.x - 11, x1: BRIDGE.x + 11, z0: BRIDGE.z - 5, z1: BRIDGE.z + 5 };
const POOLS = [{ x: 168, z: 92 }, { x: 206, z: 226 }, { x: 140, z: 224 }];
const OASIS = { x: 392, z: 92 };
const box = (p, r) => ({ x0: p.x - r, x1: p.x + r, z0: p.z - r, z1: p.z + r });
const inBox = (b, x, z) => x >= b.x0 && x <= b.x1 && z >= b.z0 && z <= b.z1;
// build.py RIVER, from beach to beach.
const RIVER = [[264, 43], [273, 62], [276, 74], [278, 88], [287, 112], [298, 138], [300, 164], [293, 196], [284, 224], [284, 250], [277, 285]];
// A gate across the island at x 200 and one at x 350, where the three roads pass.
const GATES = [{ x: 200, north: 61, middle: 160, south: 259 }, { x: 350, north: 75, middle: 165, south: 261 }];

let cached = null;
async function island() {
  if (!cached) {
    const { meta, level } = await loadLevelFolder(NAME);
    const nav = buildNavGrid(level);
    cached = { meta, level, nav, bases: [0, 1].map((s) => baseOf(level, s)) };
  }
  return cached;
}
/** The level as the server loads it: with its scrap. */
async function real() {
  const r = await loadLevelFromDisk(new URL('..', import.meta.url).pathname, NAME), level = r.level ?? r;
  return { level, nav: buildNavGrid(level) };
}
const off = (a, b) => Math.abs(a - b) / Math.min(a, b);
const trees = (level) => level.props.filter((p) => p.kind.startsWith('pine_'));

test('island_04: the level folder loads: 540 x 330 m, two bases, an opening view', async () => {
  const { meta, level } = await island();
  assert.equal(meta.name, NAME);
  assert.deepEqual(meta.size, [540, 330]);
  assert.deepEqual(level.bases.map((b) => b.kind).sort(), ['bay', 'massif']);
  assert.ok(level.bases.find((b) => b.kind === 'bay').x < level.bases.find((b) => b.kind === 'massif').x, 'side 0 in the west');
  assert.ok(level.view);
});

test('island_04: passes the level check but for the bay and the massif it does not have by design', async () => {
  const { level, nav } = await island();
  assert.deepEqual(checkLevel(level, nav), ['bay', 'massif']);
});

test('island_04: about 445 x 265 m of land', async () => {
  const { level, nav } = await island();
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity, cells = 0;
  forEachCell(nav, (o, x, z) => { if (sampleHeight(level, x, z) > 0.3) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); cells++; } });
  console.log(`# land ${x1 - x0} x ${z1 - z0} m, ${cells * nav.cell ** 2} m2`);
  assert.ok(x1 - x0 >= 425 && x1 - x0 <= 465 && z1 - z0 >= 250 && z1 - z0 <= 280, `${x1 - x0} x ${z1 - z0} m`);
});

test('island_04: every land cell outside props, buildings and the bridge is drivable, in one region', async () => {
  const { level, nav, bases } = await island();
  const solid = level.props.filter((p) => p.blocks).flatMap((p) => propColliders(p));
  const region = regionAt(nav, bases[0].x, bases[0].z), bad = [];
  let land = 0, rock = 0;
  forEachCell(nav, (o, x, z) => {
    if (sampleHeight(level, x, z) < 0.3) return;
    land++;
    if (nav.speed[o] > 0 && nav.region[o] === region) return;
    if (inBox(BRIDGE_BOX, x, z) || level.baseSites.some((b) => baseDistance(b, x, z) <= TANK_RADIUS)
      || solid.some((c) => Math.hypot(c.x - x, c.z - z) <= c.r + TANK_RADIUS)) { rock++; return; }
    bad.push(`(${x}, ${z}) ${sampleHeight(level, x, z).toFixed(1)} m`);
  });
  console.log(`# ${land} land cells, ${rock} closed by props and buildings`);
  assert.ok(land > 20000 && rock < 0.06 * land);
  assert.deepEqual(bad, [], 'land a tank cannot drive');
});

test('island_04: the village is equally far from both HQs and the two ways over the island cost the same, within 5 %', async () => {
  const { nav, bases: [a, b] } = await island();
  const t = (p, q) => findNavPath(nav, p, q).cost;
  const w = t(a, VILLAGE), e = t(b, VILLAGE), we = t(a, b), ew = t(b, a);
  console.log(`# to the village: west ${w.toFixed(1)} s, east ${e.toFixed(1)} s; HQ to HQ ${we.toFixed(1)} and ${ew.toFixed(1)} s`);
  assert.ok(off(w, e) <= 0.05 && off(we, ew) <= 0.05);
});

test('island_04: the riverbed is dry and drivable from coast to coast, and no border: beside the bridge too a tank crosses it', async () => {
  const { level, nav, bases } = await island();
  const region = regionAt(nav, bases[0].x, bases[0].z);
  let lowest = Infinity;
  for (let k = 1; k < RIVER.length; k++) for (let f = 0; f < 1; f += 0.05) {
    const [p, q] = [RIVER[k - 1], RIVER[k]], x = p[0] + f * (q[0] - p[0]), z = p[1] + f * (q[1] - p[1]);
    if (inBox(BRIDGE_BOX, x, z)) continue;
    lowest = Math.min(lowest, sampleHeight(level, x, z));
    // a boulder or a piece of driftwood may stand on the line itself
    let free = false;
    for (let dx = -6; dx <= 6 && !free; dx += 2) free = regionAt(nav, x + dx, z) === region;
    assert.ok(free, `the bed at (${x.toFixed(0)}, ${z.toFixed(0)}) is closed`);
  }
  console.log(`# the bed's lowest ground ${lowest.toFixed(2)} m`);
  assert.ok(lowest > 0.4, `the bed holds water: ${lowest.toFixed(2)} m`);
  assert.ok(sampleHeight(level, BRIDGE.x, BRIDGE.z) - sampleHeight(level, BRIDGE.x + 1, BRIDGE.z + 8) > 3, 'the bridge stands over it');
  for (let dx = -BRIDGE.half; dx <= BRIDGE.half; dx += 2) assert.ok(speedAt(nav, BRIDGE.x + dx, BRIDGE.z) > 0, 'the deck is drivable');
  // without the bridge and every road crossing the sides are still joined
  assert.ok(joined(variant(nav, (n) => { for (const p of [BRIDGE, { x: 300, z: 157 }, { x: 284, z: 247 }]) closeBox(n, box(p, 14)); }), level));
});

test('island_04: three mud pools and the oasis pond are inland water, far from the sea and drivable', async () => {
  const { level, nav } = await island();
  const report = checkInlandWater(level, {
    shallow: POOLS.map((p, k) => ({ name: `pool ${k}`, ...box(p, 26) })),
    deep: [{ name: 'the oasis', ...box(OASIS, 22) }],
  });
  for (const b of report) assert.ok([...POOLS, OASIS].some((p) => inBox(box(p, 30), b.x0, b.z0) && inBox(box(p, 30), b.x1, b.z1)), `water at (${b.x0}, ${b.z0}) nobody asked for`);
  for (const p of [...POOLS, OASIS]) assert.ok(speedAt(nav, p.x, p.z) > 0, `the water at (${p.x}, ${p.z}) blocks`);
});

test('island_04: a tank drives from base to base and back over each road alone', async () => {
  const { level, nav, bases } = await island();
  for (const road of ['north', 'middle', 'south']) {
    const one = variant(nav, (n) => forEachCell(n, (o, x, z) => { if (GATES.some((g) => Math.abs(x - g.x) < 3 && Math.abs(z - g[road]) > 11)) n.speed[o] = 0; }));
    const s = [];
    for (const [from, to] of [[bases[0], bases[1]], [bases[1], bases[0]]]) {
      const tank = createTank({ id: 1, side: 0, kind: 'light', x: from.x, z: from.z, heading: 0 }), tracks = createTrackLog();
      assert.equal(planRoute(one, tank, to.x, to.z).ok, true, road);
      let n = 0;
      for (; n < 30 * 300 && tank.path; n++) stepDrive(one, tank, 1, [], tracks);
      assert.ok(Math.hypot(tank.x - to.x, tank.z - to.z) < 0.5, `${road}: the tank stopped at (${tank.x}, ${tank.z})`);
      s.push(n / 30);
    }
    console.log(`# ${road}: ${s.map((v) => v.toFixed(0)).join(' s and ')} s`);
    assert.ok(off(...s) <= 0.1, `${road}: ${s}`);
  }
});

test('island_04: both sides have about as many spots to build on (within 10 %)', async () => {
  const { level, nav } = await real(); // the scrap takes building room too
  const m = createMatch(level, nav, { mode: 'duel', seed: 1 });
  for (const kind of ['workshop', 'gunTurret']) {
    const n = [0, 1].map((s) => candidateHexes(m, s, kind).filter((q) => canPlace(m, s, kind, q.x, q.z, { connect: false })).length);
    console.log(`# ${kind}: ${n[0]} spots in the west, ${n[1]} in the east`);
    assert.ok(Math.min(...n) > 150 && off(...n) <= 0.1, `${kind}: ${n}`);
  }
});

test('island_04: the village: six houses, its streets 8 m wide or more, with room between the houses', async () => {
  const { level, nav } = await island();
  const houses = level.props.filter((p) => p.kind.startsWith('house_adobe_'));
  assert.equal(houses.length, 6);
  for (const h of houses) assert.ok(Math.hypot(h.x - VILLAGE.x, h.z - VILLAGE.z) < 40);
  const solid = level.props.filter((p) => p.blocks).flatMap((p) => propColliders(p));
  for (const [x0, z0, x1, z1] of [[236, 161, 271, 160], [271, 160, 296, 158], [271, 160, 262, 125]]) {
    for (let f = 0; f <= 1; f += 0.02) {
      const x = x0 + f * (x1 - x0), z = z0 + f * (z1 - z0);
      const room = Math.min(...solid.map((c) => Math.hypot(c.x - x, c.z - z) - c.r));
      assert.ok(room >= 4, `the street at (${x.toFixed(0)}, ${z.toFixed(0)}) is ${(2 * room).toFixed(1)} m wide`);
    }
  }
  for (const h of houses) { // every house can be driven round
    for (let a = 0; a < 2 * Math.PI; a += Math.PI / 6) assert.ok(speedAt(nav, h.x + 10 * Math.cos(a), h.z + 10 * Math.sin(a)) > 0 || houses.some((o) => o !== h && Math.hypot(o.x - h.x, o.z - h.z) < 20),
      `${h.kind} at (${h.x}, ${h.z}) is closed in`);
  }
});

test('island_04: the landmarks stand where the map has them', async () => {
  const { level } = await island();
  for (const [kind, x, z, n, r] of [['bridge_old', 276, 74, 1, 1], ['lighthouse', 71, 150, 1, 3], ['watchtower_ruin', 412, 59, 1, 5], ['shipwreck', 441, 276, 1, 4],
    ['pier_old', 62, 207, 1, 12], ['hut_fisher', 82, 214, 1, 6], ['hut_woodcutter', 92, 84, 1, 8]]) {
    const all = level.props.filter((p) => p.kind === kind);
    assert.equal(all.length, n, kind);
    assert.ok(Math.hypot(all[0].x - x, all[0].z - z) <= r, `${kind} at (${all[0].x}, ${all[0].z})`);
  }
  const palms = level.props.filter((p) => p.kind.startsWith('palm_'));
  assert.ok(palms.length >= 10 && palms.length <= 16 && palms.every((p) => Math.hypot(p.x - OASIS.x, p.z - OASIS.z) < 32), `${palms.length} palms round the oasis`);
  for (const p of palms) { // dry ground, clear of mud and of the road's tread
    assert.ok(sampleHeight(level, p.x, p.z) >= 0.6 && weight(level, 4, p.x, p.z) <= 0.35 && weight(level, 3, p.x, p.z) <= 0.4, `the palm at (${p.x}, ${p.z})`);
  }
});

test('island_04: about 25 pines in small groups in the west, none in mud, water, a wall of trees or a rock', async () => {
  const { level } = await island();
  const pines = trees(level), solid = level.props.filter((p) => p.blocks && !p.kind.startsWith('pine_')).flatMap((p) => propColliders(p));
  assert.ok(pines.length >= 20 && pines.length <= 30, `${pines.length} pines`);
  for (const p of pines) {
    const n = sampleNormal(level, p.x, p.z);
    assert.ok(p.x < VILLAGE.x && sampleHeight(level, p.x, p.z) >= 0.6 && weight(level, 4, p.x, p.z) <= 0.35 && Math.hypot(n.x, n.z) / n.y <= 0.6
      && !solid.some((c) => Math.hypot(p.x - c.x, p.z - c.z) < c.r), `the pine at (${p.x}, ${p.z})`);
    assert.ok(pines.filter((q) => Math.hypot(q.x - p.x, q.z - p.z) < 15).length <= 6, 'a small group');
  }
});

test('island_04: every prop stands on the ground within 0.02 m (the bridge 5 cm above its strip, the pier at sea level)', async () => {
  const { level } = await island();
  for (const p of level.props) {
    const y = p.kind === 'pier_old' ? 0 : sampleHeight(level, p.x, p.z) + (p.kind === 'bridge_old' ? 0.05 : 0);
    assert.ok(Math.abs(p.y - y) < 0.02, `${p.kind} at (${p.x}, ${p.z}): y ${p.y}, should be ${y.toFixed(2)}`);
  }
});

test('island_04: no bush or tuft stands in the sea', async () => {
  const { level } = await loadLevelFolder(NAME);
  const wet = level.props.filter((p) => /^(bush|tuft)_/.test(p.kind) && sampleHeight(level, p.x, p.z) < 0.2);
  assert.deepEqual(wet.map((p) => `${p.kind} at (${p.x}, ${p.z})`), []);
});

test('island_04: no 20 x 20 m window of open land is empty', async () => {
  const { level } = await island();
  const { windows, empty } = emptyWindows(level);
  console.log(`# ${windows} open windows, ${empty.length} empty`);
  assert.ok(windows > 1000);
  assert.deepEqual(empty.slice(0, 20), [], `${empty.length} empty windows`);
});

test('island_04: the shore map: the sea reads as sea, the oasis, the pools and the riverbed as land', async () => {
  const { level } = await island();
  const s = level.shore, at = (x, z) => s.data[Math.round((z - level.minZ) / s.cell) * s.nx + Math.round((x - level.minX) / s.cell)];
  for (const [x, z] of [[8, 8], [530, 160], [270, 322]]) assert.ok(at(x, z) < 128, `(${x}, ${z}) is sea`);
  for (const p of [OASIS, ...POOLS, { x: 298, z: 138 }]) assert.ok(at(p.x, p.z) >= 128, `(${p.x}, ${p.z}) is land`);
});

test('island_04: the first scrap layout is fair by tools/scrap_layout.mjs', async () => {
  const { level } = await real();
  assert.ok(level.scrap.length >= 12);
  assert.deepEqual(checkLayout(context(level), level.scrap).problems, []);
});
