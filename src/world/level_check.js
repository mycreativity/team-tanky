// The level check: the rules a level must meet to be playable, proved on its navigation
// grid. Every level has a test that runs it and expects no broken rule.
//
// checkLevel(level, nav) returns the names of the broken rules, in this order:
//   bases       each base's start area (every cell centre within startRadius of the base) is
//               drivable, lies inside the grid, and no blocking prop reaches into it
//               (prop centre closer than startRadius + prop radius);
//   connected   the two bases lie in one drivable region;
//   two-routes  after blocking every cell within CORRIDOR (6 m) of the fastest base-to-base
//               route, except cells in either start area, a route between the bases remains;
//   fair        the travel times from each base to the drivable point nearest the midpoint of
//               the two bases differ by at most a factor FAIR (1.25);
//   bay         water deeper than BAY_DEPTH (3 m; ground below -3 m) within SITE_RADIUS (40 m)
//               of the bay base, for the later harbour;
//   massif      ground at least MASSIF_RISE (8 m) above the massif base within SITE_RADIUS of
//               it, for the later fort;
//   water-depth every inland body of water (navgrid.js waterBodies: one that does not reach
//               the sea) has its lowest ground at least DEPTH_MARGIN (0.1 m) away from
//               DEEP_WATER (-0.25 m), above it (a shallow pool, drivable) or below it (a
//               stream or gorge, blocked whole). So no small edit of the height, by hand or
//               by a noise pass, silently opens a stream or closes a pool. waterReport lists
//               the bodies with their lowest ground and which ones are too close.
// Routes start at the base itself, or at the nearest drivable cell within its start area when
// the base's own cell is blocked. two-routes and fair are only judged when the bases are
// connected; otherwise `connected` already says what is wrong and those two have no meaning.
// The check never changes `nav` (two-routes works on a copy).

import { DEEP_WATER, forEachCellInCircle, nearestDrivable, regionAt, relabelRegions, speedAt, waterBodies } from './navgrid.js';
import { findNavPath } from '../sim/navpath.js';
import { sampleHeight } from './level.js';

export const CORRIDOR = 6; // metres either side of the fastest route
export const FAIR = 1.25; // largest ratio of the two travel times to the middle
export const BAY_DEPTH = 3; // metres of water next to the bay base
export const MASSIF_RISE = 8; // metres of rise next to the massif base
export const SITE_RADIUS = 40; // metres around a base for the bay and massif rules
export const DEPTH_MARGIN = 0.1; // metres an inland body's lowest ground keeps from DEEP_WATER

/** Names of the broken rules (see the header); empty when the level is playable. */
export function checkLevel(level, nav) {
  const broken = [];
  const [a, b] = level.bases;
  if (!startAreaClear(level, nav, a) || !startAreaClear(level, nav, b)) broken.push('bases');

  const sa = startOf(nav, a), sb = startOf(nav, b);
  const route = sa && sb && regionAt(nav, sa.x, sa.z) === regionAt(nav, sb.x, sb.z) ? findNavPath(nav, sa, sb) : null;
  if (!route) {
    broken.push('connected');
  } else {
    if (!secondRouteRemains(level, nav, route, sa, sb)) broken.push('two-routes');
    if (!fair(level, nav, sa, sb)) broken.push('fair');
  }

  const bay = level.bases.find((x) => x.kind === 'bay'), massif = level.bases.find((x) => x.kind === 'massif');
  if (!bay || !anyHeightWithin(level, bay, (h) => h < -BAY_DEPTH)) broken.push('bay');
  if (!massif) broken.push('massif');
  else {
    const floor = sampleHeight(level, massif.x, massif.z) + MASSIF_RISE;
    if (!anyHeightWithin(level, massif, (h) => h >= floor)) broken.push('massif');
  }
  if (waterReport(level).some((b) => b.tooClose)) broken.push('water-depth');
  return broken;
}

/**
 * The inland bodies of water (those that do not reach the sea), largest first:
 * [{cells (count), minGround, deep, muddy, x0, z0, x1, z1, tooClose}], tooClose when the
 * lowest ground lies within DEPTH_MARGIN of DEEP_WATER (the water-depth rule).
 */
