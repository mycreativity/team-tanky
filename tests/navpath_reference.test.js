// Issue #115: the faster route search (src/sim/navpath.js searchCells, searchFelling, CellHeap) gives the same routes as
// before, bit for bit: the same points, the same cost (Object.is) and the same fells as the frozen old version
// (tests/helpers/navpath_old.js), for every route profile of the kinds, on island_03 (also after wrecks block cells),
// and with the Bison's felling search on a fixture level with sparse pines; and the heap pops in the old lazy heap's
// order where priorities tie (on real ground ties almost never happen, so the routes alone would not catch a wrong tie order).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNavGrid, blockCircle, relabelRegions, speedAt } from '../src/world/navgrid.js';
import { CellHeap, findNavPath } from '../src/sim/navpath.js';
import { routeProfile } from '../src/sim/drive.js';
import { createMatch } from '../src/sim/match.js';
import { KINDS } from '../src/sim/kinds.js';
import { mulberry32 } from '../src/sim/rng.js';
import { fixtureLevel } from '../tools/level_fixture.js';
import { loadLevelFolder } from './helpers/level_folder.js';
import { CellHeap as CellHeapOld, findNavPathOld } from './helpers/navpath_old.js';

/** Every distinct route profile of the kinds (light, heavy with felling, the buggy's water factor, ...). */
function profiles() {
  const out = new Map();
  for (const kind of Object.keys(KINDS)) { const k = routeProfile(kind); out.set(JSON.stringify(k), k); }
  return [...out.values()];
}

/** `n` random end pairs, mostly on drivable ground (some anywhere: blocked, other regions; some in the same cell, some short). */
function pairs(nav, n, seed) {
  const rnd = mulberry32(seed), w = (nav.nx - 1) * nav.cell, h = (nav.nz - 1) * nav.cell;
  const any = () => ({ x: nav.minX + rnd() * w, z: nav.minZ + rnd() * h });
  const ground = () => { for (;;) { const p = any(); if (speedAt(nav, p.x, p.z) > 0) return p; } };
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = i % 10 === 0 ? any() : ground();
    const b = i % 25 === 0 ? { x: a.x + 0.2, z: a.z - 0.1 } : i % 3 === 0 ? { x: a.x + (rnd() - 0.5) * 80, z: a.z + (rnd() - 0.5) * 80 } : i % 10 === 1 ? any() : ground();
    out.push([a, b]);
  }
  return out;
}

/** Compares new and old on every pair and profile; returns how many routes were found (so a test can see it tested routes). */
function compare(nav, list, ks) {
  let found = 0;
  for (const k of ks) for (const [a, b] of list) {
    const now = findNavPath(nav, a, b, k), old = findNavPathOld(nav, a, b, k);
    if (old === null) { assert.equal(now, null, `route where there was none: ${JSON.stringify({ a, b, k })}`); continue; }
    assert.ok(now, `no route where there was one: ${JSON.stringify({ a, b, k })}`);
    assert.deepStrictEqual(now.points, old.points, `points differ: ${JSON.stringify({ a, b, k })}`);
    assert.ok(Object.is(now.cost, old.cost), `cost ${now.cost} vs ${old.cost}: ${JSON.stringify({ a, b, k })}`);
    assert.equal(now.fells, old.fells);
    found++;
  }
  return found;
}

/** island_03's nav as a match has it: with its fellable pines (nav.fellTree), so the heavy profile runs the felling search. */
async function island03() {
  const { level } = await loadLevelFolder('island_03');
  const nav = createMatch(level, buildNavGrid(level), { opening: false, combat: false }).nav;
  assert.ok(nav.fellTree && nav.fellTree.some((v) => v > 0), 'island_03 has fellable pines');
  return nav;
}

test('island_03: every route profile finds the same routes as the old search, to the last bit', async () => {
  const nav = await island03();
  const found = compare(nav, pairs(nav, 120, 115), profiles());
  assert.ok(found > 200, `only ${found} routes found`);
});

