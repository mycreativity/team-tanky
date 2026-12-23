// Destructible trees (issue #33): the Bison knocks over single and sparse pines on its way, a falling pine can take
// the next one in its fall line with it, and a missed shell can fell a pine. Pure JavaScript (no DOM, no Three.js),
// part of the match (src/sim/match.js); no randomness: every choice is by distance, then by the prop's level order.
//
// "Pine" below is any tree kind (level.js isTreeKind: the pines and island_04's palms, one set of rules).
//
// Fellable: a blocking pine with fewer than RULES.trees.denseCount other pines of the level within
// RULES.trees.denseRadius metres of it. Counted on the level as built (static, cached per level and the two numbers),
// so Bison felling never thins a wood into a shortcut: a dense wood stays blocked to felling, also after felling round
// its edge. That rule is for felling only: blasts (issue #77, destruction.js) may break through a dense wood and open it
// (owner decision on #77); its broken trees reopen their cells like any other down tree.
//
// The router's layer (nav.fellTree, Int32Array per nav cell): a cell blocked only by fellable pines that are not down
// yet (no other prop, no building, no base, ground drivable without the props, not water) holds the level index + 1 of
// the first such pine covering it (the obstacle circle r + TANK_RADIUS, as navgrid.js applyObstacles blocks), else 0.
// A kind with `fells` (kinds.js: the Bison) routes through these cells (navpath.js) at the ground's own speed
// (nav.bare) plus RULES.trees.fellCost + fallTime seconds each time it enters another tree's cells, so it goes round
// unless the detour is longer. Regions for such a kind: navgrid.js fellRegions (the fellable cells counted drivable).
// A wreck on a fellable cell is not seen by the layer: the Bison fells the tree, then plans round the wreck.
//
// Felling (fellAt, from drive.js when the Bison's next step would enter a fellable cell on its way): every pine
// covering that cell that is still standing starts to fall at the match time along the tank's heading; the tank is
// held (tank.felling = the id of the covering pine that is down last) until it is down. A pine already falling (a
// chain) is just waited for.
//
// One tree model (issue #77, src/sim/destruction.js): every fall below is also written there as the tree's state
// 'fallen' (with its plan), and a pine that is not standing there (blast-felled or shattered) is not felled again.
//
// A fall: match.felled gets {id, t, dx, dz} (start time, unit direction), match.fallen its id, and the event
// {type: 'felled', id, t, dx, dz, x, z}. From then on it gives no cover (combat.js amongTrees) and blocks no sight
// (it never did: sight.js TREES_BLOCK). Its cells reopen RULES.trees.fallTime seconds later (stepTrees, at the start of
// the step): structures.js fellTrees (nav.felled, freeCells from nav.bare, this layer, the wrecks, the salvage grid
// and the regions), and the tanks waiting for it drive on.
//
// Chain: a falling pine knocks over the nearest fellable standing pine whose centre lies ahead along its fall line,
// at most RULES.trees.chainLength metres along it and CHAIN_WIDTH plus its trunk radius across; that one falls the same
// way, starting fallTime x along / chainLength later, and may take the next, RULES.trees.chainMax pines at most in all.
//
// Shells (fellNear, from combat.js on a miss on land): every fellable standing pine whose trunk edge lies within
// RULES.trees.shellFell metres of where the shell lands falls, away from the impact (along the shell's flight when it
// lands on the trunk's centre), nearest first, each with its chain. Only a shell a unit's own gun fired does this
// (shellFells, owner on #175): a cannon (kinds.js gun 'cannon': Jackal, Bison, Lynx) while RULES.trees.cannonShells is 1,
// the Beetle's mortar while RULES.trees.mortarShells is 1; never the Buggy's machine gun, the Scorpion's rockets, a turret or
// the HQ's launcher.

import { RULES } from './rules.js';
import { KINDS } from './kinds.js';
import { TANK_RADIUS, cellsOnce, forEachCellInCircle } from '../world/navgrid.js';
import { baseDistance, isTreeKind } from '../world/level.js';
import { CIRCLE_BIN, binKey, circleBins, circlesNear, fellTrees } from './structures.js';
import { initDestruction, recordFall, treeStanding } from './destruction.js'; // it imports this module back: safe, both only use the other inside functions

