// Line of sight in 3D (polish task 18): a tank can fire at a target, and so hit it, only when
// the straight line from its muzzle to the target's hull is clear. Pure JavaScript, no DOM; the
// same answer on the page and the server for the same level and positions.
//
// The line runs from the shooter's muzzle (RULES[kind].muzzleForward ahead of its centre
// towards the target, RULES[kind].muzzleHeight above the ground under its centre, as fireShell
// launches a shell) to SIGHT_HEIGHT above the ground under the target's centre (where a hit
// strikes the hull, combat.js HIT_HEIGHT). It is blocked by:
//   - the terrain: sampleHeight every SIGHT_STEP (1 m) along the line, strictly between its
//     ends; the line must stay above the ground at every sample (water does not block);
//   - the blockers (sightBlockers): shapes on the ground with a top height, the line blocked
//     where it passes over the shape lower than its top. From the props: every prop with
//     `blocks` set (rock formations, cliffs, huts, the ruin tower) as its collider circles
//     (propColliders) with top prop.y + PROP_TOP[kind] * scale (the model's height above its
//     origin, measured from the GLB bounds; DEFAULT_TOP for a kind not in the table). Trees
//     do not block (TREES_BLOCK false: they give cover instead, combat.js treeCover, so a
//     fight at the edge of a wood is still possible); setting it true makes the pines block
//     like the rocks. Shapes are circles {x, z, r, top} or boxes {x, z, hw, hd, rot, top}
//     (half-widths along the box's own x and z, turned by rot as propColliders turns a prop);
//   - wrecks (the `wrecks` passed in): a circle of WRECK_R x the kind's body radius with its
//     top WRECK_TOP above the ground under it, so a wreck hides a hull right behind it, not a
//     tank beyond it seen from a muzzle above it.
//   - the base buildings (level.baseSites, polish task 16): each footprint as a box (length
//     along its heading, width across) with its top BASE_HQ height above the highest ground
//     under it, where the view stands the building (level.js baseGroundRange).
//   - placed buildings (the `boxes` passed in, story 09: structures.js sightBoxes): boxes as
//     above, runtime ones, so they stay out of the per-level cache (a level is shared by matches).
// Live tanks never block.
//
// Adding blockers: blockerShapes(level) is the one list every line is tested against:
// level.sightShapes (optional, shapes as above), the base buildings and then the props. Give
// the level more shapes there, or append them in blockerShapes; the grid and the cache below
// take them as they are. A level's shapes are read once, on its first line.
//
// Cost: the shapes are sorted once per level into a grid of BIN metres (cached on the level
// object), so a line tests only the shapes of the bins its bounding box covers; the terrain
// costs one sampleHeight per metre. Combat asks at most a few times a second per tank pair
// (combat.js SIGHT_EVERY).

import { baseGroundRange, propColliders, sampleHeight } from '../world/level.js';
import { RULES, bodyRadiusOf } from './rules.js';

export const TREES_BLOCK = false; // the ruling: trees give cover, they do not block the line
export const SIGHT_STEP = 1; // metres between terrain samples along the line
export const SIGHT_HEIGHT = 1.3; // metres above the ground under the target where the line ends
export const WRECK_TOP = 1.8; // metres above the ground: a wreck's hull top
export const WRECK_R = 0.6; // a wreck blocks a circle of this share of its kind's body radius
export const DEFAULT_TOP = 4; // metres, a blocking prop kind missing from PROP_TOP
const BIN = 16; // metres, the blockers' grid
const TREE_PREFIX = 'pine_';

/**
 * Metres from a model's origin up to its highest point, at scale 1 (assets/models/<kind>.glb,
 * the highest vertex; tests/sight.test.js checks the table against the files).
 */
export const PROP_TOP = {
  cliff_a: 8.52, cliff_b: 5.98, cliff_c: 10.69, cliff_big_a: 13.34, cliff_big_b: 8.89, cliff_corner_a: 8.33, cliff_top_a: 2.4,
  hut_fisher: 4.36, hut_woodcutter: 3.61, ruin_tower: 10.55,
  massif_a: 11.65, massif_b: 10.1, massif_small: 7.75,
  rock_coast_a: 4.58, rock_coast_b: 3.83, rock_tor_a: 8.85, rock_tor_b: 6.46, rock_tor_c: 6.3,
  house_adobe_a: 4, house_adobe_b: 6, house_adobe_ruin: 3, lighthouse: 18, watchtower_ruin: 10, shipwreck: 8, pier_old: 1.9,
  rock_desert_a: 2.6, rock_desert_b: 4.6, palm_a: 9.25, palm_b: 10.75, palm_c: 6.75, // island_04's (#217)
  pine_dense_a: 15, pine_dense_b: 13, pine_dense_c: 16.5, pine_tall_a: 17, pine_tall_b: 18, pine_tall_c: 15.5,
};

