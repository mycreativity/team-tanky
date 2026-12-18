// valley_02, the small valley (levels/valley_02/build.py, issue #293; wiki Spec-2026-12-18-small-valley-fast-match-design,
// "The level"): a field of about 200 x 240 m closed by valley_01's rock rim, HQs north and south 150 m apart with a flat pad
// round each, one massif in the middle with a route on either side, few trees, half-turn symmetry; both sides equally far
// from the middle and from each other, within 5 %.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { loadLevelFromDisk } from '../server/level_fs.js';
import { sampleHeight } from '../src/world/level.js';
import { buildNavGrid, regionAt, speedAt } from '../src/world/navgrid.js';
import { checkLevel } from '../src/world/level_check.js';
import { baseOf, createMatch } from '../src/sim/match.js';
import { canPlace, footprint, frontDir } from '../src/sim/structures.js';
import { findNavPath } from '../src/sim/navpath.js';
import { forEachCell, variant } from './helpers/island.js';

const NAME = 'valley_02', ROOT = new URL('..', import.meta.url).pathname;
const CENTRE = { x: 105, z: 126 };
const FAIR = 0.05;
const EDGE = 4; // metres from the level's edge no unit comes
const PAD = { x: 20, z: 15 }; // half the flat room round each HQ the extensions need (40 x 30 m, the plan's task 1)

const level = await loadLevelFromDisk(ROOT, NAME), nav = buildNavGrid(level);
const bases = [0, 1].map((s) => baseOf(level, s));
const home = regionAt(nav, bases[0].x, bases[0].z);
const twin = (p) => ({ x: 2 * CENTRE.x - p.x, z: 2 * CENTRE.z - p.z });
const time = (a, b, n = nav) => findNavPath(n, a, b)?.cost ?? Infinity;
const off = (a, b) => Math.abs(a - b) / Math.min(a, b);

test('valley_02: the level folder: 210 x 252 m, seen from behind the HQs along north-south, its own zoom, no scrap', () => {
  assert.equal(level.name, NAME);
  assert.deepEqual([level.minX, level.minZ, level.width, level.depth], [0, 0, 210, 252]);
  assert.equal(level.camera, 'behind');
  assert.deepEqual(level.field, { minX: 0, maxX: 210, minZ: 0, maxZ: 252 }, 'the camera pans to the level\'s edge, where the rim ends');
  assert.deepEqual(level.zoom, { min: 50, max: 270 });
  assert.deepEqual([bases[0].x, bases[0].z, bases[1].x, bases[1].z], [105, 201, 105, 51], 'side 0 south, side 1 north, centred, 150 m apart');
  assert.ok(!fs.existsSync(new URL(`../levels/${NAME}/scrap.json`, import.meta.url)), 'no scrap.json');
  assert.deepEqual(level.scrap ?? [], []);
});

test('valley_02: base_sites.json names the same HQ spots, each facing the other', () => {
  const sites = JSON.parse(fs.readFileSync(new URL(`../levels/${NAME}/base_sites.json`, import.meta.url), 'utf8')).bases;
  for (const s of sites) {
    const b = bases[s.side], other = bases[1 - s.side];
    assert.deepEqual([s.x, s.z], [b.x, b.z]);
    const facing = Math.atan2(other.z - b.z, other.x - b.x);
    assert.ok(Math.abs(s.heading - facing) < 1e-3, `side ${s.side}: heading ${s.heading}, facing ${facing}`);
  }
});

test('valley_02: breaks no rule of the level check', () => {
  assert.deepEqual(checkLevel(level, nav), []);
});

test('valley_02: the rim closes the field: both HQs in one region, about 200 x 240 m of it, never near the level\'s edge', () => {
  let cells = 0, edge = Infinity, x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  forEachCell(nav, (o, x, z) => {
    if (nav.region[o] !== home) return;
    cells++;
    edge = Math.min(edge, x - level.minX, z - level.minZ, level.minX + level.width - x, level.minZ + level.depth - z);
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z);
  });
  const ha = cells * nav.cell ** 2 / 1e4;
  console.log(`# reachable ${ha.toFixed(2)} ha, x ${x0} to ${x1}, z ${z0} to ${z1}, at least ${edge} m from the level's edge`);
  assert.equal(regionAt(nav, bases[1].x, bases[1].z), home);
  assert.ok(edge > EDGE, `${edge} m`);
  assert.ok(x1 - x0 >= 190 && x1 - x0 <= 210 && z1 - z0 >= 230 && z1 - z0 <= 250, `${x1 - x0} x ${z1 - z0} m`);
  const open = [];
  forEachCell(nav, (o, x, z) => { if (nav.speed[o] > 0 && nav.region[o] !== home) open.push(`(${x}, ${z})`); });
  assert.deepEqual(open, [], 'no open cell outside the field');
});