export const CHAIN_WIDTH = 1.5; // metres across the fall line (plus the next trunk's radius) a chain reaches
const EPS = 1e-6; // seconds: a fall is down once the clock reaches its end this close

const isPine = (p) => p.blocks && isTreeKind(p.kind);

const fellableCache = new WeakMap(); // level.props -> {count, radius, ids: Set}

/** The ids of the level's fellable pines (see the header), for the current RULES.trees numbers. */
export function fellableIds(level) {
  const { denseCount, denseRadius } = RULES.trees;
  let c = fellableCache.get(level.props);
  if (c && c.count === denseCount && c.radius === denseRadius) return c.ids;
  const ids = new Set();
  if (denseCount > 0) {
    for (const p of level.props) {
      if (!isPine(p)) continue;
      let n = 0;
      for (const q of circlesNear(level, p.x, p.z, denseRadius)) {
        if (q.p !== p && isPine(q.p) && Math.hypot(q.p.x - p.x, q.p.z - p.z) <= denseRadius) n++;
      }
      if (n < denseCount) ids.add(p.id);
    }
  }
  c = { count: denseCount, radius: denseRadius, ids };
  fellableCache.set(level.props, c);
  return ids;
}

/** Whether pine `p` of the level can be felled (see the header). */
export const isFellable = (level, p) => isPine(p) && fellableIds(level).has(p.id);

/** The value of nav.fellTree for cell `o` (see the header), from the props, nav.felled and the standing `structures`. */
function cellKey(nav, level, o, structures) {
  if (!(nav.bare?.[o] > 0) || nav.dry?.[o] > 0 || nav.baseSpeed[o] > 0) return 0;
  const cx = nav.minX + (o % nav.nx) * nav.cell, cz = nav.minZ + Math.floor(o / nav.nx) * nav.cell;
  let key = 0;
  const { bins } = circleBins(level), r = TANK_RADIUS, felled = nav.felled;
  // A plain loop over the bins round the cell (no set or callback per cell, #92); a circle seen twice changes nothing.
  for (let a = Math.floor((cx - r) / CIRCLE_BIN); a <= Math.floor((cx + r) / CIRCLE_BIN); a++) {
    for (let b = Math.floor((cz - r) / CIRCLE_BIN); b <= Math.floor((cz + r) / CIRCLE_BIN); b++) {
      const bin = bins.get(binKey(a, b));
      if (bin) for (let q = 0; q < bin.length; q++) {
        const c = bin[q];
        if (!c.p.blocks) continue;
        const dx = cx - c.x, dz = cz - c.z, rr = c.r + TANK_RADIUS;
        if (dx * dx + dz * dz > rr * rr) continue; // the test forEachCellInCircle blocks with (navgrid.js), exactly; no Math.hypot cost
        if (felled?.has(c.p.id)) continue; // down: blocks nothing
        if (!isFellable(level, c.p)) return 0; // a rock, a hut or a pine of a wood: not a way through
        if (key === 0 || c.i + 1 < key) key = c.i + 1;
      }
    }
  }
  if (key === 0) return 0;
  for (const s of structures ?? []) if (baseDistance(s, cx, cz) <= TANK_RADIUS) return 0;
  return key;
}

/** Fills nav.fellTree for the whole grid (see the header). Call relabelRegions after (the felling kinds' regions). */
export function markFellable(nav, level, structures = []) {
  nav.fellTree = new Int32Array(nav.nx * nav.nz);
  const ids = fellableIds(level);
  for (const p of level.props) {
    if (!ids.has(p.id) || nav.felled?.has(p.id)) continue;
    forEachCellInCircle(nav, p.x, p.z, p.radius + TANK_RADIUS, (o) => { nav.fellTree[o] = cellKey(nav, level, o, structures); return true; });
  }
  return nav;
}

