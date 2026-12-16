// Placed buildings (story 09): the player buys a structure, places it near his base, it rises over its
// build time, blocks driving and sight, can be shot and leaves a ruin that blocks forever. Pure
// JavaScript (no DOM, no Three.js), part of the match (src/sim/match.js); no randomness, structures
// are handled in match.structures order (by id). Buildings are never repaired (owner).
//
// STRUCTURES holds the shapes: {length, width, height, cap, group, gun, near, vision, vital} (`group` 'turret': both turret kinds share RULES.turretCap, capOf). length runs along the
// heading, width across, height counts for sight; `cap` live (not ruined) ones per side; `near` the
// anchors it may stand by ('hq', 'workshop'); `vision` whether a finished one gives its side sight
// (RULES.vision[kind], eye EYE_BASE); `vital` whether it keeps its side in the match after the HQ fell (story 11, standing; the
// workshop, never a turret). The tunable numbers are RULES.structure[kind].{hp, cost, buildTime}.
// Story 06 adds the workshop, story 05 the turrets; the tests add a test kind.
//
// The Workshop (story 06): max one per side; its finished, live one unlocks the kinds bought there (kinds.js buyAt 'workshop',
// needLevel 1 or 2), has its own build record `s.build` (build.js) and doors (doors.js WORKSHOP_DOORS: build, repair). Level 1 at
// first; orderUpgrade pays RULES.structure.workshop.upgradeCost and `upgrade` runs from a tiny start to 1 over upgradeTime seconds
// (the Workshop keeps building and repairing meanwhile), then level 2 and upgradeHp more health (structureMaxHp). When it is
// destroyed (workshopLost): its queue is cleared, the units not yet started (queue[1..]) and those ready but not out are refunded,
// the one in progress, the level and a running upgrade are lost. A tank driving out keeps driving; one inside its repair door is
// put out (repair.js). The footprint is the same at both levels (the level-2 annex fills the level-1 yard strip).
// Story 01: at level 2 a second upgrade, the Rocket rack (rackCost, rackTime s, same `upgrade` field and events), makes it level 3:
// the side's Scorpions fire volleys of RULES.artillery.rackVolley. Level 3 adds no health; losing the Workshop loses it too.
//
// match.structures = [{id, side, kind, x, z, heading, length, width, height, hp, built, level, upgrade,
// ruin, seen, hitAt}]: ids from STRUCTURE_ID (match.nextStructure counts), positive, so isHqId stays
// id < 0. built 0..1 (1 = done), hp grows with it from RULES.build.startShare of the full health (damage
// taken during construction stays taken). seen [side 0, side 1]: has that side ever seen it (own side
// at once; the enemy's checked every SEEN_EVERY s on its centre and four corners with vision.js
// visibleTo; a ruin is seen by both). Only seen structures are sent (protocol.js) and attackable.
//
// canPlace (pure; the page colours its hexes with it, the server checks every order with it), at the
// hex centre the point snaps to (hexgrid.js), facing the island centre:
//   - the centre within RULES.build.radius of the footprint of an own live anchor of the kind's `near`
//     (the HQ; a finished, non-ruined workshop). Turrets are never anchors (owner's default);
//   - every nav cell within RULES.build.minGap of the footprint drivable now (no sea, steep, rock, prop,
//     wreck or building), not water (nav.dry: fords and ponds), not the sea's shore (nav.sea: the beach and shallows tanks
//     drive since issue #34; the owner: no building on the beach) and in the region of the own HQ;
//   - at most RULES.build.maxTilt metres of ground height under the footprint (level.js baseGroundRange; the view levels a pad);
//   - trees (t69): the pines within RULES.build.fellMargin of the footprint (propsUnder) are felled when it is placed, so they do not
//     count as blocked ground; more than RULES.build.fellMax of them (a wood) refuse the spot. Felled ids: nav.felled (a Set; the
//     page derives the same from the structures, syncPlacementGrid and structure_view), their cells come back in nav.baseSpeed
//     from nav.bare (the grid before the props). Small props under a footprint are hidden by the view only. Felled trees give
//     no cover (combat.js amongTrees skips nav.felled; issue #33), and never blocked sight. A pine a building clears is gone in the
//     one tree model too (destruction.js clearTree, issue #77: 'shattered', nothing to show), so no blast breaks it again.
//   - no live unit or wreck within the footprint plus its body radius plus TANK_RADIUS;
//   - the HQ's doors keep their apron: the footprint plus minGap stays APRON metres from the point
//     DOOR_OUT in front of each door (doors.js), so no unit drives out into a wall;
//   - `connect` (the server's check and the tapped hex; not while colouring): with the footprint blocked
//     on a scratch copy of nav.baseSpeed (the grid without wrecks: wrecks get towed), both HQs' spawn
//     spots are still in one region and every live unit that could reach the own HQ still can.
// The grid (blockStructure): every cell within TANK_RADIUS of the footprint, in nav.speed, nav.baseSpeed
// (salvage.js reblockWrecks starts from it) and the salvage grid (match.navS), then the regions and
// every tank's leaveBlocked. Nothing is ever unblocked: a ruin keeps blocking.
//
// Events: {type: 'placed', id, side, kind, x, z, heading}, {type: 'finished', id, side, kind},
// {type: 'destroyed', id, side, kind, x, z, heading, by} (and its soot), 'hit' from combat.js land(),
// {type: 'upgrading', id, side} and {type: 'upgraded', id, side, level} (story 06).
//   - the doors keep their apron also for every own finished or rising (not ruined) Workshop's two doors.
//   - a Workshop's own two doors keep that apron from the HQ and every building or ruin the side knows of (both directions).

