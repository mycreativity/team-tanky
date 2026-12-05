#!/usr/bin/env node
// Picks the two small capture points of a level from its navigation grid and writes them to
// levels/<name>/capture_points.json (polish task 15). The exported level files are never
// touched. The game loads the file with the level (src/world/level.js); the owner may move a
// point by editing the JSON, and `--check` re-runs the checks on the file as it stands.
//
//   node tools/capture_points.mjs [--check] [level ...]     default: island_01 island_02 island_03
//
// A small point (r SMALL_R) passes when, everywhere in its ring (cell centres every 1 m):
//   - the ground is drivable (no blocked cell: no tree, rock, cliff or deep water), in the
//     same region as both bases' start points (reachable from both);
//   - it is dry land (height above WATER_LEVEL + DRY) with at most a trace of mud (MUD_MAX);
//   - it is level: the height varies at most FLAT_RANGE metres across the ring and no slope
//     is steeper than FLAT_SLOPE (the runtime data has no ramps, so this keeps a point off
//     every ramp and hillside);
//   - no tank in its ring can hit a tank in another ring: the gap between the rings (centre
//     distance minus both radii) is more than the longest gun range with the full height bonus
//     plus MARGIN (owner, 5 December 2026: "het moet niet mogelijk zijn om van de ene cirkel
//     naar de andere te kunnen schieten"). That also keeps one group from holding two at once.
// The pair is fair when the route length (metres along the fastest route, findNavPath, from
// each base's start point) of each small point from base 0 is within FAIR of its partner's
// from base 1, and the two together are within FAIR as far from both bases.
// Search: the north point (lower z) on the nav cells of the north half, its partner first at
// the half turn about the midpoint of the bases (2c - p; island_01 is half-turn symmetric)
// and else the passing cell near it with the fairest routes. Candidates are tried nearest
// first to TARGET_FRAC of the base distance from the big point (at least 8 m past the
// out-of-range distance, at most TARGET_MAX metres), and close to the line through the big point square to the bases' axis.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadLevelFromDisk } from '../server/level_fs.js';
import { buildNavGrid, regionAt, speedAt, mudAt, WATER_LEVEL } from '../src/world/navgrid.js';
import { sampleHeight, sampleNormal, CAPTURE_POINTS } from '../src/world/level.js';
import { findNavPath } from '../src/sim/navpath.js';
import { planStart } from '../src/sim/drive.js';
import { baseOf } from '../src/sim/match.js';
import { RULES } from '../src/sim/rules.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const SMALL_R = 8; // metres, a small point's ring
const DRY = 0.2; // metres above the water level, everywhere in the ring
const MUD_MAX = 64; // mud weight (0-255) at most: no mud patch or standing water
const FLAT_RANGE = 1.2; // metres of height difference across the ring at most
const FLAT_SLOPE = 0.15; // steepest slope (rise over run) in the ring
const MARGIN = 5; // metres beyond the longest range, between ring edges
/** Metres between ring edges at least: the longest gun range (src/sim/combat.js) plus MARGIN. */
export const OUT_OF_RANGE = Math.max(RULES.light.range, RULES.heavy.range) * (1 + RULES.heightBonusMax) + MARGIN;
const gap = (a, b) => Math.hypot(a.x - b.x, a.z - b.z) - (a.r ?? SMALL_R) - (b.r ?? SMALL_R);
export const FAIR = 0.05; // route lengths within 5 %
const TARGET_FRAC = 0.18, TARGET_MAX = 130; // metres from the big point (at least the out-of-range distance + 8)
const BAND = 30; // metres either side of the target distance searched
const PARTNER_SEARCH = 16; // metres around the half-turn point searched for the partner

/** The bases' start points and region, and the axis between them. */
function geometry(level, nav) {
  const starts = [0, 1].map((s) => planStart(nav, baseOf(level, s)));
  const region = regionAt(nav, starts[0].x, starts[0].z);
  if (region !== regionAt(nav, starts[1].x, starts[1].z)) throw new Error(`${level.name}: the bases are not in one region`);
  const [a, b] = [baseOf(level, 0), baseOf(level, 1)];
  const len = Math.hypot(b.x - a.x, b.z - a.z);
  return { starts, region, centre: { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 }, ux: (b.x - a.x) / len, uz: (b.z - a.z) / len, baseDist: len };
}

