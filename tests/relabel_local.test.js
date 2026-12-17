// #92: fellTrees grows the navigation regions from the cells that changed (navgrid.js relabelRegionsAfterOpening)
// instead of flooding the whole grid again. These tests hold it to a full relabel, cell for cell, after random
// sequences of blasts, Bison fellings, building clears (real orderPlace) and wrecks that come, are shoved without a
// reblock (#147) and leave, on the main grid, its fell layer and the salvage grid.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fixtureLevel } from '../tools/level_fixture.js';
import { TANK_RADIUS, blockCircle, buildNavGrid, relabelRegions, relabelRegionsAfterOpening, fellRegions } from '../src/world/navgrid.js';
import { createMatch, stepMatch } from '../src/sim/match.js';
import { mulberry32 } from '../src/sim/rng.js';
import { fellAt, treesFalling } from '../src/sim/trees.js';
import { STRUCTURES, candidateHexes, canPlace, fellTrees, footprint, orderPlace, propsUnder } from '../src/sim/structures.js';
import { detonate } from '../src/sim/destruction.js';
import { reblockWrecks, salvageNav } from '../src/sim/salvage.js';
import { RULES } from '../src/sim/rules.js';

const PINE = 'pine_dense_a';

/** The first cell where `nav`'s labels (or its fell-layer labels) differ from a full relabel of the same cells, or null. */
function mismatch(nav, name) {
  const full = { ...nav, region: new Int32Array(nav.region.length) };
  relabelRegions(full);
  for (let o = 0; o < full.region.length; o++) if (full.region[o] !== nav.region[o]) return `${name} region at cell ${o}: ${nav.region[o]}, full ${full.region[o]}`;
  if (nav.fellTree) {
    const a = fellRegions(nav), b = fellRegions(full);
    for (let o = 0; o < b.length; o++) if (a[o] !== b[o]) return `${name} fell region at cell ${o}: ${a[o]}, full ${b[o]}`;
  }
  return null;
}

function check(m, what) {
  assert.equal(mismatch(m.nav, 'nav') ?? (m.navS ? mismatch(m.navS, 'navS') : null), null, what);
}

const standingPines = (m) => m.level.props.filter((p) => p.blocks && p.kind?.startsWith('pine') && !m.nav.felled?.has(p.id) && !m.fallen?.has(p.id));
const wreckR = (w) => RULES[w.kind].bodyRadius + TANK_RADIUS;

/** A building of either side on a spot that fells trees, through orderPlace; false when no such spot is left. */
function placeOnTrees(m, rnd) {
  for (const side of [0, 1]) for (const kind of Object.keys(STRUCTURES)) {
    m.money[side] = 1e9;
    const spots = candidateHexes(m, side, kind).filter((h) => propsUnder(m.level, footprint(m.level, kind, h.x, h.z)).trees.length);
    for (let tries = 0; tries < 6 && spots.length; tries++) { // canPlace relabels two copies of the grid: a few random spots, not all
      const h = spots.splice(Math.floor(rnd() * spots.length), 1)[0];
      if (canPlace(m, side, kind, h.x, h.z) && orderPlace(m, side, kind, h.x, h.z).ok) return true;
    }
  }
  return false;
}

/**
 * A random sequence of `steps` events on match `m`, checked after each: blasts, Bison fellings, building clears and
 * wrecks (new as combat makes them; shoved as #147 does between reblocks; towed away). Returns what really happened.
 */
