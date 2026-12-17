#!/usr/bin/env node
// Picks where each side's base building (base_hq, level.js BASE_HQ: 12 m deep, 16 m wide) stands
// on a level and writes levels/<name>/base_sites.json (polish task 16). The exported level files
// are never touched. The game loads the file with the level (src/world/level.js), draws the
// building (src/render/base_view.js) and blocks its footprint for driving (navgrid.js); the owner
// may move a base by editing the JSON, and `--check` re-runs the checks on the file as it stands.
//
//   node tools/base_sites.mjs [--check] [level ...]     default: island_01 island_02 island_03
//
// A base passes when:
//   - ground: everywhere under its footprint plus MARGIN metres round it (samples every 1 m) the
//     ground is drivable on the grid without bases (no blocked cell: no tree, rock formation,
//     cliff or deep water near), in the start point's region, dry land (WATER_LEVEL + DRY) with at
//     most a trace of mud (MUD_MAX); under the footprint no slope is steeper than FLAT_SLOPE and
//     the height varies at most FLAT_RANGE metres (the model's plinth reaches FOOT_DROP below its
//     floor; the view stands it on the highest ground under it). Props that do not block (bushes,
//     loose boulders, tufts) may stand there: level.js leaves out those under a base;
//   - start: the level's base point (the start point, planStart's source) stays MARGIN +
//     TANK_RADIUS metres off the footprint, and every tank of the start block (createMatch, on the
//     grid with both bases) stands MARGIN metres clear of it with its body (RULES bodyRadius), in
//     the same place as without the bases (the buildings move no start slot);
//   - routes: on the grid with both bases, there is a route from each side's start point to the
//     other side's start point.
// Search: per side, round the start point, every 2 m, from BEHIND metres back (away from the
// island centre, the midpoint of the bases) to AHEAD metres forward and up to SIDEWAYS metres to
// either side, within REACH metres; the passing spot with the lowest distance + LEAN * (metres
// forward) wins, so behind before beside, and never towards the enemy past AHEAD. (Behind every
// start point of the three islands lies the sea, a cliff or a wood, so most bases stand beside
// their start block.) The heading faces the island centre (atan2(dz, dx) from the building to
// the centre), so the apron and the doors look towards the fight. On a point-symmetric level (TWINNED:
// island_03) side 0's spot passes only when its twin (turned half round the island centre) passes for side 1,
// side 1 takes that twin, and the check refuses sites that are not twins: neither side gets the better ground.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadLevelFromDisk } from '../server/level_fs.js';
import { buildNavGrid, regionAt, speedAt, mudAt, TANK_RADIUS, WATER_LEVEL } from '../src/world/navgrid.js';
import { sampleHeight, sampleNormal, baseDistance, baseGroundRange as groundRange, BASE_HQ, BASE_SITES } from '../src/world/level.js';
import { findNavPath } from '../src/sim/navpath.js';
import { planStart } from '../src/sim/drive.js';
import { baseOf, createMatch, islandCentre } from '../src/sim/match.js';
import { RULES } from '../src/sim/rules.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const MARGIN = 3; // metres of open ground round the footprint
const DRY = 0.2; // metres above the water level
const MUD_MAX = 64; // mud weight (0-255) at most
const FLAT_SLOPE = 0.25; // steepest slope (rise over run) under the footprint
export const FLAT_RANGE = 1.0; // metres of height difference under the footprint at most
export const FOOT_DROP = 1.2; // metres the model's plinth reaches below its floor (power_buildings.py)
// Levels built point-symmetric about the island centre (build.py): their two sites must be twins (twinSite).
export const TWINNED = ['island_03'];
const BEHIND = 70, AHEAD = 4, SIDEWAYS = 60, REACH = 70, LEAN = 0.5, STEP = 2;

export { groundRange };

/** A base site at (x, z) facing the island centre, with the building's size. */
export function siteAt(level, side, x, z) {
  const c = islandCentre(level);
  const heading = Math.round(Math.atan2(c.z - z, c.x - x) * 1e4) / 1e4;
  return { side, x, z, heading, ...BASE_HQ };
}

/** Calls fn(x, z) every 1 m over the footprint of `b` grown by `grow` metres; stops at the first truthy result and returns it. */
function overFootprint(b, grow, fn) {
  const c = Math.cos(b.heading), s = Math.sin(b.heading);
  const hu = b.length / 2 + grow, hv = b.width / 2 + grow;
  for (let u = -hu; u <= hu + 1e-9; u += Math.min(1, hu)) {
    for (let v = -hv; v <= hv + 1e-9; v += Math.min(1, hv)) {
      const r = fn(b.x + u * c - v * s, b.z + u * s + v * c);
      if (r) return r;
    }
  }
  return null;
}