/** Why the ring at p fails the ground checks (see the header), or null when it passes. */
export function groundProblem(level, nav, region, p, r = SMALL_R) {
  let lo = Infinity, hi = -Infinity;
  for (let dz = -r; dz <= r; dz += 1) {
    for (let dx = -r; dx <= r; dx += 1) {
      if (dx * dx + dz * dz > r * r) continue;
      const x = p.x + dx, z = p.z + dz;
      if (speedAt(nav, x, z) <= 0) return `blocked ground at (${x}, ${z})`;
      if (regionAt(nav, x, z) !== region) return `not reachable from the bases at (${x}, ${z})`;
      if (mudAt(nav, x, z) > MUD_MAX) return `mud at (${x}, ${z})`;
      const h = sampleHeight(level, x, z);
      if (h < WATER_LEVEL + DRY) return `water at (${x}, ${z})`;
      const n = sampleNormal(level, x, z);
      if (Math.hypot(n.x, n.z) / n.y > FLAT_SLOPE) return `slope steeper than ${FLAT_SLOPE} at (${x}, ${z})`;
      lo = Math.min(lo, h); hi = Math.max(hi, h);
    }
  }
  if (hi - lo > FLAT_RANGE) return `height varies ${(hi - lo).toFixed(2)} m across the ring`;
  return null;
}

/** The fastest route from `from` to `to`: {metres, seconds}, or null when there is none. */
export function route(nav, from, to) {
  const r = findNavPath(nav, from, to);
  if (!r) return null;
  let metres = 0;
  for (let i = 1; i < r.points.length; i++) metres += Math.hypot(r.points[i].x - r.points[i - 1].x, r.points[i].z - r.points[i - 1].z);
  return { metres, seconds: r.cost };
}

const off = (a, b) => Math.abs(a - b) / Math.max(a, b);

/** The routes of a pair [north, south] from both bases and whether they are fair (see the header). */
export function fairness(nav, starts, pair) {
  const d = [0, 1].map((s) => pair.map((p) => route(nav, starts[s], p)));
  if (d.flat().some((x) => !x)) return { ok: false, d, worst: Infinity };
  const m = d.map((row) => row.map((x) => x.metres));
  const worst = Math.max(off(m[0][0], m[1][1]), off(m[0][1], m[1][0]), off(m[0][0] + m[0][1], m[1][0] + m[1][1]));
  return { ok: worst <= FAIR, d, worst };
}

/** Every problem of a pair of small points on a level: [] when it passes all checks. */
export function checkPair(level, nav, pair) {
  const g = geometry(level, nav);
  const big = level.points[0];
  const problems = [];
  pair.forEach((p, i) => {
    const why = groundProblem(level, nav, g.region, p, p.r ?? SMALL_R);
    if (why) problems.push(`point ${i}: ${why}`);
    if (gap(p, big) <= OUT_OF_RANGE) problems.push(`point ${i}: within gun range of the big point (rings ${gap(p, big).toFixed(0)} m apart, need over ${OUT_OF_RANGE.toFixed(1)})`);
  });
  if (gap(pair[0], pair[1]) <= OUT_OF_RANGE) problems.push(`the small points are within gun range of each other (rings ${gap(pair[0], pair[1]).toFixed(0)} m apart, need over ${OUT_OF_RANGE.toFixed(1)})`);
  const f = fairness(nav, g.starts, pair);
  if (!f.ok) problems.push(`routes not within ${FAIR * 100} % (worst ${(f.worst * 100).toFixed(1)} %)`);
  return problems;
}