function randomRun(m, rnd, steps, { buildings }) {
  const nav = m.nav, did = { blasts: 0, fellings: 0, clears: 0, wrecks: 0, shoves: 0, tows: 0 };
  let nextWreck = 9000;
  for (let s = 0; s < steps; s++) {
    const kind = rnd();
    if (kind < 0.3) {
      const live = standingPines(m); if (!live.length) continue;
      const p = live[Math.floor(rnd() * live.length)];
      const out = detonate(m, p.x + (rnd() - 0.5) * 6, p.z + (rnd() - 0.5) * 6, rnd() < 0.5 ? 'small' : 'large');
      while (treesFalling(m)) stepMatch(m);
      if (out.trees.length) did.blasts++;
      check(m, `after blast ${s}`);
    } else if (kind < 0.5) {
      const cells = []; nav.fellTree?.forEach((v, o) => { if (v > 0) cells.push(o); });
      if (!cells.length) continue;
      if (fellAt(m, { heading: rnd() * Math.PI * 2, felling: null }, cells[Math.floor(rnd() * cells.length)])) did.fellings++;
      while (treesFalling(m)) stepMatch(m);
      check(m, `after Bison felling ${s}`);
    } else if (kind < 0.65) {
      if (buildings) { if (placeOnTrees(m, rnd)) did.clears++; } else {
        const live = standingPines(m); if (!live.length) continue;
        const c = live[Math.floor(rnd() * live.length)];
        fellTrees(m, live.filter((p) => Math.hypot(p.x - c.x, p.z - c.z) < 8)); // a footprint's trees, without the building
        did.clears++;
      }
      check(m, `after building clear ${s}`);
    } else if (kind < 0.8) { // a tank dies next to a wood: a wreck, blocked and relabelled as combat.js does
      const live = standingPines(m); if (!live.length) continue;
      const p = live[Math.floor(rnd() * live.length)];
      const w = { id: nextWreck++, side: 0, kind: rnd() < 0.5 ? 'light' : 'heavy', x: p.x + (rnd() - 0.5) * 16, z: p.z + (rnd() - 0.5) * 16, heading: 0, turret: 0 };
      m.wrecks.push(w);
      blockCircle(nav, w.x, w.z, wreckR(w));
      relabelRegions(nav);
      did.wrecks++;
      check(m, `after wreck ${s}`);
    } else if (kind < 0.92) { // shoved: it moves now, the grid is reblocked later (salvage.js PUSH_EVERY); a fall comes first
      const ours = m.wrecks.filter((w) => w.id >= 9000); if (!ours.length) continue;
      const w = ours[Math.floor(rnd() * ours.length)];
      w.x += (rnd() - 0.5) * 8; w.z += (rnd() - 0.5) * 8;
      (m.wreckMoved ??= new Set()).add(w); // as salvage.js push records it until the next reblock
      const live = standingPines(m); if (!live.length) continue;
      const near = live.filter((p) => Math.hypot(p.x - w.x, p.z - w.z) < 20);
      fellTrees(m, near.length ? near.slice(0, 3) : [live[0]]);
      did.shoves++;
      check(m, `after a shove and a fall ${s}`);
    } else { // towed away: the grid is reblocked at once (salvage.js)
      const ours = m.wrecks.filter((w) => w.id >= 9000); if (!ours.length) continue;
      m.wrecks.splice(m.wrecks.indexOf(ours[Math.floor(rnd() * ours.length)]), 1);
      reblockWrecks(m);
      did.tows++;
      check(m, `after a tow ${s}`);
    }
  }
  return did;
}

/** A mixed wood: a dense core (closed), lone pines (fellable) and gaps, so blasts merge and split regions. */
function woods(seed) {
  const rnd = mulberry32(seed), props = [];
  for (let i = 0; i < 260; i++) props.push({ id: `d${i}`, kind: PINE, x: 160 + rnd() * 80, z: 60 + rnd() * 80 });
  for (let i = 0; i < 40; i++) props.push({ id: `l${i}`, kind: PINE, x: 60 + rnd() * 280, z: 20 + rnd() * 160 });
  return fixtureLevel({ props });
}

const total = (runs) => runs.reduce((a, d) => { for (const k in d) a[k] = (a[k] ?? 0) + d[k]; return a; }, {});

test('incremental labels equal a full relabel after random blasts, fellings, clears and wrecks (fixture woods, 6 seeds)', () => {
  const runs = [];
  for (let seed = 1; seed <= 6; seed++) {
    const level = woods(seed);
    const m = createMatch(level, buildNavGrid(level), { opening: false, combat: false, seed });
    salvageNav(m);
    check(m, `seed ${seed} at the start`);
    runs.push(randomRun(m, mulberry32(100 + seed), 40, { buildings: false }));
  }
  const did = total(runs);
  for (const k of ['blasts', 'fellings', 'clears', 'wrecks', 'shoves', 'tows']) assert.ok(did[k] >= 3, `${k}: ${did[k]}`);
});

