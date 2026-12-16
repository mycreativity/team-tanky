// valley_01, the closed valley (levels/valley_01/build.py; the design in wiki Spec-2026-12-16-mule-builder-design, "The
// field"): it loads, its slopes alone close it with room to spare, units can reach 9 to 10 hectares and nothing beyond, there
// is no sea, both sides are equally far from everything within 5 %, and both can build about as much.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { loadLevelFromDisk } from '../server/level_fs.js';
import { propColliders, baseDistance, sampleHeight, sampleNormal } from '../src/world/level.js';
import { MAX_SLOPE_TAN, TANK_RADIUS, buildNavGrid, regionAt, relabelRegions, speedAt } from '../src/world/navgrid.js';
import { checkLevel } from '../src/world/level_check.js';
import { createTank, createTrackLog, leaveBlocked, planRoute, stepDrive } from '../src/sim/drive.js';
import { baseOf, createMatch, orderMove, spawnSpot, stepMatch } from '../src/sim/match.js';
import { findNavPath } from '../src/sim/navpath.js';
import { pickSite } from '../src/sim/bot_build.js';
import { canPlace, candidateHexes } from '../src/sim/structures.js';
import { RULES } from '../src/sim/rules.js';
import { checkSites } from '../tools/base_sites.mjs';
import { checkLayout, context } from '../tools/scrap_layout.mjs';
import { closeBox, emptyWindows, forEachCell, joined, variant, weight } from './helpers/island.js';
import { checkInlandWater } from './helpers/water_bodies.js';

const NAME = 'valley_01', ROOT = new URL('..', import.meta.url).pathname;
const VILLAGE = { x: 231, z: 144 }, BRIDGE = { x: 236, z: 58 }, OASIS = { x: 352, z: 76 };
const POOLS = [{ x: 128, z: 76 }, { x: 166, z: 210 }, { x: 100, z: 208 }];
const FAIR = 0.05, SPOTS = 0.1;
const EDGE = 6; // metres from the level's edge no unit comes
// A gate across the valley at x 160 and one at x 310, where the three roads pass.
const GATES = [{ x: 160, north: 45, middle: 144, south: 243 }, { x: 310, north: 59, middle: 149, south: 245 }];
// build.py RIVER, from gully to gully.
const RIVER = [[222, 24], [233, 46], [236, 58], [238, 72], [247, 96], [258, 122], [260, 148], [253, 180], [244, 208], [244, 234], [238, 270]];
const off = (a, b) => Math.abs(a - b) / Math.min(a, b);
const box = (p, r) => ({ x0: p.x - r, x1: p.x + r, z0: p.z - r, z1: p.z + r });
const inBox = (b, x, z) => x >= b.x0 && x <= b.x1 && z >= b.z0 && z <= b.z1;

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

/** The last reachable spot from (x, z) in direction `a`, at the foot of the slope: {x, z, a}. */
function foot(x, z, a) {
  let last = null;
  for (let d = 0; d < 400; d += 0.5) {
    const px = x + d * Math.cos(a), pz = z + d * Math.sin(a);
    if (px < level.minX || pz < level.minZ || px > level.minX + level.width || pz > level.minZ + level.depth) break;
    if (regionAt(nav, px, pz) === home) last = { x: px, z: pz, a };
  }
  return last;
}
// Eight points round the valley: two on each long side, one behind each start, the two gullies.
const FEET = [[72, 136, Math.PI], [390, 156, 0], [140, 130, -Math.PI / 2], [320, 130, -Math.PI / 2], [110, 235, Math.PI / 2], [330, 240, Math.PI / 2],
  [221, 40, -Math.PI / 2], [240, 250, Math.PI / 2]].map((p) => foot(...p));

test('valley_01: the level folder: 460 x 295 m, seen from behind the starts, a field of about 410 x 245 m', () => {
  assert.equal(level.name, NAME);
  assert.deepEqual([level.width, level.depth], [460, 295]);
  assert.equal(level.camera, 'behind');
  const f = level.field;
  assert.ok(Math.abs(f.maxX - f.minX - 410) <= 5 && Math.abs(f.maxZ - f.minZ - 245) <= 5, JSON.stringify(f));
  assert.ok(level.bases.find((b) => b.kind === 'bay').x < level.bases.find((b) => b.kind === 'massif').x, 'side 0 in the west');
});

