// valley_01, the closed valley (levels/valley_01/build.py; the design in wiki Spec-2026-12-16-mule-builder-design, "The
// field"): it loads, its slopes alone close it with room to spare, units can reach 14.75 hectares and nothing beyond, there
// is no sea, both sides are equally far from everything within 5 %, and both can build about as much. Since #230 it is 384 m wide, with
// the props of the 256 m it was.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { loadLevelFromDisk } from '../server/level_fs.js';
import { propColliders, sampleHeight, sampleNormal } from '../src/world/level.js';
import { MAX_SLOPE_TAN, TANK_RADIUS, buildNavGrid, nearestDrivable, regionAt, relabelRegions, speedAt } from '../src/world/navgrid.js';
import { checkLevel } from '../src/world/level_check.js';
import { createTank, createTrackLog, leaveBlocked, planRoute, stepDrive } from '../src/sim/drive.js';
import { baseOf, createMatch, orderMove, spawnSpot, stepMatch } from '../src/sim/match.js';
import { dropTow, towPoint } from '../src/sim/salvage.js';
import { findNavPath } from '../src/sim/navpath.js';
import { hqSite, pickSite } from '../src/sim/bot_build.js';
import { RULES } from '../src/sim/rules.js';
import { frontDir } from '../src/sim/structures.js';
import { checkLayout, context } from '../tools/scrap_layout.mjs';
import { closeBox, emptyWindows, forEachCell, joined, variant, weight } from './helpers/island.js';
import { spotsOf } from './helpers/spots.js';
import { checkInlandWater } from './helpers/water_bodies.js';
import { giveBuilding, hqMatch } from './helpers/hq.js';

const NAME = 'valley_01', ROOT = new URL('..', import.meta.url).pathname;
const VILLAGE = { x: 231, z: 144 }, BRIDGE = { x: 236, z: 14 }, OASIS = { x: 352, z: 40 };
const POOLS = [{ x: 128, z: 40 }, { x: 161, z: 248 }, { x: 100, z: 238 }];
// The ways over the riverbed (build.py BRIDGE, CROSSINGS), two on each half and the middle road.
const CROSSINGS = { north: [BRIDGE, { x: 248, z: 76 }], middle: [{ x: 260, z: 141 }], south: [{ x: 251, z: 206 }, { x: 244, z: 272 }] };
// The props of the 256 m wide valley (a84884d), the most there may be of each family on the 384 m (the owner, #230).
const MOST = { tuft: 950, stone: 399, bush: 373, boulder: 102, pebbles: 98, pine: 30, rock: 24, palm: 13, rubble: 10, house: 6, hut: 2, bridge: 1, watchtower: 1 };
const FAIR = 0.05, SPOTS = 0.07;
const HA = 14.75, HA_BARE = 15.13; // hectares reachable: as built, and without props and buildings
const TOP = 8.1; // metres: nothing that can be reached lies higher
const EDGE = 4; // metres from the level's edge no unit comes
// A gate across the valley at x 160 and one at x 310, where the three roads pass.
const GATES = [{ x: 160, north: -6, middle: 142, south: 290 }, { x: 310, north: 14, middle: 149, south: 294 }];
// build.py RIVER, from rockfall to rockfall.
const RIVER = [[226, -29], [233, -5], [236, 14], [238, 34], [247, 70], [258, 109], [260, 148], [253, 196], [244, 238], [244, 277], [239, 320]];
const off = (a, b) => Math.abs(a - b) / Math.min(a, b);
const box = (p, r) => ({ x0: p.x - r, x1: p.x + r, z0: p.z - r, z1: p.z + r });
const inBox = (b, x, z) => x >= b.x0 && x <= b.x1 && z >= b.z0 && z <= b.z1;

// Inside the rim's foot at its nearest to the level's edge (build.py RIM_WIDTH).
const INSIDE = { x0: 24 + 4.2, x1: 444 - 4.2, z0: -44 + 4.2, z1: 340 - 4.2 };

const level = await loadLevelFromDisk(ROOT, NAME), nav = buildNavGrid(level);
const bases = [0, 1].map((s) => baseOf(level, s));
const home = regionAt(nav, bases[0].x, bases[0].z);
const time = (a, b, n = nav) => findNavPath(n, a, b).cost;