import { RULES, bodyRadiusOf } from './rules.js';
import { creditKill } from './rank.js';
import { SIM_DT, bodyRadius, leaveBlocked, planStart } from './drive.js';
import { baseOf, islandCentre } from './match.js';
import { navOf, reblockWrecks } from './salvage.js';
import { addSoot } from './hq.js';
import { refreshFellable } from './trees.js';
import { clearTree } from './destruction.js'; // destruction.js imports circlesNear from here: safe, both are only used inside functions
import { DOOR_COUNT, WORKSHOP_DOORS, doorPlane } from './doors.js';
import { createRecord } from './build.js';
import { seesTank, visibleTo } from './vision.js';
import { HEX_FLAT, hexCenter, worldToHex } from '../world/hexgrid.js';
import { baseDistance, baseGroundRange, isTreeKind, propColliders } from '../world/level.js';
import { TANK_RADIUS, blockBases, blockCircle, cellsOnce, forEachCellInCircle, passChanges, regionAt, relabelRegions, relabelRegionsAfterOpening } from '../world/navgrid.js';

export const STRUCTURE_ID = 200000; // the first structure id: far above tanks, shells (match.nextId) and scrap (100000)
const STRUCTURE_END = 300000; // the next range (mines, story 03)
// What the computer's pickSite keeps to (`strict`): the rules as they were before t69. Its duels were balanced on them (bot.test.js island_03:
// with the looser rules it builds where it never did and every-building kills fall from 16 to 3 of 48); a human gets the looser RULES.build.
const STRICT = { minGap: 4, maxTilt: 1 };
export const APRON = 10; // metres a footprint (plus minGap) keeps from the point in front of each HQ door
export const DOOR_OUT = 6; // metres in front of a door where that point lies
export const SEEN_EVERY = 0.5; // seconds of match time between two checks of what the enemy has seen

/** The structure kinds (see the header). Story 05 adds the turrets; tests add their own. */
export const STRUCTURES = {
  // A low hangar 14 x 8 m plus a 14 x 4 m yard strip (the level-2 annex), 5 m high (tools/blender/kit/buildings.py).
  workshop: { length: 14, width: 12, height: 5, cap: 1, near: ['hq'], vision: true, vital: true },
  // The turrets (story 05, RULES.structure.gunTurret / rocketTurret): a 4 x 4 m base (tools/blender/kit/buildings.py), 3 m high; `group: 'turret'`
  // counts both kinds against RULES.turretCap; `gun` makes a finished one fire (hq_defence.js stepDefences). Never an anchor, never vital.
  gunTurret: { length: 4, width: 4, height: 3, cap: 4, group: 'turret', near: ['hq', 'workshop'], vision: true, gun: true },
  rocketTurret: { length: 4, width: 4, height: 3, cap: 4, group: 'turret', near: ['hq', 'workshop'], vision: true, gun: true },
};

/** The most live structures of `kind`'s cap group a side may have: RULES.turretCap for the turrets, else the kind's own `cap`. */
export const capOf = (kind) => (STRUCTURES[kind]?.group === 'turret' ? RULES.turretCap : STRUCTURES[kind]?.cap ?? 0);

/** How many live (not ruined) structures of `list` of `side` count against the cap of `kind` (the whole group, or the kind itself). */
export function capCount(list, side, kind) {
  const group = STRUCTURES[kind]?.group;
  let n = 0;
  for (const s of list ?? []) if (s.side === side && !s.ruin && (group ? STRUCTURES[s.kind]?.group === group : s.kind === kind)) n++;
  return n;
}

/** True while `side` is still in the match (story 11): its HQ has hp left, or it has a vital structure (STRUCTURES[kind].vital) not ruined, finished or rising. */
export function standing(match, side) {
  if (match.hqs[side].hp > 0) return true;
  return (match.structures ?? []).some((s) => s.side === side && !s.ruin && STRUCTURES[s.kind]?.vital);
}