/**
 * Every shape that blocks a line on this level (see the header): [{x, z, r, top}] circles and
 * [{x, z, hw, hd, rot, top}] boxes. The one list to extend with more structures.
 */
export function blockerShapes(level) {
  const out = [...(level.sightShapes ?? [])];
  for (const b of level.baseSites ?? []) {
    // The box's local x is the building's length along its heading (rot turns the other way, as for a prop).
    out.push({ x: b.x, z: b.z, hw: b.length / 2, hd: b.width / 2, rot: -b.heading, top: baseGroundRange(level, b)[1] + b.height });
  }
  for (const p of level.props) {
    if (!p.blocks || (!TREES_BLOCK && p.kind.startsWith(TREE_PREFIX))) continue;
    const top = (p.y ?? 0) + (PROP_TOP[p.kind] ?? DEFAULT_TOP) * (p.scale ?? 1);
    for (const c of propColliders(p)) out.push({ x: c.x, z: c.z, r: c.r, top });
  }
  return out;
}

// The blockers of each level in a grid of BIN cells, built on first use.
const grids = new WeakMap();

/** The level's blockers sorted into a grid: {shapes, minX, minZ, nx, nz, bins (arrays of indices), stamp, mark}. */
export function sightBlockers(level) {
  let g = grids.get(level);
  if (g) return g;
  const shapes = blockerShapes(level);
  const nx = Math.ceil(level.width / BIN) + 1, nz = Math.ceil(level.depth / BIN) + 1;
  const bins = Array.from({ length: nx * nz }, () => []);
  shapes.forEach((s, k) => {
    const e = s.r ?? Math.hypot(s.hw, s.hd);
    const i0 = clamp(Math.floor((s.x - e - level.minX) / BIN), nx), i1 = clamp(Math.floor((s.x + e - level.minX) / BIN), nx);
    const j0 = clamp(Math.floor((s.z - e - level.minZ) / BIN), nz), j1 = clamp(Math.floor((s.z + e - level.minZ) / BIN), nz);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) bins[j * nx + i].push(k);
  });
  g = { shapes, minX: level.minX, minZ: level.minZ, nx, nz, bins, stamp: 0, mark: new Uint32Array(shapes.length) };
  grids.set(level, g);
  return g;
}

function clamp(i, n) {
  return Math.max(0, Math.min(n - 1, i));
}

/**
 * True when the straight line from `a` to `b` ({x, y, z}, metres) is clear of the terrain, the
 * level's blockers and the `wrecks` ({x, z, kind}) (see the header).
 */
export function lineClear(level, a, b, wrecks = [], boxes = []) {
  const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
  const len = Math.hypot(dx, dz);
  // The terrain, every SIGHT_STEP strictly between the ends.
  const n = Math.ceil(len / SIGHT_STEP);
  for (let i = 1; i < n; i++) {
    const t = i / n;
    if (a.y + dy * t <= sampleHeight(level, a.x + dx * t, a.z + dz * t)) return false;
  }
  for (const w of wrecks) {
    const top = sampleHeight(level, w.x, w.z) + WRECK_TOP;
    if (blocks(a, dx, dy, dz, { x: w.x, z: w.z, r: WRECK_R * bodyRadiusOf(w.kind), top })) return false;
  }
  for (const s of boxes) if (blocks(a, dx, dy, dz, s)) return false;
  // The blockers in the bins under the line's bounding box, each tested once.
  const g = sightBlockers(level);
  if (!g.shapes.length) return true;
  if (++g.stamp === 0xffffffff) { g.mark.fill(0); g.stamp = 1; }
  const i0 = clamp(Math.floor((Math.min(a.x, b.x) - g.minX) / BIN), g.nx), i1 = clamp(Math.floor((Math.max(a.x, b.x) - g.minX) / BIN), g.nx);
  const j0 = clamp(Math.floor((Math.min(a.z, b.z) - g.minZ) / BIN), g.nz), j1 = clamp(Math.floor((Math.max(a.z, b.z) - g.minZ) / BIN), g.nz);
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    for (const k of g.bins[j * g.nx + i]) {
      if (g.mark[k] === g.stamp) continue;
      g.mark[k] = g.stamp;
      if (blocks(a, dx, dy, dz, g.shapes[k])) return false;
    }
  }
  return true;
}

/**
 * True when the line a + (dx, dy, dz) * t, t in [0, 1], passes over shape `s` lower than its
 * top: the part of the line inside the shape's footprint (on the ground plane) dips below it.
 */