export function waterReport(level, margin = DEPTH_MARGIN) {
  return waterBodies(level)
    .filter((b) => !b.sea)
    .map((b) => ({
      cells: b.cells.length, minGround: b.minGround, deep: b.deep, muddy: b.muddy,
      x0: b.x0, z0: b.z0, x1: b.x1, z1: b.z1, tooClose: Math.abs(b.minGround - DEEP_WATER) < margin,
    }))
    .sort((p, q) => q.cells - p.cells);
}

function startAreaClear(level, nav, base) {
  const r = base.startRadius;
  const maxX = nav.minX + (nav.nx - 1) * nav.cell, maxZ = nav.minZ + (nav.nz - 1) * nav.cell;
  if (base.x - r < nav.minX || base.z - r < nav.minZ || base.x + r > maxX || base.z + r > maxZ) return false;
  if (!forEachCellInCircle(nav, base.x, base.z, r, (o) => nav.speed[o] > 0)) return false;
  return level.props.every((p) => !p.blocks || Math.hypot(p.x - base.x, p.z - base.z) >= r + p.radius);
}

function startOf(nav, base) {
  return speedAt(nav, base.x, base.z) > 0 ? { x: base.x, z: base.z } : nearestDrivable(nav, base.x, base.z, base.startRadius);
}

function secondRouteRemains(level, nav, route, sa, sb) {
  const copy = { ...nav, speed: nav.speed.slice(), region: nav.region.slice() };
  const { minX, minZ, cell, nx, nz, speed } = copy;
  const inStart = (x, z) => level.bases.some((s) => Math.hypot(x - s.x, z - s.z) <= s.startRadius);
  const pts = route.points;
  for (let k = 1; k < pts.length; k++) {
    const p = pts[k - 1], q = pts[k];
    const ix0 = Math.max(0, Math.ceil((Math.min(p.x, q.x) - CORRIDOR - minX) / cell));
    const ix1 = Math.min(nx - 1, Math.floor((Math.max(p.x, q.x) + CORRIDOR - minX) / cell));
    const iz0 = Math.max(0, Math.ceil((Math.min(p.z, q.z) - CORRIDOR - minZ) / cell));
    const iz1 = Math.min(nz - 1, Math.floor((Math.max(p.z, q.z) + CORRIDOR - minZ) / cell));
    for (let iz = iz0; iz <= iz1; iz++) for (let ix = ix0; ix <= ix1; ix++) {
      const x = minX + ix * cell, z = minZ + iz * cell;
      if (distanceToSegment(x, z, p, q) <= CORRIDOR && !inStart(x, z)) speed[iz * nx + ix] = 0;
    }
  }
  relabelRegions(copy);
  const r = regionAt(copy, sa.x, sa.z);
  return r > 0 && r === regionAt(copy, sb.x, sb.z);
}

function distanceToSegment(x, z, p, q) {
  const dx = q.x - p.x, dz = q.z - p.z, l2 = dx * dx + dz * dz;
  const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - p.x) * dx + (z - p.z) * dz) / l2)) : 0;
  return Math.hypot(x - p.x - t * dx, z - p.z - t * dz);
}

function fair(level, nav, sa, sb) {
  const [a, b] = level.bases;
  const region = regionAt(nav, sa.x, sa.z);
  const middle = nearestDrivable(nav, (a.x + b.x) / 2, (a.z + b.z) / 2, Math.hypot(level.width, level.depth), region);
  if (!middle) return false;
  const ta = findNavPath(nav, sa, middle), tb = findNavPath(nav, sb, middle);
  if (!ta || !tb) return false;
  const lo = Math.min(ta.cost, tb.cost), hi = Math.max(ta.cost, tb.cost);
  return hi <= FAIR * lo;
}

/** True when some height node within SITE_RADIUS of the base passes `test`. */
function anyHeightWithin(level, base, test) {
  const h = level.height, r = SITE_RADIUS;
  const i0 = Math.max(0, Math.ceil((base.x - r - level.minX) / h.cell)), i1 = Math.min(h.nx - 1, Math.floor((base.x + r - level.minX) / h.cell));
  const j0 = Math.max(0, Math.ceil((base.z - r - level.minZ) / h.cell)), j1 = Math.min(h.nz - 1, Math.floor((base.z + r - level.minZ) / h.cell));
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const x = level.minX + i * h.cell, z = level.minZ + j * h.cell;
    if (Math.hypot(x - base.x, z - base.z) <= r && test(h.data[j * h.nx + i])) return true;
  }
  return false;
}