/** The side's finished, live workshop, or null. */
export function workshopOf(match, side) {
  for (const s of match.structures ?? []) if (s.side === side && s.kind === 'workshop' && s.built >= 1 && !s.ruin) return s;
  return null;
}

/** The level of the side's finished, live workshop: 0 without one; a running upgrade still counts as level 1. */
export const workshopLevel = (match, side) => workshopOf(match, side)?.level ?? 0;

/** The full health of structure `s` ({kind, level}): its kind's hp, plus upgradeHp at level 2. */
export function structureMaxHp(s) {
  const rule = RULES.structure?.[s.kind];
  return rule ? rule.hp + (s.level >= 2 ? rule.upgradeHp ?? 0 : 0) : 0;
}

/** The kind a structure of `kind` needs finished first (STRUCTURES[kind].needs, e.g. 'workshop'), or null when it has it or needs none. */
export function missingUnlock(match, side, kind) {
  const need = STRUCTURES[kind]?.needs;
  if (!need) return null;
  return (match.structures ?? []).some((s) => s.side === side && s.kind === need && s.built >= 1 && !s.ruin) ? null : need;
}

export const isStructureId = (id) => id >= STRUCTURE_ID && id < STRUCTURE_END;
/** True for a building target: an HQ (negative id) or a placed structure. */
export const isBuildingId = (id) => id < 0 || isStructureId(id);

/** The footprint {x, z, heading, length, width, height} a structure of `kind` ordered at (x, z) gets: snapped to the hex centre, facing the island centre. */
export function footprint(level, kind, x, z) {
  const shape = STRUCTURES[kind], { q, r } = worldToHex(x, z), c = hexCenter(q, r), centre = islandCentre(level);
  return { x: c.x, z: c.z, heading: Math.atan2(centre.z - c.z, centre.x - c.x), length: shape.length, width: shape.width, height: shape.height };
}

/** Live (not ruined) structures of `kind` that `side` has. */
export function liveStructures(match, side, kind) {
  let n = 0;
  for (const s of match.structures ?? []) if (s.side === side && s.kind === kind && !s.ruin) n++;
  return n;
}

/** The own anchors a structure of `kind` may stand by (see the header). */
function anchors(match, side, kind) {
  const out = [];
  for (const a of STRUCTURES[kind].near) {
    if (a === 'hq') { const hq = match.hqs?.[side]; if (hq && hq.hp > 0) out.push(hq); }
    else for (const s of match.structures ?? []) if (s.side === side && s.kind === a && s.built >= 1 && !s.ruin) out.push(s);
  }
  return out;
}

/**
 * The hex centres {x, z, q, r} a structure of `kind` of `side` may stand on by the radius rule alone (centre within
 * RULES.build.radius of an anchor's footprint), in a fixed order (by r, then q): what the page colours and the bot ranks.
 */
export function candidateHexes(match, side, kind) {
  if (!STRUCTURES[kind]) return [];
  const R = RULES.build.radius, seen = new Set(), out = [];
  for (const a of anchors(match, side, kind)) {
    const e = R + Math.hypot(a.length, a.width) / 2 + HEX_FLAT;
    const lo = worldToHex(a.x - e, a.z - e), hi = worldToHex(a.x + e, a.z + e), slack = hi.r - lo.r;
    for (let r = lo.r; r <= hi.r; r++) for (let q = lo.q - slack; q <= hi.q + slack; q++) {
      const key = `${q},${r}`;
      if (seen.has(key)) continue;
      const c = hexCenter(q, r);
      if (baseDistance(a, c.x, c.z) > R) continue;
      seen.add(key);
      out.push({ x: c.x, z: c.z, q, r });
    }
  }
  return out.sort((a, b) => a.r - b.r || a.q - b.q);
}

/**
 * The page's copy of the grid for canPlace (it runs no match): `nav` from buildNavGrid(level) with `pristine` its
 * baseSpeed as built; the known structures blocked into baseSpeed and speed, the wrecks into speed, regions relabelled.
 * `fallen`: the ids of the pines felled by tanks and shells that are down (issue #33): their cells open as the server's.
 */
export function syncPlacementGrid(nav, pristine, structures, wrecks, level = null, fallen = []) {
  nav.baseSpeed.set(pristine);
  nav.felled = new Set();
  if (level) { // the trees the known structures felled, and the pines a tank or a shell felled that are down (`fallen` ids, trees.js; their cells come back before the structures block theirs)
    const down = new Set(fallen);
    const trees = [...structures.flatMap((st) => propsUnder(level, st).trees), ...(down.size ? level.props.filter((p) => down.has(p.id)) : [])];
    for (const t of trees) nav.felled.add(t.id);
    freeCells(nav, level, trees, []);
  }
  blockBases({ ...nav, speed: nav.baseSpeed }, structures);
  nav.speed.set(nav.baseSpeed);
  for (const w of wrecks) blockCircle(nav, w.x, w.z, bodyRadiusOf(w.kind) + TANK_RADIUS);
  relabelRegions(nav);
  return nav;
}