/** What can be reached from side 0's start on grid `n`: {ha, edge: metres from the level's edge it comes, both: side 1's start too}. */
function reach(n) {
  const r = regionAt(n, bases[0].x, bases[0].z);
  let cells = 0, edge = Infinity;
  forEachCell(n, (o, x, z) => {
    if (n.region[o] !== r) return;
    cells++;
    edge = Math.min(edge, x - level.minX, z - level.minZ, level.minX + level.width - x, level.minZ + level.depth - z);
  });
  return { ha: cells * n.cell ** 2 / 1e4, edge, both: r > 0 && regionAt(n, bases[1].x, bases[1].z) === r };
}

/**
 * Spots at the foot of the slopes all round the field, at least `step` metres apart: {x, z, a: the way up}. They are the
 * reachable cells beside ground too steep to drive; `a` points at the steep cells within 5 m.
 */
function feet(step) {
  const out = [];
  forEachCell(nav, (o, x, z) => {
    if (nav.region[o] !== home || inBox({ x0: 60, x1: 400, z0: -14, z1: 309 }, x, z)) return;
    let ux = 0, uz = 0, beside = false;
    for (let iz = -2; iz <= 2; iz++) for (let ix = -2; ix <= 2; ix++) {
      const q = o + iz * nav.nx + ix;
      if (nav.speed[q] > 0 || Math.hypot(nav.gx[q], nav.gz[q]) <= MAX_SLOPE_TAN) continue;
      ux += ix; uz += iz;
      beside ||= Math.abs(ix) + Math.abs(iz) === 1;
    }
    if (beside && Math.hypot(ux, uz) > 0.5 && out.every((p) => Math.hypot(p.x - x, p.z - z) >= step)) out.push({ x, z, a: Math.atan2(uz, ux) });
  });
  return out;
}
const GULLIES = [{ x: 221, z: -44 }, { x: 237, z: 340 }]; // the level's edge beyond the riverbed's two ends

test('valley_01: the level folder: 420 x 384 m, seen from behind the starts, its field the outer line of the rim', () => {
  assert.equal(level.name, NAME);
  assert.deepEqual([level.minX, level.minZ, level.width, level.depth], [24, -44, 420, 384]);
  assert.equal(level.camera, 'behind');
  assert.deepEqual(level.field, { minX: 24, maxX: 444, minZ: -44, maxZ: 340 }, 'the camera pans to the level\'s edge, where the rim ends');
  assert.ok(level.bases.find((b) => b.kind === 'bay').x < level.bases.find((b) => b.kind === 'massif').x, 'side 0 in the west');
});

test('valley_01: breaks no rule of the level check', () => {
  assert.deepEqual(checkLevel(level, nav), []);
});

test('valley_01: units reach 14.75 hectares and not a ramp more, both starts among them, and never the level\'s edge', () => {
  const r = reach(nav);
  console.log(`# reachable ${r.ha.toFixed(2)} ha, at least ${r.edge} m from the level's edge`);
  assert.ok(r.ha >= HA - 0.3 && r.ha <= HA + 0.3, `${r.ha} ha`);
  let top = { h: 0 }; // a notch through the slope adds little ground, but a tank in it stands higher than anywhere in the field
  forEachCell(nav, (o, x, z) => { const h = sampleHeight(level, x, z); if (nav.region[o] === home && h > top.h) top = { h, x, z }; });
  console.log(`# the highest reachable ground: ${top.h.toFixed(1)} m at (${top.x}, ${top.z})`);
  assert.ok(top.h <= TOP, `${top.h.toFixed(1)} m at (${top.x}, ${top.z})`);
  assert.ok(r.both && r.edge > EDGE, `${r.edge} m`);
});

test('valley_01: the slopes alone close the field, without props or buildings, and still do when tanks climb 1.2', () => {
  const bare = buildNavGrid({ ...level, props: [] });
  const limit = (tan) => { // the grid with nothing in the way but slopes over `tan`
    const n = { ...bare, speed: bare.speed.slice(), region: bare.region.slice() };
    for (let o = 0; o < n.speed.length; o++) n.speed[o] = Math.hypot(n.gx[o], n.gz[o]) <= tan ? 7 : 0;
    relabelRegions(n);
    return reach(n);
  };
  for (const tan of [MAX_SLOPE_TAN, 1.1, 1.2]) {
    const r = limit(tan);
    console.log(`# slopes up to ${tan}: ${r.ha.toFixed(2)} ha, ${r.edge} m from the edge`);
    assert.ok(r.ha <= HA_BARE + 0.3 && r.edge > EDGE, `at ${tan}: ${r.ha} ha, ${r.edge} m from the edge`);
  }
  assert.ok(reach(bare).edge > EDGE);
});