/** Why the ground at site `b` fails (see the header), or null. `nav0` is the grid without bases. */
export function groundProblem(level, nav0, region, b) {
  const at = (x, z) => `(${x.toFixed(1)}, ${z.toFixed(1)})`;
  const why = overFootprint(b, MARGIN, (x, z) => {
    if (speedAt(nav0, x, z) <= 0) return `blocked ground at ${at(x, z)}`;
    if (regionAt(nav0, x, z) !== region) return `not reachable from the start point at ${at(x, z)}`;
    if (mudAt(nav0, x, z) > MUD_MAX) return `mud at ${at(x, z)}`;
    if (sampleHeight(level, x, z) < WATER_LEVEL + DRY) return `water at ${at(x, z)}`;
    return null;
  }) ?? overFootprint(b, 0, (x, z) => {
    const n = sampleNormal(level, x, z);
    return Math.hypot(n.x, n.z) / n.y > FLAT_SLOPE ? `slope steeper than ${FLAT_SLOPE} at ${at(x, z)}` : null;
  });
  if (why) return why;
  const [lo, hi] = groundRange(level, b);
  if (hi - lo > FLAT_RANGE) return `height varies ${(hi - lo).toFixed(2)} m under the footprint (at most ${FLAT_RANGE})`;
  return null;
}

/** The level with these base sites (the level object shared, only baseSites replaced). */
const withSites = (level, sites) => ({ ...level, baseSites: sites });

/** Every problem of a level's base sites [side 0's, side 1's]: [] when both pass all checks. */
export function checkSites(level, sites) {
  const problems = [];
  const bare = withSites(level, []);
  const nav0 = buildNavGrid(bare);
  for (const b of sites) {
    const start = baseOf(level, b.side);
    const from = planStart(nav0, start);
    const region = from ? regionAt(nav0, from.x, from.z) : 0;
    const why = groundProblem(level, nav0, region, b);
    if (why) problems.push(`base ${b.side}: ${why}`);
    const d = baseDistance(b, start.x, start.z);
    if (d < MARGIN + TANK_RADIUS) problems.push(`base ${b.side}: the start point is ${d.toFixed(1)} m from the footprint (need ${MARGIN + TANK_RADIUS})`);
  }
  problems.push(...startProblems(level, sites), ...routeProblems(level, sites));
  if (TWINNED.includes(level.name) && sites.length === 2) {
    const [a, b] = sites, t = twinSite(level, a);
    if (Math.hypot(t.x - b.x, t.z - b.z) > 0.01 || Math.abs(Math.sin(t.heading - b.heading)) > 1e-3) problems.push(`base 1 at (${b.x}, ${b.z}) is not the twin of base 0 (${t.x}, ${t.z}): the level is point-symmetric`);
  }
  return problems;
}

/** Start-block problems: a tank too close to a footprint, or moved by the buildings. */
export function startProblems(level, sites) {
  const problems = [];
  const own = RULES.duelStart;
  RULES.duelStart = { light: 2, heavy: 0 }; // the default start has no tanks, so check the block of two lights as before
  try { return startProblemsOf(level, sites, problems); } finally { RULES.duelStart = own; }
}

function startProblemsOf(level, sites, problems) {
  const before = createMatch(withSites(level, []), buildNavGrid(withSites(level, [])), { mode: 'duel', opening: false, seed: 1 }).tanks;
  let after;
  try {
    const l = withSites(level, sites);
    after = createMatch(l, buildNavGrid(l), { mode: 'duel', opening: false, seed: 1 }).tanks;
  } catch (err) {
    return [`the start block does not fit: ${err.message}`];
  }
  after.forEach((t, i) => {
    for (const b of sites) {
      const d = baseDistance(b, t.x, t.z) - RULES[t.kind].bodyRadius;
      if (d < MARGIN) problems.push(`start tank ${t.id} (side ${t.side}) is ${d.toFixed(1)} m from base ${b.side} (need ${MARGIN})`);
    }
    const o = before[i];
    if (!o || Math.hypot(o.x - t.x, o.z - t.z) > 1e-6) problems.push(`start tank ${t.id} moves with the bases`);
  });
  return problems;
}