test('island_03 with wrecks blocking cells: the same routes as the old search', async () => {
  const nav = await island03();
  const rnd = mulberry32(7), w = (nav.nx - 1) * nav.cell, h = (nav.nz - 1) * nav.cell;
  for (let i = 0; i < 60; i++) blockCircle(nav, nav.minX + rnd() * w, nav.minZ + rnd() * h, 3 + rnd() * 4);
  relabelRegions(nav);
  const found = compare(nav, pairs(nav, 80, 116), profiles());
  assert.ok(found > 100, `only ${found} routes found`);
});

test('felling search (the Bison among sparse pines): the same routes, fells and cost as the old search', () => {
  const rnd = mulberry32(33), props = [{ kind: 'pine_dense_a', x: 240, z: 137 }, { kind: 'pine_dense_a', x: 240, z: 143 }]; // the gap in the cliff wall, closed by two pines (as in trees_fell.test.js)
  for (let i = 0; i < 70; i++) props.push({ kind: 'pine_dense_a', x: 60 + rnd() * 360, z: 40 + rnd() * 200 });
  const level = fixtureLevel({ cliffs: [{ x0: 236, x1: 244, z0: 0, z1: 130 }, { x0: 236, x1: 244, z0: 150, z1: 220 }], props });
  const match = createMatch(level, buildNavGrid(level), { opening: false, combat: false, scrap: false });
  const nav = match.nav;
  assert.ok(nav.fellTree && nav.fellTree.some((v) => v > 0), 'the fixture has fellable pines');
  const heavy = routeProfile('heavy');
  assert.equal(heavy.fell, true);
  const list = pairs(nav, 150, 117);
  const found = compare(nav, list, [heavy, routeProfile('light')]);
  assert.ok(found > 150, `only ${found} routes found`);
  let fells = 0;
  for (const [a, b] of list) fells += findNavPath(nav, a, b, heavy)?.fells ?? 0;
  assert.ok(fells > 0, 'some routes fell pines');
});

test('flat ground without slopes (exact ties between equal-cost cell paths): the same routes as the old search', () => {
  const level = fixtureLevel({ cliffs: [{ x0: 200, x1: 210, z0: 60, z1: 200 }] });
  const nav = buildNavGrid(level);
  const flat = { uphillK: 0, waterFactor: 1 }, list = [];
  const c = (ix, iz) => ({ x: nav.minX + ix * nav.cell, z: nav.minZ + iz * nav.cell });
  const mx = Math.floor(nav.nx / 2), mz = Math.floor(nav.nz / 2);
  for (const d of [5, 12, 25, 40]) for (const [ux, uz] of [[1, 0], [0, 1], [1, 1], [1, -1], [2, 1], [-1, 2]]) list.push([c(mx, mz), c(mx + ux * d, mz + uz * d)]);
  list.push(...pairs(nav, 60, 118));
  const found = compare(nav, list, [flat, routeProfile('light')]);
  assert.ok(found > 60, `only ${found} routes found`);
});

test('the heap takes cells out in the old lazy heap\'s order, also when priorities tie (small whole numbers)', () => {
  for (const seed of [1, 2, 3, 4, 5]) {
    const rnd = mulberry32(seed), n = 300, now = new CellHeap(n), old = new CellHeapOld();
    const state = new Uint8Array(n), pri = new Float64Array(n); // 0 unseen, 1 in the heap, 2 out
    const outNow = [], outOld = [];
    for (let step = 0; step < 3000; step++) {
      if (rnd() < 0.3 && now.size) {
        const a = now.pop(); outNow.push(a); state[a] = 2;
        let b; do b = old.pop(); while (outOld.includes(b)); // stale entries of the lazy heap are skipped, as the old search did
        outOld.push(b);
        continue;
      }
      const c = Math.floor(rnd() * n);
      if (state[c] === 2) continue;
      if (state[c] === 0) { pri[c] = Math.floor(rnd() * 12); state[c] = 1; now.push(pri[c], c); old.push(pri[c], c); continue; }
      const p = pri[c] - Math.floor(rnd() * 2); // a search only ever finds a cell at the same or a lower priority
      pri[c] = p; now.lower(p, c); old.push(p, c);
    }
    assert.deepStrictEqual(outNow, outOld, `seed ${seed}`);
    assert.ok(outNow.length > 200, `only ${outNow.length} pops`);
  }
});