const BIN = 16; // metres, the prop circle index (CIRCLE_BIN)
const circleIndex = new WeakMap(); // level.props -> {bins: Map}: each circle sits in every bin its own extent touches

/** The circles {x, z, r, p, i} (collider circles of blocking props, a circle for the others) that touch the disc of radius `r` round (x, z) (by bin: a few more may come). */
export function circlesNear(level, x, z, r) {
  const g = circleBins(level), out = new Set();
  for (let a = Math.floor((x - r) / BIN); a <= Math.floor((x + r) / BIN); a++) {
    for (let b = Math.floor((z - r) / BIN); b <= Math.floor((z + r) / BIN); b++) for (const c of g.bins.get(a * 65536 + b) ?? []) out.add(c);
  }
  return out;
}

/**
 * As circlesNear, without building a set: `fn(circle)` for each circle of the bins round (x, z), a circle in two bins
 * twice, until `fn` returns true (then true). For checks that a repeat does not change, run per navigation cell.
 */
export function someCircleNear(level, x, z, r, fn) {
  const g = circleBins(level);
  for (let a = Math.floor((x - r) / BIN); a <= Math.floor((x + r) / BIN); a++) {
    for (let b = Math.floor((z - r) / BIN); b <= Math.floor((z + r) / BIN); b++) {
      const bin = g.bins.get(a * 65536 + b);
      if (bin) for (const c of bin) if (fn(c)) return true;
    }
  }
  return false;
}

/**
 * The prop circle index of the level (see circlesNear), built on first use: {bins} with each bin under the key
 * binKey(a, b) of its column a and row b, CIRCLE_BIN metres square. For loops run per navigation cell, where a callback
 * would cost garbage (#92).
 */
export const CIRCLE_BIN = 16;
export const binKey = (a, b) => a * 65536 + b;
export function circleBins(level) {
  let g = circleIndex.get(level.props);
  if (!g) {
    g = { bins: new Map() };
    level.props.forEach((p, i) => {
      for (const c of p.blocks ? propColliders(p) : [{ x: p.x, z: p.z, r: p.radius ?? 0 }]) {
        const circle = { ...c, p, i };
        for (let a = Math.floor((c.x - c.r) / BIN); a <= Math.floor((c.x + c.r) / BIN); a++) {
          for (let b = Math.floor((c.z - c.r) / BIN); b <= Math.floor((c.z + c.r) / BIN); b++) {
            const k = a * 65536 + b;
            if (!g.bins.has(k)) g.bins.set(k, []);
            g.bins.get(k).push(circle);
          }
        }
      }
    });
    circleIndex.set(level.props, g);
  }
  return g;
}

/**
 * The props a footprint `fp` clears when it is placed (t69), in level order: `trees` the blocking pines whose circle comes within
 * RULES.build.fellMargin of it, `small` the props that block nothing (bushes, stones, tufts) under it. Pure in (level, fp).
 */
export function propsUnder(level, fp) {
  const m = RULES.build.fellMargin, seen = new Set(), trees = [], small = [];
  for (const c of circlesNear(level, fp.x, fp.z, Math.hypot(fp.length, fp.width) / 2 + m)) {
    if (seen.has(c.p)) continue;
    if (c.p.blocks ? isTreeKind(c.p.kind) && baseDistance(fp, c.x, c.z) <= m + c.r : baseDistance(fp, c.x, c.z) <= c.r + 0.5) {
      seen.add(c.p);
      (c.p.blocks ? trees : small).push(c);
    }
  }
  const byOrder = (a, b) => a.i - b.i;
  return { trees: trees.sort(byOrder).map((c) => c.p), small: small.sort(byOrder).map((c) => c.p) };
}