/** Route problems on the grid with the bases (see the header). */
export function routeProblems(level, sites) {
  const l = withSites(level, sites);
  const nav = buildNavGrid(l);
  const starts = [0, 1].map((s) => planStart(nav, baseOf(l, s)));
  const problems = [];
  starts.forEach((from, s) => {
    if (!from) { problems.push(`side ${s}: no start point on the grid`); return; }
    const goals = [{ ...starts[1 - s], name: `the other start point` }];
    for (const g of goals) {
      if (g.x === undefined || !findNavPath(nav, from, { x: g.x, z: g.z })) problems.push(`side ${s}: no route to ${g.name}`);
    }
  });
  return problems;
}

/** The site of the other side turned half round the island centre: (x, z) mirrored through it, facing it. */
export function twinSite(level, b) {
  const c = islandCentre(level);
  return siteAt(level, 1 - b.side, 2 * c.x - b.x, 2 * c.z - b.z);
}

/**
 * Picks a site for `side` (see the header). With `twin`, a spot passes only when its twin (twinSite) passes
 * for the other side too, so the two bases are a half turn of each other (island_03: neither side gets the
 * better ground; returns side 0's site, the caller takes its twin).
 */
export function pickSite(level, side, twin = false) {
  const nav0 = buildNavGrid(withSites(level, []));
  const start = baseOf(level, side);
  const from = planStart(nav0, start);
  const region = from ? regionAt(nav0, from.x, from.z) : 0;
  const c = islandCentre(level);
  const len = Math.hypot(c.x - start.x, c.z - start.z);
  const ux = (c.x - start.x) / len, uz = (c.z - start.z) / len;
  const cands = [];
  for (let a = -BEHIND; a <= AHEAD; a += STEP) {
    for (let o = -SIDEWAYS; o <= SIDEWAYS; o += STEP) {
      if (Math.hypot(a, o) > REACH) continue;
      cands.push({ x: Math.round(start.x + ux * a - uz * o), z: Math.round(start.z + uz * a + ux * o), score: Math.hypot(a, o) + LEAN * a });
    }
  }
  cands.sort((a, b) => a.score - b.score || a.x - b.x || a.z - b.z);
  for (const p of cands) {
    const b = siteAt(level, side, p.x, p.z);
    if (baseDistance(b, start.x, start.z) < MARGIN + TANK_RADIUS) continue;
    if (groundProblem(level, nav0, region, b)) continue;
    if (startProblems(level, [b]).length) continue;
    if (twin && checkSites(level, [b, twinSite(level, b)]).length) continue;
    return b;
  }
  throw new Error(`${level.name}: no spot for side ${side}'s base`);
}

const file = (name) => path.join(ROOT, 'levels', name, BASE_SITES);
const json = (sites) => JSON.stringify({ bases: sites.map(({ side, x, z, heading }) => ({ side, x, z, heading })) }, null, 2) + '\n';

async function main(argv) {
  const check = argv.includes('--check');
  const names = argv.filter((a) => !a.startsWith('--'));
  let failed = false;
  for (const name of names.length ? names : ['island_01', 'island_02', 'island_03']) {
    const level = await loadLevelFromDisk(ROOT, name);
    let sites = level.baseSites;
    if (check) {
      if (sites.length !== 2) { console.log(`${name}: no ${BASE_SITES}`); failed = true; continue; }
    } else {
      if (TWINNED.includes(name)) {
        const a = pickSite(level, 0, true);
        sites = [a, twinSite(level, a)];
      } else sites = [pickSite(level, 0), pickSite(level, 1)];
    }
    const problems = checkSites(level, sites);
    for (const b of sites) {
      const s = baseOf(level, b.side), [lo, hi] = groundRange(level, b);
      console.log(`${name}: base ${b.side} (${s.kind}) at (${b.x}, ${b.z}) heading ${b.heading}, ${Math.hypot(b.x - s.x, b.z - s.z).toFixed(1)} m from the start point, ground ${lo.toFixed(2)}..${hi.toFixed(2)} m`);
    }
    if (problems.length) { console.log(`${name}: FAILS\n  ${problems.join('\n  ')}`); failed = true; continue; }
    console.log(`${name}: passes`);
    if (!check) {
      fs.writeFileSync(file(name), json(sites));
      console.log(`${name}: wrote ${path.relative(ROOT, file(name))}`);
    }
  }
  if (failed) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv.slice(2));