test('valley_01: no strip on top of the rim: not one open cell outside the field, so nothing can come down there', () => {
  const open = [];
  forEachCell(nav, (o, x, z) => { if (nav.speed[o] > 0 && nav.region[o] !== home) open.push(`(${x}, ${z})`); });
  assert.deepEqual(open, []);
});

test('valley_01: no sea; the pools and the oasis are inland water', () => {
  assert.equal(nav.sea.reduce((a, b) => a + b, 0), 0);
  const report = checkInlandWater(level, { shallow: POOLS.map((p, k) => ({ name: `pool ${k}`, ...box(p, 26) })), deep: [{ name: 'the oasis', ...box(OASIS, 22) }] });
  for (const b of report) assert.ok([...POOLS, OASIS].some((p) => inBox(box(p, 30), b.x0, b.z0) && inBox(box(p, 30), b.x1, b.z1)), `water at (${b.x0}, ${b.z0}) nobody asked for`);
  for (const p of [...POOLS, OASIS]) assert.ok(speedAt(nav, p.x, p.z) > 0, `the water at (${p.x}, ${p.z}) blocks`);
});

test('valley_01: nothing of a coast, and the places of the old island that stay', () => {
  const count = (re) => level.props.filter((p) => re.test(p.kind)).length;
  assert.equal(count(/^(lighthouse|pier_old|shipwreck)$/), 0);
  for (const [kind, n] of [['bridge_old', 1], ['watchtower_ruin', 1], ['hut_fisher', 1], ['hut_woodcutter', 1]]) assert.equal(count(new RegExp(`^${kind}$`)), n, kind);
  assert.equal(count(/^house_adobe_/), 6);
  assert.ok(count(/^palm_/) >= 10 && count(/^pine_/) >= 20);
});

test('valley_01: props stand on the ground (boulders and rocks on the slopes sunk a little, the bridge on its strip)', () => {
  for (const p of level.props) {
    const d = p.y - sampleHeight(level, p.x, p.z);
    assert.ok(Math.abs(d) < 0.02 || (p.kind === 'bridge_old' && Math.abs(d - 0.05) < 0.02) || (p.kind.startsWith('boulder_') && Math.abs(d + 0.3) < 0.02)
      || (p.kind.startsWith('rock_') && Math.abs(d + 0.4) < 0.02 && regionAt(nav, p.x, p.z) !== home), `${p.kind} at (${p.x}, ${p.z}): ${d.toFixed(2)} m`);
  }
});

test('valley_01: no 20 x 20 m window of open land is empty, the former coast corners included', () => {
  const { windows, empty } = emptyWindows(level);
  console.log(`# ${windows} open windows`);
  assert.ok(windows > 1000);
  assert.deepEqual(empty.slice(0, 10), [], `${empty.length} empty windows`);
});

test('valley_01: in the field everything but props, buildings and the bridge is drivable', () => {
  const solid = level.props.filter((p) => p.blocks).flatMap((p) => propColliders(p)), bad = [];
  forEachCell(nav, (o, x, z) => {
    if (!inBox({ x0: 45, x1: 415, z0: -19, z1: 314 }, x, z) || nav.region[o] === home) return;
    if (inBox({ x0: 225, x1: 247, z0: 9, z1: 19 }, x, z) || solid.some((c) => Math.hypot(c.x - x, c.z - z) <= c.r + TANK_RADIUS)) return;
    bad.push(`(${x}, ${z})`);
  });
  assert.ok(bad.length <= 10, `${bad.length} cells closed: ${bad.slice(0, 10)}`); // corners between the outline's spurs and the box
});