/** Whether nav cell `o` (blocked now) is blocked only by felled trees (`felled(id)`): open ground, no standing prop circle, no structure, no wreck on it. */
function cellFreed(nav, level, o, felled, structures, wrecks) {
  if (!(nav.bare?.[o] > 0) || nav.dry?.[o] > 0 || nav.sea?.[o] > 0) return false;
  const cx = nav.minX + (o % nav.nx) * nav.cell, cz = nav.minZ + Math.floor(o / nav.nx) * nav.cell;
  const { bins } = circleBins(level), r = TANK_RADIUS;
  let cut = false; // a plain loop over the bins round the cell, no callback: this runs per cell of every fall (#92)
  for (let a = Math.floor((cx - r) / BIN); a <= Math.floor((cx + r) / BIN); a++) {
    for (let b = Math.floor((cz - r) / BIN); b <= Math.floor((cz + r) / BIN); b++) {
      const bin = bins.get(a * 65536 + b);
      if (bin) for (let q = 0; q < bin.length; q++) {
        const c = bin[q];
        if (!c.p.blocks) continue;
        const dx = cx - c.x, dz = cz - c.z, rr = c.r + TANK_RADIUS;
        if (dx * dx + dz * dz > rr * rr) continue; // the test forEachCellInCircle blocks with (navgrid.js), exactly; no Math.hypot cost
        if (!felled(c.p.id)) return false; // still standing over the cell
        cut = true;
      }
    }
  }
  if (!cut) return false;
  for (const s of structures ?? []) if (baseDistance(s, cx, cz) <= TANK_RADIUS) return false;
  for (const w of wrecks ?? []) if (Math.hypot(cx - w.x, cz - w.z) <= bodyRadiusOf(w.kind) + TANK_RADIUS) return false;
  return true;
}

/** Gives back, in nav.baseSpeed, the cells the felled `trees` (already in nav.felled) blocked alone; `structures` are the ones standing. Pushes each cell given back to `changed`. */
function freeCells(nav, level, trees, structures, changed = null) {
  const felled = (id) => nav.felled.has(id);
  const once = trees.length > 1 ? cellsOnce(nav) : null; // many trees at once (a blast in a wood): each cell once, not once per tree covering it
  for (const t of trees) for (const c of propColliders(t)) {
    forEachCellInCircle(nav, c.x, c.z, c.r + TANK_RADIUS, (o) => {
      if (once && !once(o)) return true;
      if (nav.baseSpeed[o] <= 0 && cellFreed(nav, level, o, felled, structures, null)) { nav.baseSpeed[o] = nav.bare[o]; changed?.push(o); }
      return true;
    });
  }
}

/** The region of the side's HQ spawn spot on `nav` (as spawnSpot and deliveryPoint find it), 0 when none. */
function hqRegion(match, nav, side) {
  const p = planStart(nav, baseOf(match.level, side));
  return p ? regionAt(nav, p.x, p.z) : 0;
}

/**
 * Whether `side` may place a structure of `kind` at (x, z) now (see the header). Pure. `connect: false`
 * skips the island-connectivity check (cheap enough to colour every hex; the server always checks it).
 */
export function canPlace(match, side, kind, x, z, { connect = true, strict = false } = {}) {
  const shape = STRUCTURES[kind];
  if (!shape || (side !== 0 && side !== 1) || !Number.isFinite(x) || !Number.isFinite(z)) return false;
  const { level, nav } = match, gap = strict ? STRICT.minGap : RULES.build.minGap, fp = footprint(level, kind, x, z);
  if (!anchors(match, side, kind).some((a) => baseDistance(a, fp.x, fp.z) <= RULES.build.radius)) return false;
  const region = hqRegion(match, nav, side);
  if (!region) return false;
  // The pines this one would fell (not the ones already gone); more than fellMax (a wood) refuse, also for the computer's strict rules.
  const trees = propsUnder(level, fp).trees.filter((t) => !nav.felled?.has(t.id));
  if (trees.length > (strict ? 0 : RULES.build.fellMax)) return false;
  const gone = new Set(trees.map((t) => t.id)); // felled by this one
  const felled = (id) => gone.has(id) || nav.felled?.has(id);
  const round = Math.hypot(fp.length, fp.width) / 2 + gap;
  // Off the grid there are no cells to say no (valley_01's starts lie within the radius of the level's edge).
  if (fp.x - round < nav.minX || fp.z - round < nav.minZ || fp.x + round > nav.minX + (nav.nx - 1) * nav.cell || fp.z + round > nav.minZ + (nav.nz - 1) * nav.cell) return false;
  const ok = forEachCellInCircle(nav, fp.x, fp.z, round, (o) => {
    const cx = nav.minX + (o % nav.nx) * nav.cell, cz = nav.minZ + Math.floor(o / nav.nx) * nav.cell;
    return baseDistance(fp, cx, cz) > gap || (nav.speed[o] > 0 && !(nav.dry?.[o] > 0) && !(nav.sea?.[o] > 0) && nav.region[o] === region)
      || (trees.length > 0 && nav.speed[o] <= 0 && cellFreed(nav, level, o, felled, match.structures, match.wrecks));
  });
  if (!ok) return false;
  const [lo, hi] = baseGroundRange(level, fp);
  if (hi - lo > (strict ? STRICT.maxTilt : RULES.build.maxTilt)) return false;
  // An enemy unit the side cannot see does not refuse the spot (no oracle through the fog): placing nudges it out (leaveBlocked).
  for (const t of match.tanks) if (t.hp > 0 && baseDistance(fp, t.x, t.z) < bodyRadius(t) + TANK_RADIUS && seesTank(match, side, t)) return false;
  for (const w of match.wrecks) if (baseDistance(fp, w.x, w.z) < bodyRadius(w) + TANK_RADIUS) return false;
  const site = (level.baseSites ?? []).find((s) => s.side === side);
  const apron = (d) => baseDistance(fp, d.x + d.nx * DOOR_OUT, d.z + d.nz * DOOR_OUT) < APRON + gap;
  if (site) for (let i = 0; i < DOOR_COUNT; i++) if (apron(doorPlane(site, i))) return false;
  for (const w of match.structures ?? []) {
    if (w.side !== side || w.kind !== 'workshop' || w.ruin) continue;
    for (let i = 0; i < WORKSHOP_DOORS.length; i++) if (apron(doorPlane(w, i, 'workshop'))) return false;
  }
  if (kind === 'workshop') { // and the other way round: a new Workshop's own doors keep their apron from the HQ and every known building or ruin
    const me = { ...fp, side };
    for (let i = 0; i < WORKSHOP_DOORS.length; i++) {
      const d = doorPlane(me, i, 'workshop'), px = d.x + d.nx * DOOR_OUT, pz = d.z + d.nz * DOOR_OUT;
      if (site && baseDistance(site, px, pz) < APRON + gap) return false;
      for (const k of match.structures ?? []) if ((k.side === side || k.ruin || k.seen?.[side]) && baseDistance(k, px, pz) < APRON + gap) return false; // an unseen enemy building: no oracle
    }
  }
  return !connect || staysConnected(match, side, fp, trees);
}

