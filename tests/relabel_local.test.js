// #92: fellTrees grows the navigation regions from the labels the grid has (navgrid.js relabelRegionsAfterOpening)
// instead of flooding the whole grid again. These tests hold it to a full relabel, cell for cell, after random
// sequences of blasts, Bison fellings and building clears, on the main grid, its fell layer and the salvage grid.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fixtureLevel } from '../tools/level_fixture.js';
import { buildNavGrid, relabelRegions, relabelRegionsAfterOpening, fellRegions } from '../src/world/navgrid.js';
import { createMatch, stepMatch } from '../src/sim/match.js';
import { mulberry32 } from '../src/sim/rng.js';
import { fellAt, treesFalling } from '../src/sim/trees.js';
import { fellTrees } from '../src/sim/structures.js';
import { detonate } from '../src/sim/destruction.js';
import { salvageNav } from '../src/sim/salvage.js';

const PINE = 'pine_dense_a';

/** Whether `nav`'s labels (and its fell-layer labels) equal a full relabel of the same cells. Returns the first mismatch or null. */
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
  const bad = mismatch(m.nav, 'nav') ?? (m.navS ? mismatch(m.navS, 'navS') : null);
  assert.equal(bad, null, what);
}

/** A random sequence of `steps` events on match `m`: blasts, Bison fellings, building clears; checked after each. */
function randomRun(m, rnd, steps) {
  const { level } = m, nav = m.nav;
  const pines = () => level.props.filter((p) => p.blocks && p.kind?.startsWith('pine') && !nav.felled?.has(p.id) && !m.fallen?.has(p.id));
  for (let s = 0; s < steps; s++) {
    const kind = rnd();
    if (kind < 0.45) {
      const live = pines(); if (!live.length) break;
      const p = live[Math.floor(rnd() * live.length)];
      detonate(m, p.x + (rnd() - 0.5) * 6, p.z + (rnd() - 0.5) * 6, rnd() < 0.5 ? 'small' : 'large');
      while (treesFalling(m)) stepMatch(m);
      check(m, `after blast ${s}`);
    } else if (kind < 0.75) {
      const cells = []; nav.fellTree?.forEach((v, o) => { if (v > 0) cells.push(o); });
      if (!cells.length) continue;
      fellAt(m, { heading: rnd() * Math.PI * 2, felling: null }, cells[Math.floor(rnd() * cells.length)]);
      while (treesFalling(m)) stepMatch(m);
      check(m, `after Bison felling ${s}`);
    } else {
      const live = pines(); if (!live.length) break;
      const c = live[Math.floor(rnd() * live.length)];
      fellTrees(m, live.filter((p) => Math.hypot(p.x - c.x, p.z - c.z) < 8)); // a building's footprint clears these
      check(m, `after building clear ${s}`);
    }
  }
}

/** A mixed wood: a dense core (closed), lone pines (fellable) and gaps, so blasts merge and split regions. */
function woods(seed) {
  const rnd = mulberry32(seed), props = [];
  for (let i = 0; i < 260; i++) props.push({ id: `d${i}`, kind: PINE, x: 160 + rnd() * 80, z: 60 + rnd() * 80 });
  for (let i = 0; i < 40; i++) props.push({ id: `l${i}`, kind: PINE, x: 60 + rnd() * 280, z: 20 + rnd() * 160 });
  return fixtureLevel({ props });
}

test('incremental labels equal a full relabel after random blasts, fellings and clears (fixture woods, 6 seeds)', () => {
  for (let seed = 1; seed <= 6; seed++) {
    const level = woods(seed);
    const m = createMatch(level, buildNavGrid(level), { opening: false, combat: false, seed });
    check(m, `seed ${seed} at the start`);
    randomRun(m, mulberry32(100 + seed), 30);
  }
});

test('incremental labels equal a full relabel on island_03, salvage grid included (3 seeds)', async () => {
  const { loadLevelFolder } = await import('./helpers/level_folder.js');
  const { level } = await loadLevelFolder('island_03');
  for (let seed = 1; seed <= 3; seed++) {
    const m = createMatch(level, buildNavGrid(level), { mode: 'duel', opening: false, combat: false, seed });
    salvageNav(m); // the salvage grid, as the first Mule makes it
    check(m, `seed ${seed} at the start`);
    randomRun(m, mulberry32(200 + seed), 25);
  }
});

test('relabelRegionsAfterOpening: a listed cell that closed, and labels never filled, fall back to a full fill', () => {
  const level = woods(9);
  const nav = buildNavGrid(level);
  const o = nav.region.findIndex((r) => r > 0);
  nav.speed[o] = 0; // a cell closes: it may split a region
  relabelRegionsAfterOpening(nav, [o]);
  assert.equal(mismatch(nav, 'closed'), null);
  const fresh = { ...nav, region: new Int32Array(nav.region.length) }; // labels this grid never had
  relabelRegionsAfterOpening(fresh, []);
  assert.equal(mismatch(fresh, 'fresh'), null);
});

test('relabelRegionsAfterOpening: opened cells listed twice, joining two regions and making a new one', () => {
  const level = woods(4);
  const nav = buildNavGrid(level);
  const { nx } = nav;
  const wall = []; // a closed column through the middle of the grid splits the open ground in two
  const ix = nx >> 1;
  for (let j = 0; j < nav.nz; j++) { const o = j * nx + ix; if (nav.speed[o] > 0) { nav.speed[o] = 0; wall.push(o); } }
  relabelRegions(nav);
  const lone = nav.speed.findIndex((v, k) => v <= 0 && k % nx > 2 && k % nx < nx - 3 && k > nx * 2 && k < nx * (nav.nz - 2)
    && nav.speed[k - 1] <= 0 && nav.speed[k + 1] <= 0 && nav.speed[k - nx] <= 0 && nav.speed[k + nx] <= 0);
  for (const o of wall) nav.speed[o] = 1;
  const listed = [...wall, ...wall.slice(0, 5)];
  if (lone >= 0) { nav.speed[lone] = 1; listed.push(lone, lone); } // an island of one cell: a region of its own
  relabelRegionsAfterOpening(nav, listed);
  assert.equal(mismatch(nav, 'merged'), null);
});