test('valley_01: the riverbed is dry, drivable from rockfall to rockfall, crossed anywhere, and ends under the rim', () => {
  let lowest = Infinity;
  for (let k = 1; k < RIVER.length; k++) for (let f = 0; f < 1; f += 0.05) {
    const x = RIVER[k - 1][0] + f * (RIVER[k][0] - RIVER[k - 1][0]), z = RIVER[k - 1][1] + f * (RIVER[k][1] - RIVER[k - 1][1]);
    if (Math.abs(x - BRIDGE.x) <= 11 && Math.abs(z - BRIDGE.z) <= 5) continue;
    lowest = Math.min(lowest, sampleHeight(level, x, z));
    let free = false; // a boulder or a bank may stand on the line itself
    for (let dx = -6; dx <= 6 && !free; dx += 2) free = regionAt(nav, x + dx, z) === home;
    assert.ok(free, `the bed at (${x.toFixed(0)}, ${z.toFixed(0)}) is closed`);
  }
  assert.ok(lowest > 0.4, `the bed holds water: ${lowest.toFixed(2)} m`);
  for (const g of GULLIES) {
    let z = g.z;
    const out = Math.sign(g.z - 148);
    while (regionAt(nav, g.x, z) !== home) z -= out / 2;
    assert.ok(Math.abs(g.z - z) < 16, `the bed is closed from (${g.x}, ${z}) on`);
    assert.ok(sampleHeight(level, g.x, g.z) - sampleHeight(level, g.x, z) > 5, `the bed at (${g.x}, ${z}) ends under the rim`);
    const fall = level.props.filter((p) => /^(boulder|rock)_/.test(p.kind) && Math.hypot(p.x - g.x, p.z - g.z) < 24);
    assert.ok(fall.length >= 15, `${fall.length} rocks at the bed's end (${g.x}, ${g.z})`);
  }
  assert.ok(joined(variant(nav, (n) => { for (const p of Object.values(CROSSINGS).flat()) closeBox(n, box(p, 14)); }), level));
});

test('valley_01: two ways over the riverbed on each half and one in the middle, each enough by itself and no steep climb', () => {
  const far = (x, z) => { // metres from the riverbed's middle
    let d = Infinity;
    for (let k = 1; k < RIVER.length; k++) {
      const [ax, az] = RIVER[k - 1], dx = RIVER[k][0] - ax, dz = RIVER[k][1] - az, f = Math.min(Math.max(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0), 1);
      d = Math.min(d, Math.hypot(x - ax - f * dx, z - az - f * dz));
    }
    return d;
  };
  const shut = (open) => variant(nav, (n) => forEachCell(n, (o, x, z) => { if (far(x, z) < 12 && !open.some((p) => Math.abs(z - p.z) <= 8)) n.speed[o] = 0; }));
  for (const [half, ways] of Object.entries(CROSSINGS)) for (const p of ways) {
    const one = shut([p]);
    assert.ok(joined(one, level), `${half}: no way over at (${p.x}, ${p.z})`);
    let steep = 0;
    for (let x = p.x - 28; x <= p.x + 28; x += 2) { // the gentlest cell of the ford's width
      let best = Infinity;
      for (let z = p.z - 8; z <= p.z + 8; z += 2) if (regionAt(nav, x, z) === home) { const n = sampleNormal(level, x, z); best = Math.min(best, Math.hypot(n.x, n.z) / n.y); }
      steep = Math.max(steep, best);
    }
    console.log(`# ${half} (${p.x}, ${p.z}): ${time(bases[0], bases[1], one).toFixed(1)} s from start to start, at most ${(100 * steep).toFixed(0)} % steep`);
    assert.ok(steep <= 0.35, `${half}: ${(100 * steep).toFixed(0)} % at (${p.x}, ${p.z})`);
  }
});

test('valley_01: both flanks are ground to play on: open nearly everywhere, and as near to one side as to the other', () => {
  for (const [flank, z0, z1] of [['north', -34, -12], ['south', 308, 330]]) {
    let open = 0, all = 0;
    forEachCell(nav, (o, x, z) => { if (inBox({ x0: 40, x1: 428, z0, z1 }, x, z)) { all++; if (nav.region[o] === home) open++; } });
    const p = nearestDrivable(nav, 231, (z0 + z1) / 2, 12, home), [w, e] = bases.map((b) => time(b, p));
    console.log(`# ${flank} flank: ${(100 * open / all).toFixed(0)} % open; its middle ${w.toFixed(1)} s from the west, ${e.toFixed(1)} s from the east`);
    assert.ok(open / all >= 0.85, `${flank}: ${open} of ${all} cells`);
    assert.ok(off(w, e) <= 0.1, `${flank}: ${w} and ${e} s`);
  }
});