/** With `fp` blocked on a scratch copy of the grid without wrecks: are both HQs and every unit that reached the own HQ still joined? */
function staysConnected(match, side, fp, trees = []) {
  const { nav } = match;
  const scratch = { ...nav, speed: Float32Array.from(nav.baseSpeed ?? nav.speed), region: new Int32Array(nav.region.length) };
  if (trees.length) freeCells({ ...scratch, baseSpeed: scratch.speed, felled: new Set([...(nav.felled ?? []), ...trees.map((t) => t.id)]) }, match.level, trees, match.structures); // the trees this one fells give their cells back
  blockBases(scratch, [fp]);
  relabelRegions(scratch);
  const home = hqRegion(match, scratch, side);
  if (!home || hqRegion(match, scratch, 1 - side) !== home) return false;
  // Before, on the same grid without wrecks: a unit cut off only by wrecks gets out once they are picked up, so it counts.
  const before = { ...nav, speed: Float32Array.from(nav.baseSpeed ?? nav.speed), region: new Int32Array(nav.region.length) };
  relabelRegions(before);
  const homeBefore = hqRegion(match, before, side);
  for (const t of match.tanks) {
    if (t.hp <= 0 || (t.exit && !t.exit.arrived)) continue;
    const now = planStart(before, t);
    if (!now || regionAt(before, now.x, now.z) !== homeBefore) continue; // cut off by the ground itself: not this building's doing
    const after = planStart(scratch, t);
    if (!after || regionAt(scratch, after.x, after.z) !== home) return false;
  }
  return true;
}

/**
 * The side places a structure of `kind` at (x, z) (see the header): {ok: true, id}, or {ok: false, reason}
 * 'ended' | 'kind' | 'locked' | 'cap' | 'money' | 'spot', checked in that order; nothing changes on a refusal.
 */
export function orderPlace(match, side, kind, x, z) {
  if (match.result) return { ok: false, reason: 'ended' };
  const shape = Object.hasOwn(STRUCTURES, kind) ? STRUCTURES[kind] : null, rule = RULES.structure?.[kind];
  if (!shape || !rule || (side !== 0 && side !== 1)) return { ok: false, reason: 'kind' };
  if (missingUnlock(match, side, kind)) return { ok: false, reason: 'locked' };
  if (capCount(match.structures, side, kind) >= capOf(kind)) return { ok: false, reason: 'cap' };
  if (match.money[side] < rule.cost) return { ok: false, reason: 'money' };
  if (!canPlace(match, side, kind, x, z)) return { ok: false, reason: 'spot' };
  match.money[side] -= rule.cost;
  const fp = footprint(match.level, kind, x, z);
  // As the wire carries it (protocol.js: x, z to 1/100 m, heading to 1/1000), so the page fells the same trees from what it is told.
  // As the wire carries it (protocol.js: x, z to 1/100 m, heading to 1/1000), so the page fells the same trees from what it is told. Only where
  // it fells: the rounding is a tiny change that sends a whole duel another way, and nothing else on the page depends on it.
  if (propsUnder(match.level, fp).trees.length) { fp.x = Math.round(fp.x * 100) / 100; fp.z = Math.round(fp.z * 100) / 100; fp.heading = Math.round(fp.heading * 1000) / 1000; }
  match.structures ??= [];
  const s = {
    id: STRUCTURE_ID + (match.nextStructure ?? 0), side, kind, ...fp,
    hp: RULES.build.startShare * rule.hp, built: 0, level: 1, upgrade: 0, ruin: false, seen: [side === 0, side === 1], hitAt: null,
  };
  if (shape.gun) { s.turret = s.heading; s.reload = 0; s.lock = null; } // a turret's head angle (world, as a tank's), reload and locked target (hq_defence.js)
  if (kind === 'workshop') s.build = createRecord(); // its own build queue, exits and repair door (build.js)
  const { trees } = propsUnder(match.level, fp);
  if (trees.length) fellTrees(match, trees);
  match.nextStructure = (match.nextStructure ?? 0) + 1;
  match.structures.push(s);
  blockStructure(match, s);
  match.events.push({ type: 'placed', id: s.id, side, kind, x: s.x, z: s.z, heading: s.heading });
  if (match.stats) { const st = match.stats[side]; st.builtBy[kind] = (st.builtBy[kind] ?? 0) + 1; st.buildSpent += rule.cost; }
  return { ok: true, id: s.id };
}