/** nav.fellTree again round the pines `trees` (they went down: structures.js fellTrees). Call relabelRegions after. Pushes each cell that changed to `changed` when given. */
export function refreshFellable(match, trees, changed = null) {
  const { nav, level } = match;
  if (!nav.fellTree) return;
  const once = trees.length > 1 ? cellsOnce(nav) : null; // many trees at once (a blast in a wood): each cell once, not once per tree covering it
  for (const t of trees) {
    forEachCellInCircle(nav, t.x, t.z, (t.radius ?? 0) + TANK_RADIUS, (o) => {
      if (once && !once(o)) return true;
      const v = cellKey(nav, level, o, match.structures);
      if (changed && nav.fellTree[o] !== v) changed.push(o);
      nav.fellTree[o] = v;
      return true;
    });
  }
}

/** The trees' state of a new match (match.js createMatch): nothing felled yet, the router's layer filled. */
export function initTrees(match) {
  match.felled = []; // [{id, t, dx, dz}] every pine felled by a tank, a chain or a shell, in the order they began to fall
  match.fallen = new Set(); // their ids
  match.falls = []; // the ones not down yet: {id, p, down} (down: the match time its cells reopen)
  initDestruction(match); // the one state of every tree (destruction.js): a fall below is recorded there too
  markFellable(match.nav, match.level, match.structures);
}

/** Pine `p` starts to fall at match time `t` along (dx, dz) (a unit vector); see the header. */
export function startFall(match, p, t, dx, dz) {
  recordFall(match, p, t, dx, dz); // the tree's state: fallen (destruction.js)
  match.felled.push({ id: p.id, t, dx, dz });
  match.fallen.add(p.id);
  match.falls.push({ id: p.id, p, down: t + RULES.trees.fallTime });
  match.events.push({ type: 'felled', id: p.id, t, dx, dz, x: p.x, z: p.z });
}

/**
 * A pine a blast shattered (destruction.js) is down at `t`: no cover, its cells reopen then (stepTrees). No fall to
 * show, so no 'felled' entry; the destruction state tells the view.
 */
export function shatterDown(match, p, t) {
  if (!match.fallen || match.fallen.has(p.id)) return;
  match.fallen.add(p.id);
  match.falls.push({ id: p.id, p, down: t });
}

/** Whether pine `p` may still be felled: fellable, standing (not broken by a blast), not already falling, not cleared by a building. */
function standing(match, p) {
  return isFellable(match.level, p) && treeStanding(match, p.id) && !match.fallen.has(p.id) && !match.nav.felled?.has(p.id);
}

/** Pine `p` falls at `t` along (dx, dz), and the pines in its fall line after it (the chain, see the header). */
function fall(match, p, t, dx, dz) {
  startFall(match, p, t, dx, dz);
  const { chainLength, chainMax, fallTime } = RULES.trees;
  let cur = p, at = t;
  for (let k = 0; k < chainMax && chainLength > 0; k++) {
    let best = null, bestAlong = Infinity, bestI = Infinity;
    for (const c of circlesNear(match.level, cur.x + dx * chainLength / 2, cur.z + dz * chainLength / 2, chainLength / 2 + CHAIN_WIDTH + 1)) {
      const q = c.p;
      if (q === cur || !isPine(q) || !standing(match, q)) continue;
      const ex = q.x - cur.x, ez = q.z - cur.z;
      const along = ex * dx + ez * dz, across = Math.abs(ex * dz - ez * dx);
      if (along <= 0 || along > chainLength || across > CHAIN_WIDTH + (q.radius ?? 0)) continue;
      if (along < bestAlong || (along === bestAlong && c.i < bestI)) { best = q; bestAlong = along; bestI = c.i; }
    }
    if (!best) break;
    at += fallTime * bestAlong / chainLength;
    startFall(match, best, at, dx, dz);
    cur = best;
  }
}

/**
 * The felling tank `tank` would drive into cell `o` (see the header): the standing pines covering it start to fall
 * along its heading and it waits for the last of them to be down (tank.felling). False when no pine there is felled
 * or falling (the layer is put right for that cell; the tank then plans again).
 */