test('valley_01: the village and the other side are equally far for both, from the starts and from the HQ doors, within 5 %', () => {
  for (const [from, [w, e]] of [['start', bases], ['door', context(level).door]]) {
    for (const [to, a, b] of [['the village', time(w, VILLAGE), time(e, VILLAGE)], ['the other side', time(w, e), time(e, w)]]) {
      console.log(`# ${from} to ${to}: west ${a.toFixed(1)} s, east ${b.toFixed(1)} s (${(100 * off(a, b)).toFixed(1)} %)`);
      assert.ok(off(a, b) <= FAIR, `${from} to ${to}: ${a.toFixed(1)} and ${b.toFixed(1)} s`);
    }
  }
});

test('valley_01: a tank drives from start to start and back over each road alone, as long both ways', () => {
  for (const road of ['north', 'middle', 'south']) {
    const one = variant(nav, (n) => forEachCell(n, (o, x, z) => { if (GATES.some((g) => Math.abs(x - g.x) < 3 && Math.abs(z - g[road]) > 11)) n.speed[o] = 0; }));
    const s = [];
    for (const side of [0, 1]) { // each from its own start, its front to the enemy as units stand there: turning round first is no part of the road
      const from = bases[side], to = bases[1 - side];
      const tank = createTank({ id: 1, side, kind: 'light', x: from.x, z: from.z, heading: (frontDir(level, side) * Math.PI) / 2 }), tracks = createTrackLog();
      assert.equal(planRoute(one, tank, to.x, to.z).ok, true, road);
      let n = 0;
      for (; n < 30 * 300 && tank.path; n++) stepDrive(one, tank, 1, [], tracks);
      assert.ok(Math.hypot(tank.x - to.x, tank.z - to.z) < 0.5, `${road}: the tank stopped at (${tank.x}, ${tank.z})`);
      s.push(n / 30);
    }
    console.log(`# ${road}: ${s.map((v) => v.toFixed(1)).join(' s and ')} s driven, ${time(bases[0], bases[1], one).toFixed(1)} s by the router`);
    assert.ok(off(...s) <= FAIR, `${road}: ${s}`);
  }
});

test('valley_01: all along the foot of the slopes a pushed wreck, a dropped load and a unit stay on reachable ground', () => {
  const spots = feet(18), near = (f, d) => nearestDrivable(nav, f.x - d * Math.cos(f.a), f.z - d * Math.sin(f.a), 12, home);
  assert.ok(spots.length >= 50, `${spots.length} spots`);
  for (const p of [{ x: 0, z: 148 }, { x: 460, z: 148 }, { x: 140, z: -64 }, { x: 330, z: -64 }, { x: 110, z: 358 }, { x: 330, z: 358 }, ...GULLIES]) {
    assert.ok(spots.some((f) => Math.hypot(f.x - p.x, f.z - p.z) < 50), `no spot near (${p.x}, ${p.z})`);
  }
  let moved = 0, spawned = 0;
  for (const f of spots) {
    const at = `(${f.x}, ${f.z})`, ux = Math.cos(f.a), uz = Math.sin(f.a);
    const m = hqMatch(level, buildNavGrid(level), { mode: 'sandbox', seed: 1, scrap: false });
    const from = near(f, 14), lies = near(f, 5);
    const mule = createTank({ id: m.nextId++, side: 0, kind: 'salvage', x: from.x, z: from.z, heading: Math.atan2(lies.z - from.z, lies.x - from.x) });
    m.tanks = [mule];
    const w = { id: m.nextId++, side: 1, kind: 'light', x: lies.x, z: lies.z, heading: 0, turret: 0 };
    m.wrecks.push(w);
    for (let k = 0; k < 2; k++) { // two runs into the slope, the second order up on its shoulder
      orderMove(m, 0, [mule.id], f.x + (k ? 14 * ux : 0), f.z + (k ? 14 * uz : 0));
      for (let n = 0; n < 30 * 6; n++) {
        stepMatch(m);
        assert.equal(regionAt(nav, w.x, w.z), home, `the wreck at ${at} left the field: (${w.x.toFixed(1)}, ${w.z.toFixed(1)})`);
        assert.equal(regionAt(nav, mule.x, mule.z), home, `the Mule at ${at} left the field: (${mule.x.toFixed(1)}, ${mule.z.toFixed(1)})`);
      }
      orderMove(m, 0, [mule.id], from.x, from.z);
      for (let n = 0; n < 30 * 3; n++) stepMatch(m);
    }
    if (Math.hypot(w.x - lies.x, w.z - lies.z) > 0.5) moved++;
    // a Mule killed at the foot with its load hanging up the slope
    for (const turn of [0, Math.PI / 4, -Math.PI / 4]) {
      const t = createTank({ id: 98, side: 0, kind: 'salvage', x: f.x, z: f.z, heading: f.a + Math.PI + turn });
      t.tow = { id: 97, side: 1, kind: 'light', ...towPoint(t, 'light'), heading: t.heading, turret: t.heading };
      dropTow(m, t);
      const d = m.wrecks.pop();
      assert.equal(regionAt(nav, d.x, d.z), home, `the load of a Mule killed at ${at} lies at (${d.x}, ${d.z})`);
    }
    // a unit that leaves a building whose door looks at the slope
    const spot = spawnSpot(m, { side: 0, kind: 'workshop', x: f.x - 12 * ux, z: f.z - 12 * uz, heading: f.a, length: 14, width: 12 }, 'light');
    if (spot) { // none where rocks fill the place
      spawned++;
      assert.equal(regionAt(nav, spot.x, spot.z), home, `a unit spawned at ${at} stands outside the field`);
    }
    // a unit that stands on the slope itself drives back down, not up
    const t = createTank({ id: 99, side: 0, kind: 'light', x: f.x + 2 * ux, z: f.z + 2 * uz, heading: f.a });
    leaveBlocked(nav, t);
    const p = t.path ? t.path.at(-1) : t;
    assert.equal(regionAt(nav, p.x, p.z), home, `a unit on the slope at ${at} drives out of the field`);
  }
  console.log(`# ${spots.length} spots along the foot, the wreck pushed at ${moved}`);
  assert.ok(moved >= 0.8 * spots.length && spawned >= 0.8 * spots.length, `pushed at ${moved}, spawned at ${spawned}`);
});