/** Picks the pair [north, south] for a level (see the header). */
export function pickPair(level, nav) {
  const g = geometry(level, nav);
  const big = level.points[0];
  if (!big) throw new Error(`${level.name}: no capture site`);
  const near = OUT_OF_RANGE + (big.r ?? SMALL_R) + SMALL_R; // centre metres at least
  const target = Math.min(TARGET_MAX, Math.max(near + 8, TARGET_FRAC * g.baseDist));
  const cands = [];
  for (let iz = 0; iz < nav.nz; iz++) {
    for (let ix = 0; ix < nav.nx; ix++) {
      const x = nav.minX + ix * nav.cell, z = nav.minZ + iz * nav.cell;
      if (z >= big.z) continue; // the north half
      const d = Math.hypot(x - big.x, z - big.z);
      if (Math.abs(d - target) > BAND || d <= near) continue;
      const along = Math.abs((x - big.x) * g.ux + (z - big.z) * g.uz);
      cands.push({ x, z, score: Math.abs(d - target) + along });
    }
  }
  cands.sort((a, b) => a.score - b.score);
  const passes = (p) => !groundProblem(level, nav, g.region, p) && gap({ ...p, r: SMALL_R }, big) > OUT_OF_RANGE;
  for (const n of cands) {
    if (!passes(n)) continue;
    const north = { x: n.x, z: n.z, r: SMALL_R, size: 'small' };
    // The partner: the half-turn point, else the fairest passing cell around it.
    const h = { x: 2 * g.centre.x - n.x, z: 2 * g.centre.z - n.z };
    const tries = [];
    for (let dz = -PARTNER_SEARCH; dz <= PARTNER_SEARCH; dz += nav.cell) {
      for (let dx = -PARTNER_SEARCH; dx <= PARTNER_SEARCH; dx += nav.cell) {
        if (dx * dx + dz * dz <= PARTNER_SEARCH * PARTNER_SEARCH) tries.push({ x: Math.round((h.x + dx) / nav.cell) * nav.cell, z: Math.round((h.z + dz) / nav.cell) * nav.cell, k: Math.hypot(dx, dz) });
      }
    }
    tries.sort((a, b) => a.k - b.k);
    let best = null;
    for (const s of tries.slice(0, 40)) {
      if (s.z <= big.z || !passes(s) || gap({ ...s, r: SMALL_R }, north) <= OUT_OF_RANGE) continue;
      const south = { x: s.x, z: s.z, r: SMALL_R, size: 'small' };
      const f = fairness(nav, g.starts, [north, south]);
      if (f.ok && (!best || f.worst < best.f.worst)) best = { south, f };
      if (best && best.f.worst < FAIR / 5) break;
    }
    if (best) return { pair: [north, best.south], fair: best.f, target };
  }
  throw new Error(`${level.name}: no fair pair of small points found`);
}

function table(name, f) {
  const row = (s) => f.d[s].map((x) => `${x.metres.toFixed(1)} m (${x.seconds.toFixed(1)} s)`).join(', ');
  console.log(`${name}: routes from base 0 (bay) to north, south: ${row(0)}`);
  console.log(`${name}: routes from base 1 (massif) to north, south: ${row(1)}`);
  console.log(`${name}: worst difference ${(f.worst * 100).toFixed(2)} % (limit ${FAIR * 100} %)`);
}

async function main(argv) {
  const check = argv.includes('--check');
  const names = argv.filter((a) => !a.startsWith('--'));
  let failed = false;
  for (const name of names.length ? names : ['island_01', 'island_02', 'island_03']) {
    const level = await loadLevelFromDisk(ROOT, name);
    const nav = buildNavGrid(level);
    const file = path.join(ROOT, 'levels', name, CAPTURE_POINTS);
    if (check) {
      if (level.points.length !== 3) { console.log(`${name}: no ${CAPTURE_POINTS}`); failed = true; continue; }
      const pair = level.points.slice(1);
      const problems = checkPair(level, nav, pair);
      table(name, fairness(nav, geometry(level, nav).starts, pair));
      console.log(problems.length ? `${name}: FAILS\n  ${problems.join('\n  ')}` : `${name}: passes`);
      failed ||= problems.length > 0;
      continue;
    }
    const { pair, fair, target } = pickPair(level, nav);
    console.log(`${name}: big point (${level.points[0].x}, ${level.points[0].z}); target ${target.toFixed(0)} m away; north (${pair[0].x}, ${pair[0].z}), south (${pair[1].x}, ${pair[1].z})`);
    table(name, fair);
    fs.writeFileSync(file, JSON.stringify({ points: pair }, null, 2) + '\n');
    console.log(`${name}: wrote ${path.relative(ROOT, file)}`);
  }
  if (failed) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv.slice(2));