test('valley_01: breaks no rule of the level check, and its base sites pass tools/base_sites.mjs', () => {
  assert.deepEqual(checkLevel(level, nav), []);
  assert.deepEqual(checkSites(level, level.baseSites), []);
});

test('valley_01: units reach 9 to 10 hectares, both starts among them, and never the level\'s edge', () => {
  const r = reach(nav);
  console.log(`# reachable ${r.ha.toFixed(2)} ha, at least ${r.edge} m from the level's edge`);
  assert.ok(r.ha >= 9 && r.ha <= 10, `${r.ha} ha`);
  assert.ok(r.both && r.edge > EDGE, `${r.edge} m`);
});

test('valley_01: the slopes alone close the field, without props or buildings, and still do when tanks climb 1.4', () => {
  const bare = buildNavGrid({ ...level, props: [], baseSites: [] });
  const limit = (tan) => { // the grid with nothing in the way but slopes over `tan`
    const n = { ...bare, speed: bare.speed.slice(), region: bare.region.slice() };
    for (let o = 0; o < n.speed.length; o++) n.speed[o] = Math.hypot(n.gx[o], n.gz[o]) <= tan ? 7 : 0;
    relabelRegions(n);
    return reach(n);
  };
  for (const tan of [MAX_SLOPE_TAN, 1.1, 1.3, 1.4]) {
    const r = limit(tan);
    console.log(`# slopes up to ${tan}: ${r.ha.toFixed(2)} ha, ${r.edge} m from the edge`);
    assert.ok(r.ha <= 10 && r.edge > EDGE, `at ${tan}: ${r.ha} ha, ${r.edge} m from the edge`);
  }
  assert.ok(reach(bare).edge > EDGE);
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

test('valley_01: props stand on the ground (a boulder on the slopes sunk a little, the bridge on its strip)', () => {
  for (const p of level.props) {
    const d = p.y - sampleHeight(level, p.x, p.z);
    assert.ok(Math.abs(d) < 0.02 || (p.kind === 'bridge_old' && Math.abs(d - 0.05) < 0.02) || (p.kind.startsWith('boulder_') && Math.abs(d + 0.3) < 0.02), `${p.kind} at (${p.x}, ${p.z}): ${d.toFixed(2)} m`);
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
    if (!inBox({ x0: 45, x1: 415, z0: 45, z1: 250 }, x, z) || nav.region[o] === home) return;
    if (inBox({ x0: 225, x1: 247, z0: 53, z1: 63 }, x, z) || level.baseSites.some((b) => baseDistance(b, x, z) <= TANK_RADIUS)
      || solid.some((c) => Math.hypot(c.x - x, c.z - z) <= c.r + TANK_RADIUS)) return;
    bad.push(`(${x}, ${z})`);
  });
  assert.ok(bad.length <= 10, `${bad.length} cells closed: ${bad.slice(0, 10)}`); // corners between the outline's spurs and the box
});

test('valley_01: the riverbed is dry, drivable from gully to gully, crossed anywhere, and ends in the slopes', () => {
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
  for (const g of [FEET[6], FEET[7]]) assert.ok(sampleHeight(level, g.x, g.z + 12 * Math.sign(g.z - 147)) - sampleHeight(level, g.x, g.z) > 5, `the gully at (${g.x}, ${g.z}) ends in a slope`);
  assert.ok(joined(variant(nav, (n) => { for (const p of [BRIDGE, { x: 260, z: 141 }, { x: 244, z: 231 }]) closeBox(n, box(p, 14)); }), level));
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
    for (const [from, to] of [[bases[0], bases[1]], [bases[1], bases[0]]]) {
      const tank = createTank({ id: 1, side: 0, kind: 'light', x: from.x, z: from.z, heading: 0 }), tracks = createTrackLog();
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

test('valley_01: at eight points along the foot of the slopes a pushed wreck and a unit stay on reachable ground', () => {
  for (const f of FEET) {
    const at = `(${f.x.toFixed(0)}, ${f.z.toFixed(0)})`, ux = Math.cos(f.a), uz = Math.sin(f.a);
    const m = createMatch(level, buildNavGrid(level), { mode: 'sandbox', opening: false, seed: 1, scrap: false });
    const mule = createTank({ id: m.nextId++, side: 0, kind: 'salvage', x: f.x - 14 * ux, z: f.z - 14 * uz, heading: f.a });
    m.tanks = [mule];
    const w = { id: m.nextId++, side: 1, kind: 'light', x: f.x - 5 * ux, z: f.z - 5 * uz, heading: 0, turret: 0 };
    m.wrecks.push(w);
    const start = { x: w.x, z: w.z };
    for (let k = 0; k < 3; k++) { // three runs into the slope, the last order up on its shoulder
      orderMove(m, 0, [mule.id], f.x + (k === 2 ? 14 * ux : 0), f.z + (k === 2 ? 14 * uz : 0));
      for (let n = 0; n < 30 * 8; n++) {
        stepMatch(m);
        assert.equal(regionAt(nav, w.x, w.z), home, `the wreck at ${at} left the field: (${w.x.toFixed(1)}, ${w.z.toFixed(1)})`);
        assert.equal(regionAt(nav, mule.x, mule.z), home, `the Mule at ${at} left the field: (${mule.x.toFixed(1)}, ${mule.z.toFixed(1)})`);
      }
      orderMove(m, 0, [mule.id], f.x - 14 * ux, f.z - 14 * uz);
      for (let n = 0; n < 30 * 4; n++) stepMatch(m);
    }
    f.moved = Math.hypot(w.x - start.x, w.z - start.z);
    // a unit that leaves a building whose door looks at the slope
    const spot = spawnSpot(m, 0, 'light', { x: f.x - 12 * ux, z: f.z - 12 * uz, heading: f.a, length: 12, width: 14 });
    assert.ok(spot && regionAt(nav, spot.x, spot.z) === home, `a unit spawned at ${at} stands outside the field`);
    // a unit that stands on the slope itself drives back down, not up
    const t = createTank({ id: 99, side: 0, kind: 'light', x: f.x + 2 * ux, z: f.z + 2 * uz, heading: f.a });
    leaveBlocked(nav, t);
    const p = t.path ? t.path.at(-1) : t;
    assert.equal(regionAt(nav, p.x, p.z), home, `a unit on the slope at ${at} drives out of the field`);
  }
  console.log(`# wrecks pushed ${FEET.map((f) => f.moved.toFixed(1)).join(', ')} m`);
  assert.ok(FEET.filter((f) => f.moved > 0.5).length >= 4, 'the wrecks were really pushed');
});

test('valley_01: as many spots to build on for both sides, within 10 %', () => {
  const m = createMatch(level, buildNavGrid(level), { mode: 'duel', seed: 1 }); // with the scrap: it takes room too
  for (const kind of ['workshop', 'gunTurret']) {
    const n = [0, 1].map((s) => candidateHexes(m, s, kind).filter((q) => canPlace(m, s, kind, q.x, q.z, { connect: false })).length);
    console.log(`# ${kind}: west ${n[0]}, east ${n[1]} (${(100 * off(...n)).toFixed(1)} %)`);
    assert.ok(Math.min(...n) > 150 && off(...n) <= SPOTS, `${kind}: ${n}`);
  }
  const w = [0, 1].map((s) => pickSite(m, s, 'workshop', 'behind')), t = [0, 1].map((s) => time(baseOf(level, 1 - s), w[s]));
  console.log(`# the computer's Workshops at ${w.map((p) => `(${p.x.toFixed(0)}, ${p.z.toFixed(0)})`).join(' and ')}, ${t.map((v) => v.toFixed(1)).join(' and ')} s from the enemy's start`);
  assert.ok(off(...t) <= FAIR, `${t}`);
});

test('valley_01: no building stands on the slopes, above them or outside the level', () => {
  const m = createMatch(level, buildNavGrid(level), { mode: 'duel', seed: 1, scrap: false });
  for (const s of [0, 1]) for (const kind of ['workshop', 'gunTurret']) for (const q of candidateHexes(m, s, kind)) {
    if (!canPlace(m, s, kind, q.x, q.z, { connect: false })) continue;
    let near = false; // a pine it would fell may stand on the spot itself
    for (let d = 0; d < 2 * Math.PI && !near; d += Math.PI / 4) near = regionAt(nav, q.x + 8 * Math.cos(d), q.z + 8 * Math.sin(d)) === home;
    assert.ok(near && inBox({ x0: level.field.minX - 5, x1: level.field.maxX + 5, z0: level.field.minZ - 5, z1: level.field.maxZ + 5 }, q.x, q.z), `${kind} at (${q.x.toFixed(0)}, ${q.z.toFixed(0)})`);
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