function blocks(a, dx, dy, dz, s) {
  let t0, t1;
  if (s.r !== undefined) {
    // Circle: |a + d t - c|^2 <= r^2 on the ground plane.
    const fx = a.x - s.x, fz = a.z - s.z;
    const qa = dx * dx + dz * dz, qb = 2 * (fx * dx + fz * dz), qc = fx * fx + fz * fz - s.r * s.r;
    if (qa === 0) { if (qc > 0) return false; t0 = 0; t1 = 1; } else {
      const disc = qb * qb - 4 * qa * qc;
      if (disc < 0) return false;
      const r = Math.sqrt(disc);
      t0 = (-qb - r) / (2 * qa); t1 = (-qb + r) / (2 * qa);
    }
  } else {
    // Box: into its own frame (local x along (cos rot, -sin rot), local z along (sin rot, cos rot)), then slabs.
    const c = Math.cos(s.rot ?? 0), sn = Math.sin(s.rot ?? 0);
    const px = a.x - s.x, pz = a.z - s.z;
    const lx = c * px - sn * pz, lz = sn * px + c * pz, ldx = c * dx - sn * dz, ldz = sn * dx + c * dz;
    t0 = -Infinity; t1 = Infinity;
    for (const [p, d, h] of [[lx, ldx, s.hw], [lz, ldz, s.hd]]) {
      if (Math.abs(d) < 1e-12) { if (Math.abs(p) > h) return false; continue; }
      let u = (-h - p) / d, v = (h - p) / d;
      if (u > v) [u, v] = [v, u];
      t0 = Math.max(t0, u); t1 = Math.min(t1, v);
    }
    if (t0 > t1) return false;
  }
  t0 = Math.max(0, t0); t1 = Math.min(1, t1);
  if (t0 > t1) return false;
  // The line is straight: its lowest point over the footprint is at one end of that stretch.
  return Math.min(a.y + dy * t0, a.y + dy * t1) < s.top;
}

/** The muzzle of `shooter` turned towards (x, z): {x, y, z} (see the header). */
export function muzzleTowards(level, shooter, x, z) {
  const rule = RULES[shooter.kind];
  const a = Math.atan2(z - shooter.z, x - shooter.x);
  return {
    x: shooter.x + Math.cos(a) * rule.muzzleForward,
    y: sampleHeight(level, shooter.x, shooter.z) + rule.muzzleHeight,
    z: shooter.z + Math.sin(a) * rule.muzzleForward,
  };
}

/**
 * True when `shooter` ({x, z, kind}) can see `target` ({x, z}) on `level`, with `wrecks` in
 * the way (see the header). Pure: the same answer for the same positions.
 */
export function canSee(level, shooter, target, wrecks = [], boxes = []) {
  const to = { x: target.x, y: sampleHeight(level, target.x, target.z) + SIGHT_HEIGHT, z: target.z };
  return lineClear(level, muzzleTowards(level, shooter, target.x, target.z), to, wrecks, boxes);
}

const HQ_AIM_PUSH = 0.3; // metres a shell at an HQ aims outside its footprint

/**
 * Where shells from (x, z) at the HQ `hq` ({x, z, heading, length, width}) aim: the footprint
 * point nearest (x, z), pushed HQ_AIM_PUSH outward, so the HQ's own box does not block its own line.
 */
export function baseAimPoint(hq, x, z) {
  const c = Math.cos(hq.heading), s = Math.sin(hq.heading), dx = x - hq.x, dz = z - hq.z;
  const u = dx * c + dz * s, v = -dx * s + dz * c;
  const nu = Math.max(-hq.length / 2, Math.min(hq.length / 2, u)), nv = Math.max(-hq.width / 2, Math.min(hq.width / 2, v));
  let ou = u - nu, ov = v - nv;
  const n = Math.hypot(ou, ov);
  if (n > 0) { ou /= n; ov /= n; } else { ou = 1; ov = 0; } // inside the footprint: out of its front
  const pu = nu + ou * HQ_AIM_PUSH, pv = nv + ov * HQ_AIM_PUSH;
  return { x: hq.x + pu * c - pv * s, z: hq.z + pu * s + pv * c };
}

/** True when `shooter` can see the HQ or placed building `hq` at its aim point (baseAimPoint); terrain, rocks, wrecks and other buildings still block. */
export function canSeeBase(level, shooter, hq, wrecks = [], boxes = []) {
  const p = baseAimPoint(hq, shooter.x, shooter.z);
  const to = { x: p.x, y: sampleHeight(level, p.x, p.z) + SIGHT_HEIGHT, z: p.z };
  return lineClear(level, muzzleTowards(level, shooter, p.x, p.z), to, wrecks, boxes);
}