/** The trees `trees` fall (see the header): their cells come back in the grids before the new structure blocks its own. Also where a pine a tank or a shell felled is down (trees.js). */
export function fellTrees(match, trees) {
  const { nav } = match;
  nav.felled ??= new Set();
  for (const t of trees) { nav.felled.add(t.id); clearTree(match, t); } // a pine still standing in destruction.js was cleared by a building
  const changed = match.fellDirty ?? []; // every cell whose ground or fell layer changed: the regions are grown from them (#92); fellAt's first
  match.fellDirty = null;
  freeCells(nav, match.level, trees, match.structures, changed);
  refreshFellable(match, trees, changed); // the router's fellable cells (trees.js): a felled tree's cells are no longer a shortcut to cut
  // The regions as relabelRegions gives them, grown from the changed cells instead of flooded. Rebuilding nav.speed
  // changes more cells than the trees' only when a wreck was shoved since the last reblock (salvage.js push, #147,
  // match.wreckMoved): then those cells are found by comparing the layer before and after. The salvage grid has no wrecks.
  const before = match.wreckMoved?.size ? speedBefore(nav.speed) : null;
  reblockWrecks(match, (g) => { if (before) passChanges(before, g.speed, changed); relabelRegionsAfterOpening(g, changed); });
  if (match.navS) { match.navS.speed.set(nav.baseSpeed); relabelRegionsAfterOpening(match.navS, changed); }
}

// The copy of a grid's speed fellTrees compares against, reused (one grid at a time).
let speedCopy = new Float32Array(0);
function speedBefore(speed) {
  if (speedCopy.length !== speed.length) speedCopy = new Float32Array(speed.length);
  speedCopy.set(speed);
  return speedCopy;
}

/** Blocks the structure's cells for good (see the header). */
function blockStructure(match, s) {
  const { nav } = match;
  for (const speed of new Set([nav.speed, nav.baseSpeed, match.navS?.speed])) if (speed) blockBases({ ...nav, speed }, [s]);
  if (nav.fellTree) blockBases({ ...nav, speed: nav.fellTree }, [s]); // a building's cells are no pine to fell (trees.js)
  relabelRegions(nav);
  if (match.navS) relabelRegions(match.navS);
  for (const t of match.tanks) if (t.hp > 0) leaveBlocked(navOf(match, t), t);
}

/** The live (not ruined) structure with this id, or null. */
export function liveStructure(match, id) {
  for (const s of match.structures ?? []) if (s.id === id) return s.ruin ? null : s;
  return null;
}

/** Takes `dmg` off structure `s` (nothing once a ruin); at 0 it becomes a ruin: 'destroyed' and soot. */
export function damageStructure(match, s, dmg, by) {
  if (s.ruin) return;
  s.hp -= dmg;
  s.hitAt = match.time;
  if (s.hp > 0) return;
  s.hp = 0; s.ruin = true; s.seen = [true, true]; // a ruin is static and public, like a wreck
  match.events.push({ type: 'destroyed', id: s.id, side: s.side, kind: s.kind, x: s.x, z: s.z, heading: s.heading, by });
  creditKill(match, by, s); // rank.js (issue #169)
  addSoot(match, s.x, s.z, RULES.soot.structure);
  if (s.build) workshopLost(match, s);
}

/** The workshop `s` fell (see the header): its queue refunded but for the unit in progress, the level and the upgrade lost. */
function workshopLost(match, s) {
  const b = s.build;
  let refund = 0;
  for (const k of b.queue.slice(1)) refund += RULES.cost[k];
  for (const k of b.ready) refund += RULES.cost[k];
  match.money[s.side] += refund;
  b.queue.length = 0; b.ready.length = 0; b.left = 0;
  s.upgrade = 0; s.level = 1;
}