export function fellAt(match, tank, o) {
  const { nav, level } = match;
  if (!(nav.fellTree?.[o] > 0)) return false;
  const cx = nav.minX + (o % nav.nx) * nav.cell, cz = nav.minZ + Math.floor(o / nav.nx) * nav.cell;
  const cover = [];
  for (const c of circlesNear(level, cx, cz, TANK_RADIUS)) {
    if (!c.p.blocks || Math.hypot(cx - c.x, cz - c.z) > c.r + TANK_RADIUS || nav.felled?.has(c.p.id)) continue;
    if (!isFellable(level, c.p)) { setFell(match, o, 0); return false; }
    cover.push(c);
  }
  cover.sort((a, b) => a.i - b.i);
  const dx = Math.cos(tank.heading), dz = Math.sin(tank.heading);
  for (const c of cover) if (!match.fallen.has(c.p.id)) fall(match, c.p, match.time, dx, dz);
  let wait = null;
  for (const f of match.falls) if (cover.some((c) => c.p.id === f.id) && (!wait || f.down > wait.down)) wait = f;
  if (!wait) { setFell(match, o, cellKey(nav, level, o, match.structures)); return false; }
  tank.felling = wait.id;
  return true;
}

/**
 * Puts cell `o` of the fellable layer right outside fellTrees, with no relabel: the cell is kept in match.fellDirty, so
 * the next fellTrees grows the felling kinds' regions from it too (#92), as its full relabel did before.
 */
function setFell(match, o, v) {
  if (match.nav.fellTree[o] === v) return;
  match.nav.fellTree[o] = v;
  (match.fellDirty ??= []).push(o);
}

/** Whether a missed shell of unit kind `kind`'s own gun may fell pines (see the header); combat.js puts it on the shell as `fells`. */
export function shellFells(kind) {
  const gun = KINDS[kind]?.gun, { cannonShells, mortarShells } = RULES.trees;
  return (gun === 'cannon' && cannonShells > 0) || (gun === 'mortar' && mortarShells > 0);
}

/**
 * A shell missed and landed on land at (x, z), flying along (fx, fz) (see the header); `fells`: its shooter's gun may
 * fell pines (shellFells); `shellFell` the metres round the point (a Condor's blast: more, #375). Returns the number of pines it knocked over (not counting their chains).
 */
export function fellNear(match, x, z, fx, fz, fells, shellFell = RULES.trees.shellFell) {
  if (!match.fallen || shellFell <= 0 || !fells) return 0;
  const hit = [];
  for (const c of circlesNear(match.level, x, z, shellFell + 1)) {
    const p = c.p;
    if (!isPine(p) || !standing(match, p)) continue;
    const d = Math.hypot(p.x - x, p.z - z);
    if (d - (p.radius ?? 0) <= shellFell && !hit.some((h) => h.p === p)) hit.push({ p, d, i: c.i });
  }
  hit.sort((a, b) => a.d - b.d || a.i - b.i);
  const fl = Math.hypot(fx, fz) || 1;
  for (const { p, d } of hit) {
    if (!standing(match, p)) continue; // taken by the chain of a nearer one
    const dx = d > 0.05 ? (p.x - x) / d : fx / fl, dz = d > 0.05 ? (p.z - z) / d : fz / fl;
    fall(match, p, match.time, dx, dz);
  }
  return hit.length;
}

/** The pines whose fall is over come down (see the header): their cells reopen, the tanks waiting for them drive on. */
export function stepTrees(match) {
  if (!match.falls) return;
  if (match.falls.length) {
    const now = match.time + EPS;
    const due = match.falls.filter((f) => f.down <= now);
    if (due.length) {
      match.falls = match.falls.filter((f) => f.down > now);
      fellTrees(match, due.map((f) => f.p));
    }
  }
  for (const t of match.tanks) if (t.felling != null && !match.falls.some((f) => f.id === t.felling)) t.felling = null;
}

/** True while a felled pine is still falling (the match must keep stepping: its cells reopen when it is down). */
export const treesFalling = (match) => (match.falls?.length ?? 0) > 0;
