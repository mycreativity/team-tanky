// valley_05, "Three Roads" (#500): the middle of valley_01 as a small valley (levels/valley_05/build.py). valley_04's frame turned a quarter (252 x 210 m,
// HQs 150 m apart, west and east), three ways over a dry riverbed, shelter on both flanks. The sides are not copies of each other: what must be equal
// is measured here; the computer's battles are in tests/bot_valley.test.js.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { loadLevelFromDisk } from '../server/level_fs.js';
import { sampleHeight } from '../src/world/level.js';
import { buildNavGrid, regionAt, speedAt } from '../src/world/navgrid.js';
import { checkLevel } from '../src/world/level_check.js';
import { baseOf, createMatch } from '../src/sim/match.js';
import { canPlace, footprint, frontDir, hqOf } from '../src/sim/structures.js';
import { findNavPath } from '../src/sim/navpath.js';
import { lineClear } from '../src/sim/sight.js';
import { atlasFilesFor } from '../src/render/impostor_layout.js';
import { forEachCell, variant } from './helpers/island.js';

const NAME = 'valley_05', ROOT = new URL('..', import.meta.url).pathname;
const level = await loadLevelFromDisk(ROOT, NAME), nav = buildNavGrid(level), old = await loadLevelFromDisk(ROOT, 'valley_04');
const bases = [0, 1].map((s) => baseOf(level, s)), home = regionAt(nav, bases[0].x, bases[0].z);
const blocking = level.props.filter((p) => p.blocks);
const time = (a, b, n = nav) => findNavPath(n, a, b)?.cost ?? Infinity;
const off = (a, b) => Math.abs(a - b) / Math.min(a, b);
const MIDDLE = (bases[0].x + bases[1].x) / 2;
const WAYS = { north: [45, 95], village: [110, 170], south: [185, 235] }; // where each crosses the bed: z from, to
const HOUSES = { north: 74, village: 142, south: 202 }; // z of each way at MIDDLE, on the bank of the village

test('valley_05: valley_04\'s frame a quarter turned: 252 x 210 m, HQs 150 m apart, seen from behind them, the same zoom; no rule of the level check broken', () => {
  assert.deepEqual([level.width, level.depth], [old.depth, old.width]);
  assert.deepEqual(level.zoom, old.zoom);
  assert.equal(level.camera, 'behind');
  assert.equal(bases[1].x - bases[0].x, 150);
  assert.ok(Math.abs(bases[1].z - bases[0].z) <= 4);
  assert.deepEqual(checkLevel(level, nav), []);
  const sites = JSON.parse(fs.readFileSync(`${ROOT}levels/${NAME}/base_sites.json`, 'utf8')).bases;
  assert.deepEqual(sites.map((s) => [s.x, s.z]), bases.map((b) => [b.x, b.z]));
});

test('valley_05: one closed field: no open cell outside it, none near the edge, no water', () => {
  const outside = []; let edge = Infinity, low = Infinity;
  forEachCell(nav, (o, x, z) => {
    if (!(nav.speed[o] > 0)) return;
    if (nav.region[o] !== home) outside.push(`(${x}, ${z})`);
    edge = Math.min(edge, x - level.minX, z - level.minZ, level.minX + level.width - x, level.minZ + level.depth - z);
    low = Math.min(low, sampleHeight(level, x, z));
  });
  assert.deepEqual(outside, []);
  assert.ok(edge >= 4, `${edge} m`);
  assert.ok(low > 0.5, `${low} m`);
});

test('valley_05: a flat pad round each HQ, the HQ may stand there, and both sides have as many places for halls, a Plant and turrets within 10 %', () => {
  for (const b of bases) {
    let lo = Infinity, hi = -Infinity;
    for (let x = -20; x <= 20; x++) for (let z = -20; z <= 20; z++) {
      const h = sampleHeight(level, b.x + x, b.z + z);
      lo = Math.min(lo, h); hi = Math.max(hi, h);
      assert.ok(speedAt(nav, b.x + x, b.z + z) > 0);
    }
    assert.ok(hi - lo < 0.5, `${hi - lo} m`);
  }
  const empty = createMatch(level, buildNavGrid(level), { mode: 'duel', seed: 1, startHq: false });
  for (const side of [0, 1]) { const f = footprint(level, 'hq', bases[side].x, bases[side].z, frontDir(level, side)); assert.ok(canPlace(empty, side, 'hq', f.x, f.z, f.dir).ok); }
  const m = createMatch(level, buildNavGrid(level), { mode: 'duel', seed: 1 });
  m.money = [1e7, 1e7];
  for (const kind of ['plant', 'extWheeled', 'gunTurret']) {
    const n = [0, 1].map((side) => {
      const q = hqOf(m, side); let k = 0;
      for (let x = -40; x <= 40; x += 2) for (let z = -40; z <= 40; z += 2) if (canPlace(m, side, kind, q.x + x, q.z + z, frontDir(level, side), { connect: false }).ok) k++;
      return k;
    });
    console.log(`# places for ${kind}: west ${n[0]}, east ${n[1]}`);
    assert.ok(n[0] >= 100 && off(...n) <= 0.1, `${kind}: ${n}`);
  }
});