/** The price of the side's next Workshop upgrade for a workshop at `level`: upgradeCost to level 2, rackCost (the Rocket rack, story 01) to level 3. */
export const upgradeCostAt = (level) => (level >= 2 ? RULES.structure.workshop.rackCost : RULES.structure.workshop.upgradeCost);

/**
 * The side upgrades its workshop (see the header): level 1 to 2, or at level 2 the Rocket rack to level 3 (story 01: Scorpion volleys of
 * RULES.artillery.rackVolley). {ok: true, id}, or {ok: false, reason} 'ended' | 'invalid' (no finished, live workshop) | 'max' (already
 * level 3, or an upgrade runs) | 'money', checked in that order; nothing changes on a refusal.
 */
export function orderUpgrade(match, side) {
  if (match.result) return { ok: false, reason: 'ended' };
  const s = workshopOf(match, side), rule = RULES.structure?.workshop;
  if (!s || !rule) return { ok: false, reason: 'invalid' };
  if (s.level >= 3 || s.upgrade > 0) return { ok: false, reason: 'max' };
  const cost = upgradeCostAt(s.level);
  if (match.money[side] < cost) return { ok: false, reason: 'money' };
  match.money[side] -= cost;
  s.upgrade = UPGRADE_START;
  match.events.push({ type: 'upgrading', id: s.id, side });
  if (match.stats) match.stats[side].buildSpent += cost;
  return { ok: true, id: s.id };
}

const UPGRADE_START = 1e-6; // the upgrade's first value: > 0 marks it running

/** One step of a running upgrade of `s`: at 1 the next level ('upgraded'); level 2 adds upgradeHp, the Rocket rack (level 3) none. */
function stepUpgrade(match, s) {
  const rule = RULES.structure[s.kind], rack = s.level >= 2;
  s.upgrade = Math.min(1, s.upgrade + SIM_DT / (rack ? rule.rackTime : rule.upgradeTime));
  if (s.upgrade < 1 - 1e-9) return;
  s.upgrade = 0; s.level = rack ? 3 : 2;
  if (!rack) s.hp += rule.upgradeHp;
  match.events.push({ type: 'upgraded', id: s.id, side: s.side, level: s.level });
}

/** One step: construction (hp grows with progress, 'finished' at 1), upgrades and, every SEEN_EVERY s, what each side has seen. */
export function stepStructures(match) {
  const list = match.structures;
  if (!list?.length) return;
  for (const s of list) {
    if (!s.ruin && s.upgrade > 0) stepUpgrade(match, s);
    if (s.ruin || s.built >= 1) continue;
    const rule = RULES.structure[s.kind], k = Math.min(1 - s.built, SIM_DT / rule.buildTime);
    s.built += k;
    s.hp = Math.min(rule.hp, s.hp + k * rule.hp * (1 - RULES.build.startShare));
    if (s.built >= 1 - 1e-9) {
      s.built = 1;
      match.events.push({ type: 'finished', id: s.id, side: s.side, kind: s.kind });
    }
  }
  if (match.time + 1e-9 < (match.seenAt ?? 0)) return;
  match.seenAt = match.time + SEEN_EVERY;
  for (const s of list) {
    for (const side of [0, 1]) if (!s.seen[side] && footprintSeen(match, side, s)) s.seen[side] = true;
  }
}

/** Whether `side` sees the centre or a corner of the footprint of `s` (also the fog memory's test for buildings and HQs, fog_memory.js). */
export function footprintSeen(match, side, s) {
  if (visibleTo(match, side, s.x, s.z)) return true;
  const c = Math.cos(s.heading), n = Math.sin(s.heading), hu = s.length / 2, hv = s.width / 2;
  for (const [u, v] of [[hu, hv], [hu, -hv], [-hu, hv], [-hu, -hv]]) {
    if (visibleTo(match, side, s.x + u * c - v * n, s.z + u * n + v * c)) return true;
  }
  return false;
}

const NO_BOXES = [];
const boxCache = new WeakMap(); // match.structures -> its sight boxes (structures never move; the list only grows)

/** The structures as sight.js boxes {x, z, hw, hd, rot, top}: the footprint, its top `height` above the highest ground under it. Ruins keep blocking. */
export function sightBoxes(match) {
  const list = match.structures;
  if (!list?.length) return NO_BOXES;
  let boxes = boxCache.get(list);
  if (!boxes || boxes.length !== list.length) {
    boxes = list.map((s) => ({ x: s.x, z: s.z, hw: s.length / 2, hd: s.width / 2, rot: -s.heading, top: baseGroundRange(match.level, s)[1] + s.height }));
    boxCache.set(list, boxes);
  }
  return boxes;
}