test('valley_02: a flat pad of at least 40 x 30 m round each HQ, drivable all over, nothing that blocks on it', () => {
  for (const b of bases) {
    let lo = Infinity, hi = -Infinity;
    for (let x = b.x - PAD.x; x <= b.x + PAD.x; x += 1) for (let z = b.z - PAD.z; z <= b.z + PAD.z; z += 1) {
      const h = sampleHeight(level, x, z);
      lo = Math.min(lo, h); hi = Math.max(hi, h);
      assert.ok(speedAt(nav, x, z) > 0, `(${x}, ${z}) beside the HQ at (${b.x}, ${b.z}) is not drivable`);
    }
    console.log(`# pad round (${b.x}, ${b.z}): heights ${lo.toFixed(2)} to ${hi.toFixed(2)} m`);
    assert.ok(hi - lo < 0.5, `${(hi - lo).toFixed(2)} m of height on the pad`);
    const on = level.props.filter((p) => p.blocks && Math.abs(p.x - b.x) < PAD.x + 4 && Math.abs(p.z - b.z) < PAD.z + 4);
    assert.deepEqual(on.map((p) => p.kind), []);
  }
});

test('valley_02: the middle feature blocks the line between the HQs, with a route round it on either side, each enough by itself', () => {
  assert.equal(speedAt(nav, CENTRE.x, CENTRE.z), 0, 'the massif stands in the middle');
  const direct = time(bases[0], bases[1]);
  for (const [name, keep] of [['west', (x) => x < CENTRE.x], ['east', (x) => x > CENTRE.x]]) {
    // Close the other half of the middle band: only this side's route stays.
    const one = variant(nav, (n) => forEachCell(n, (o, x, z) => { if (Math.abs(z - CENTRE.z) < 4 && !keep(x)) n.speed[o] = 0; }));
    const t = time(bases[0], bases[1], one);
    console.log(`# HQ to HQ by the ${name} route alone: ${t.toFixed(1)} s (both open: ${direct.toFixed(1)} s)`);
    assert.ok(Number.isFinite(t) && t <= direct * 1.1, `${name}: ${t} s`);
  }
});

test('valley_02: both HQs are as far from the middle and from each other, within 5 %', () => {
  const sides = [CENTRE.x - 30, CENTRE.x + 30].map((x) => ({ x, z: CENTRE.z })); // beside the massif, west and east
  const a = Math.min(...sides.map((p) => time(bases[0], p))), b = Math.min(...sides.map((p) => time(bases[1], p)));
  console.log(`# HQ to the middle: south ${a.toFixed(1)} s, north ${b.toFixed(1)} s (${(100 * off(a, b)).toFixed(1)} %)`);
  assert.ok(off(a, b) <= FAIR, `${a.toFixed(1)} and ${b.toFixed(1)} s`);
  for (const p of sides) {
    const s = time(bases[0], p), n = time(bases[1], twin(p));
    console.log(`# south to (${p.x}, ${p.z}) ${s.toFixed(1)} s, north to its twin ${n.toFixed(1)} s`);
    assert.ok(off(s, n) <= FAIR, `${p.x}: ${s.toFixed(1)} and ${n.toFixed(1)} s`);
  }
  const ab = time(bases[0], bases[1]), ba = time(bases[1], bases[0]);
  console.log(`# HQ to HQ: south ${ab.toFixed(1)} s, north ${ba.toFixed(1)} s`);
  assert.ok(off(ab, ba) <= FAIR);
});

test('valley_02: half-turn symmetry: every prop that blocks has its twin, and the heights match their twins', () => {
  const blocking = level.props.filter((p) => p.blocks);
  for (const p of blocking) {
    const t = twin(p);
    assert.ok(blocking.some((q) => q.kind.split('_')[0] === p.kind.split('_')[0] && Math.hypot(q.x - t.x, q.z - t.z) < 0.5) || Math.hypot(p.x - CENTRE.x, p.z - CENTRE.z) < 0.5,
      `${p.kind} at (${p.x}, ${p.z}) has no twin`);
  }
  let worst = 0;
  for (let x = 12; x <= 198; x += 4) for (let z = 12; z <= 240; z += 4) {
    const t = twin({ x, z });
    worst = Math.max(worst, Math.abs(sampleHeight(level, x, z) - sampleHeight(level, t.x, t.z)));
  }
  console.log(`# the largest height difference to a twin in the field: ${worst.toFixed(2)} m`);
  assert.ok(worst < 0.3, `${worst} m`);
});

test('valley_02: clear: few trees in small groups, few blocking props', () => {
  const pines = level.props.filter((p) => p.kind.startsWith('pine_'));
  const blocking = level.props.filter((p) => p.blocks);
  console.log(`# ${pines.length} pines, ${blocking.length} blocking props, ${level.props.length} props in all`);
  assert.ok(pines.length <= 16, `${pines.length} pines`);
  assert.ok(blocking.length <= 20, `${blocking.length} blocking props`);
  for (const p of pines) {
    const mates = pines.filter((q) => q !== p && Math.hypot(q.x - p.x, q.z - p.z) < 14);
    assert.ok(mates.length >= 2, `the pine at (${p.x}, ${p.z}) stands in a group`);
  }
});

test('valley_02: the HQ stands on its base point, facing the enemy, its snapped footprint a half-turned twin of the other one, and may be placed there', () => {
  // A fresh grid and no start HQ (#294 places it itself and blocks its cells): only the ground is asked here.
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