test('valley_05: three ways over the bed, each works alone; there and back alike, and both sides reach each way at the village\'s bank within 10 %', () => {
  for (const [name, [z0, z1]] of Object.entries(WAYS)) {
    const alone = variant(nav, (n) => forEachCell(n, (o, x, z) => { if (x > 250 && x < 256 && (z < z0 || z > z1)) n.speed[o] = 0; }));
    const there = time(bases[0], bases[1], alone), back = time(bases[1], bases[0], alone), at = { x: MIDDLE, z: HOUSES[name] }, reach = bases.map((b) => time(b, at));
    console.log(`# ${name} alone: ${there.toFixed(1)} and ${back.toFixed(1)} s; to it from the west ${reach[0].toFixed(1)} s, from the east ${reach[1].toFixed(1)} s`);
    assert.ok(off(there, back) <= 0.05 && there < 30);
    assert.ok(off(...reach) <= 0.1);
  }
});

test('valley_05: shelter on the flanks: at least 8 % of the spots, each side a place of 120 m2 or more from which two Kestrels reach the enemy\'s HQ, the drive alike within 10 %', () => {
  const spots = [];
  for (let x = level.minX + 80; x <= level.minX + 172; x += 4) for (let z = level.minZ + 8; z <= level.minZ + 202; z += 4) if (speedAt(nav, x, z) > 0) spots.push({ x, z, side: x < MIDDLE ? 0 : 1 });
  const eye = (p, h) => ({ x: p.x, y: sampleHeight(level, p.x, p.z) + h, z: p.z });
  let judged = 0; const found = [[], []];
  for (const p of spots) {
    if (p.z - level.minZ >= 70 && p.z - level.minZ <= 140) continue; // the village
    const from = spots.filter((q) => q.side !== p.side && Math.hypot(q.x - p.x, q.z - p.z) <= 55);
    if (!from.length) continue;
    judged++;
    if (from.filter((q) => lineClear(level, eye(q, 2), eye(p, 1.3))).length < 0.4 * from.length) found[p.side].push(p);
  }
  const share = (found[0].length + found[1].length) / judged;
  console.log(`# sheltered: west ${found[0].length * 16} m2, east ${found[1].length * 16} m2, ${(100 * share).toFixed(1)} % of the flanks`);
  assert.ok(share >= 0.08);
  const drives = [0, 1].map((side) => {
    let largest = 0; const left = new Set(found[side]);
    while (left.size) {
      const [a] = left, piece = [a]; left.delete(a);
      for (const p of piece) for (const q of [...left]) if (Math.abs(q.x - p.x) + Math.abs(q.z - p.z) <= 4) { left.delete(q); piece.push(q); }
      largest = Math.max(largest, piece.length * 16);
    }
    assert.ok(largest >= 120, `side ${side}: ${largest} m2`);
    return Math.min(...found[side].filter((p) => Math.hypot(p.x - bases[1 - side].x, p.z - bases[1 - side].z) <= 116).map((p) => time(bases[side], p)));
  });
  console.log(`# to a Kestrel's place: west ${drives[0].toFixed(1)} s, east ${drives[1].toFixed(1)} s`);
  assert.ok(Number.isFinite(drives[0] + drives[1]) && off(...drives) <= 0.1);
});

test('valley_05: light on a phone: no model that valley_04 does not have, no puddles, no atlas of tree pictures, no more to download than valley_04 within 5 %', () => {
  const kinds = new Set(level.props.map((p) => p.kind)), had = new Set(old.props.map((p) => p.kind));
  assert.deepEqual([...kinds].filter((k) => !had.has(k)), []);
  assert.ok(blocking.length <= 32 && level.props.length <= 42, `${blocking.length} block of ${level.props.length}`);
  assert.deepEqual(level.decals, []);
  assert.deepEqual(atlasFilesFor(level), []);
  const bytes = (name) => Object.values(JSON.parse(fs.readFileSync(`${ROOT}levels/${name}/sizes.json`, 'utf8')).files).reduce((a, b) => a + b, 0);
  console.log(`# level files: ${(bytes(NAME) / 1e6).toFixed(2)} MB, valley_04 ${(bytes('valley_04') / 1e6).toFixed(2)} MB`);
  assert.ok(bytes(NAME) <= 1.05 * bytes('valley_04'));
});