for (const name of ['valley_01']) { // the one level in use (the owner, #92)
  test(`incremental labels equal a full relabel on ${name}, buildings through orderPlace, salvage grid included (3 seeds)`, async () => {
    const { loadLevelFolder } = await import('./helpers/level_folder.js');
    const { level } = await loadLevelFolder(name);
    const runs = [];
    for (let seed = 1; seed <= 3; seed++) {
      const m = createMatch(level, buildNavGrid(level), { mode: 'duel', opening: false, combat: false, seed });
      salvageNav(m); // the salvage grid, as the first Mule makes it
      check(m, `seed ${seed} at the start`);
      runs.push(randomRun(m, mulberry32(200 + seed), 30, { buildings: true }));
    }
    const did = total(runs);
    for (const k of ['blasts', 'wrecks', 'shoves']) assert.ok(did[k] >= 2, `${k}: ${did[k]}`);
    assert.ok(did.fellings + did.clears >= 1, `fellings ${did.fellings}, clears ${did.clears}`);
  });
}

test('a fellable cell fellAt puts right with no relabel is grown from by the next fellTrees (match.fellDirty)', () => {
  const level = woods(3);
  const m = createMatch(level, buildNavGrid(level), { opening: false, combat: false, seed: 3 });
  salvageNav(m);
  const nav = m.nav, f = fellRegions(nav);
  const o = nav.fellTree.findIndex((v, k) => v > 0 && nav.speed[k] <= 0 && f[k] > 0);
  assert.ok(o >= 0);
  nav.fellTree[o] = 0; // as fellAt does when a pine over the cell turns out not fellable (trees.js setFell)
  m.fellDirty = [o];
  const ox = nav.minX + (o % nav.nx) * nav.cell, oz = nav.minZ + Math.floor(o / nav.nx) * nav.cell;
  const far = standingPines(m).reduce((a, p) => (Math.hypot(p.x - ox, p.z - oz) > Math.hypot(a.x - ox, a.z - oz) ? p : a));
  fellTrees(m, [far]); // a fall nowhere near it
  check(m, 'after the fall');
  assert.equal(m.fellDirty, null);
});

test('relabelRegionsAfterOpening: a listed cell that closed, and labels never filled, fall back to a full fill', () => {
  const nav = buildNavGrid(woods(9));
  const o = nav.region.findIndex((r) => r > 0);
  nav.speed[o] = 0; // a cell closes: it may split a region
  relabelRegionsAfterOpening(nav, [o]);
  assert.equal(mismatch(nav, 'closed'), null);
  const fresh = { ...nav, region: new Int32Array(nav.region.length) }; // labels this grid never had
  relabelRegionsAfterOpening(fresh, []);
  assert.equal(mismatch(fresh, 'fresh'), null);
});

test('relabelRegionsAfterOpening: opened cells listed twice, joining two regions and making a new one', () => {
  const nav = buildNavGrid(woods(4));
  const { nx, nz } = nav;
  const wall = []; // a closed column through the middle of the grid splits the open ground in two
  for (let j = 0; j < nz; j++) { const o = j * nx + (nx >> 1); if (nav.speed[o] > 0) { nav.speed[o] = 0; wall.push(o); } }
  relabelRegions(nav);
  const before = new Set(nav.region).size;
  const lone = nav.speed.findIndex((v, k) => v <= 0 && k % nx > 2 && k % nx < nx - 3 && k > nx * 2 && k < nx * (nz - 2)
    && nav.speed[k - 1] <= 0 && nav.speed[k + 1] <= 0 && nav.speed[k - nx] <= 0 && nav.speed[k + nx] <= 0);
  assert.ok(lone >= 0 && wall.length > 0);
  for (const o of wall) nav.speed[o] = 1;
  nav.speed[lone] = 1; // a cell with closed neighbours: a region of its own
  relabelRegionsAfterOpening(nav, [...wall, ...wall.slice(0, 5), lone, lone]);
  assert.equal(mismatch(nav, 'merged'), null);
  assert.notEqual(new Set(nav.region).size, before, 'the wall really split the ground');
});