test('valley_01: as many spots to build on for both sides, within 7 %', () => {
  const m = hqMatch(level, buildNavGrid(level), { mode: 'duel', seed: 1 }); // with the scrap: it takes room too
  for (const kind of ['workshop', 'gunTurret']) {
    const n = [0, 1].map((s) => spotsOf(m, s, kind).length);
    console.log(`# ${kind}: west ${n[0]}, east ${n[1]} (${(100 * off(...n)).toFixed(1)} %)`);
    assert.ok(Math.min(...n) > 150 && off(...n) <= SPOTS, `${kind}: ${n}`);
  }
});

test('valley_01: the computer\'s Workshops are as far from the enemy\'s start for both sides', () => {
  const m = hqMatch(level, buildNavGrid(level), { mode: 'duel', seed: 1 });
  const w = [0, 1].map((s) => pickSite(m, s, 'workshop', 'behind')), t = [0, 1].map((s) => time(baseOf(level, 1 - s), w[s]));
  console.log(`# the computer's Workshops at ${w.map((p) => `(${p.x.toFixed(0)}, ${p.z.toFixed(0)})`).join(' and ')}, ${t.map((v) => v.toFixed(1)).join(' and ')} s from the enemy's start`);
  assert.ok(off(...t) <= FAIR, `${t}`);
});

test('valley_01: the computer\'s HQ, Workshop, Tank Works and Plant stand on twin places for both sides, close together', () => {
  const m = hqMatch(level, buildNavGrid(level), { mode: 'duel', seed: 1, hqs: false });
  const bases = [0, 1].map((s) => baseOf(level, s)), c = { x: (bases[0].x + bases[1].x) / 2, z: (bases[0].z + bases[1].z) / 2 };
  for (const kind of ['hq', 'workshop', 'tankWorks', 'plant']) {
    const [a, b] = [0, 1].map((s) => { const o = kind === 'hq' ? hqSite(m, s) : pickSite(m, s, kind, 'behind'); return giveBuilding(m, s, kind, o.x, o.z, o.dir); });
    const gap = Math.hypot(2 * c.x - a.x - b.x, 2 * c.z - a.z - b.z);
    assert.ok(gap <= 8, `${kind}: (${a.x}, ${a.z}) and (${b.x}, ${b.z}), ${gap.toFixed(1)} m from twins`); // the lattice the buildings stand on is not turned round the middle
  }
});

test('valley_01: the rim is an edge of 4 to 6 m with few props, and level where the page draws the ground on', () => {
  const beyond = level.props.filter((p) => !inBox(INSIDE, p.x, p.z));
  console.log(`# ${level.props.length} props, ${beyond.length} of them on the rim`);
  assert.ok(beyond.length <= 80, `${beyond.length} props on the rim`);
  const last = (n) => n - 1, g = level.height, at = (i, j) => g.data[j * g.width + i];
  for (const [n, node] of [[g.width, (i) => at(i, 0)], [g.width, (i) => at(i, last(g.height))], [g.height, (j) => at(0, j)], [g.height, (j) => at(last(g.width), j)]]) {
    for (let k = 1; k < n; k++) assert.ok(Math.abs(node(k) - node(k - 1)) <= 0.2, `a step of ${(node(k) - node(k - 1)).toFixed(2)} m in the level's edge`);
  }
  const wide = feet(6).map((f) => Math.min(f.x - level.minX, f.z - level.minZ, level.minX + level.width - f.x, level.minZ + level.depth - f.z)).sort((a, b) => a - b);
  console.log(`# from the foot to the level's edge: half of the ${wide.length} spots within ${wide[wide.length >> 1]} m`);
  assert.ok(wide[wide.length >> 1] <= 8, `${wide[wide.length >> 1]} m`);
  assert.ok(!beyond.some((p) => /^(stone|tuft|pebbles)_/.test(p.kind) && regionAt(nav, p.x, p.z) !== home), 'no small stones or tufts on the rim');
});

test('valley_01: no more props than the narrow valley had, in no family', () => {
  const n = {};
  for (const p of JSON.parse(fs.readFileSync(`${ROOT}levels/${NAME}/props.json`, 'utf8')).props) { const f = p.kind.split('_')[0]; n[f] = (n[f] ?? 0) + 1; } // level.js leaves out those under an HQ
  for (const [f, k] of Object.entries(n)) assert.ok(k <= (MOST[f] ?? 0), `${k} of ${f}, at most ${MOST[f] ?? 0}`);
});

test('valley_01: no building stands on the slopes, above them or outside the level', () => {
  const m = createMatch(level, buildNavGrid(level), { mode: 'duel', seed: 1, scrap: false });
  for (const s of [0, 1]) for (const kind of ['workshop', 'gunTurret']) for (const q of spotsOf(m, s, kind)) {
    let near = false; // a pine it would fell may stand on the spot itself
    for (let d = 0; d < 2 * Math.PI && !near; d += Math.PI / 4) near = regionAt(nav, q.x + 8 * Math.cos(d), q.z + 8 * Math.sin(d)) === home;
    assert.ok(near && inBox(INSIDE, q.x, q.z), `${kind} at (${q.x.toFixed(0)}, ${q.z.toFixed(0)})`);
  }
});

test('valley_01: 22 pieces of scrap worth 460K, worth as much to both sides for the way to them, within 5 %', () => {
  const items = JSON.parse(fs.readFileSync(`${ROOT}levels/${NAME}/scrap.json`, 'utf8')).items; // the loaded level.scrap has no group and pair
  const r = checkLayout(context(level), items);
  assert.deepEqual(r.problems, []);
  assert.equal(items.length, 22);
  assert.equal(items.reduce((s, i) => s + RULES.scrap[i.kind], 0), 460000);
  assert.equal(r.rows.filter((q) => q.item.group === 'yard').length + 2 * r.pairs.length, items.length, 'every item is a yard item or half of a pair');
  for (const { id } of r.pairs) assert.equal(new Set(items.filter((i) => i.pair === id).map((i) => i.kind)).size, 1, `pair ${id}: two kinds`);
  const worth = [0, 1].map((s) => r.rows.reduce((sum, q) => sum + RULES.scrap[q.item.kind] / q.out[s], 0));
  console.log(`# value per second of way, summed: west ${worth[0].toFixed(0)}, east ${worth[1].toFixed(0)} (${(100 * off(...worth)).toFixed(1)} %)`);
  assert.ok(off(...worth) <= FAIR, `${worth}`);
});

test('valley_01: trees stand on dry, even ground', () => {
  for (const p of level.props.filter((q) => /^(pine|palm)_/.test(q.kind))) {
    const n = sampleNormal(level, p.x, p.z);
    assert.ok(sampleHeight(level, p.x, p.z) >= 0.6 && weight(level, 4, p.x, p.z) <= 0.35 && Math.hypot(n.x, n.z) / n.y <= 0.6, `${p.kind} at (${p.x}, ${p.z})`);
  }
});
