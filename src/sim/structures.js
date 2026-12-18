// Placed buildings (story 09, squares and the HQ: issue #232): the player buys a structure, places it, it rises over its
// build time, blocks driving and sight, can be shot and leaves a ruin that blocks forever. Pure
// JavaScript (no DOM, no Three.js), part of the match (src/sim/match.js); no randomness, structures
// are handled in match.structures order (by id).
//
// STRUCTURES holds the shapes: {length, width, height, cap, group, gun, needs, vision, vital} (`group` 'turret': both turret kinds share RULES.turretCap, capOf). length runs along the
// heading, width across, both whole squares of SQUARE (2) m; height counts for sight; `cap` live (not ruined) ones per side; `needs` the
// kind that must stand finished first (missingUnlock); `vision` whether a finished one gives its side sight
// (RULES.vision[kind], eye EYE_BASE); `vital` whether it keeps its side in the match (standing). The tunable numbers
// are RULES.structure[kind].{hp, cost, buildTime}. A kind with doors (doors.js DOORS_OF) has a build record `s.build` (build.js).
//
// The HQ (kind 'hq') is a structure as any other. A match starts without one; the first a side places is free and quick
// (RULES.structure.hq.firstCost, firstBuildTime), a later one, after a fall, costs RULES.structure.hq.cost and takes buildTime
// (placeTerms). One at a time (cap 1), and only with a live Mule. hqOf: the side's HQ that is no ruin, rising or finished, or null;
// finishedOf: the finished one, which builds, repairs, sees, takes scrap and fires (hq_defence.js).
// Once an HQ of a side fell and no finished one stands, the enemy is shown its vital structures (`seen`), a rising HQ too.
//
// A building that falls (damageStructure): its queue is cleared, the units not yet started (queue[1..]) and those ready but not
// out are refunded, the one in progress is lost. A tank driving out keeps driving.
// match.vitalDamage [side 0, side 1]: the hit points its vital structures lost over the whole match (result.js, the clock).
//
// The Workshop (story 06): max one per side; its finished, live one unlocks the kinds bought there (kinds.js buyAt 'workshop',
// needLevel 1 or 2). Level 1 at first; orderUpgrade pays RULES.structure.workshop.upgradeCost and `upgrade` runs from a tiny start
// to 1 over upgradeTime seconds (the Workshop keeps building and repairing meanwhile), then level 2 and upgradeHp more health
// (structureMaxHp). Destroyed, it loses the level and a running upgrade. The footprint is the same at both levels (the level-2 annex fills the level-1 yard strip).
// Story 01: at level 2 a second upgrade, the Rocket rack (rackCost, rackTime s, same `upgrade` field and events), makes it level 3:
// the side's Scorpions fire volleys of RULES.artillery.rackVolley. Level 3 adds no health; losing the Workshop loses it too.
// The Tank Works (issue #249) has the same upgrade to level 2 (orderUpgrade with kind 'tankWorks'; RULES.structure.tankWorks upgradeCost,
// upgradeTime, upgradeHp), which unlocks its needLevel 2 kinds (the Rhino); it has no level 3. Each building is upgraded on its own.
//
// match.structures = [{id, side, kind, x, z, dir, heading, length, width, height, hp, built, buildTime, level, upgrade,
// ruin, seen, hitAt, powered, feeds (a Plant), build}]: ids from STRUCTURE_ID (match.nextStructure counts). `dir` 0..3 the quarter turn, heading = dir x 90 degrees.
// built 0..1 (1 = done) over `buildTime` seconds, hp grows with it from RULES.build.startShare of the full health (damage
// taken during construction stays taken). seen [side 0, side 1]: has that side ever seen it (own side
// at once; the enemy's checked every SEEN_EVERY s on its centre and four corners with vision.js
// visibleTo). Only seen structures are sent (protocol.js) and attackable.
//
// footprint(level, kind, x, z, dir) snaps to the squares of the driving grid (navgrid.js: cell centres every 2 m from the level's
// corner): along each axis an odd number of squares centres on a cell centre, an even one on a cell edge.
//
// canPlace (pure; the page asks it while placing, the server on every order) answers from what the side knows, the same on both: an enemy
// building it has not seen counts as free ground (knownTo), and stops the work only where it starts (startStructure). It gives {ok, reason, cells}: `cells` the squares
// {x, z} (centres) in the way, `reason` the first rule that refuses:
//   - 'kind': no such kind, side or direction, or a point that is no number;
//   - 'edge': off the level's grid;
//   - 'start': a kind with `awayFromEnemy` (the HQ and the Plant) within RULES.build.enemyStart metres of the enemy's start point;
//   - every nav cell within RULES.build.minGap of the footprint drivable now, else 'water' (nav.dry: fords and ponds; nav.sea: the sea and
//     its beach), 'steep' (too steep or rock), 'blocked' (a prop, wreck or building) or 'unreachable' (not joined to the own home, homeRegion);
//   - 'steep': more than RULES.build.maxTilt metres of ground height under the footprint (level.js baseGroundRange; the view levels a pad);
//   - trees (t69): the pines within RULES.build.fellMargin of the footprint (propsUnder) are felled when it is placed, so they do not
//     count as blocked ground; more than RULES.build.fellMax of them (a wood) refuse the spot ('blocked'). Felled ids: nav.felled (a Set; the
//     page derives the same from the structures, syncPlacementGrid and structure_view), their cells come back in nav.baseSpeed
//     from nav.bare (the grid before the props). Small props under a footprint are hidden by the view only. Felled trees give
//     no cover (combat.js amongTrees skips nav.felled; issue #33), and never blocked sight. A pine a building clears is gone in the
//     one tree model too (destruction.js clearTree, issue #77: 'shattered', nothing to show), so no blast breaks it again.
//   - 'unit': no live unit or wreck within the footprint plus its body radius plus TANK_RADIUS;
//   - 'building': an own building (not a ruin) within minGap plus a tank's radius of the footprint, named before the ground check;
//   - 'door': a building with doors (doors.js) keeps its apron: every other footprint plus minGap stays APRON metres from the point
//     DOOR_OUT in front of each door, so no unit drives out into a wall. It holds both ways (the new building's doors, and those of
//     every own building that is no ruin), and the ground DOOR_OUT metres outside the new building's doors must be drivable;
//   - 'cut' (only with `connect`: the server's check and the place the player stopped at; not while dragging): with the footprint blocked
//     on a scratch copy of nav.baseSpeed (the grid without wrecks: wrecks get towed), both sides' start points, the own HQ and the ground outside the new doors
//     are still in one region and every live unit that could reach the own home still can.
// The grid (blockStructure): every cell within TANK_RADIUS of the footprint, in nav.speed, nav.baseSpeed
// (salvage.js reblockWrecks starts from it) and the salvage grid (match.navS), then the regions and
// every tank's leaveBlocked. Nothing is ever unblocked: a ruin keeps blocking.
//
// Events: {type: 'placed', id, side, kind, x, z, heading}, {type: 'finished', id, side, kind},
// {type: 'destroyed', id, side, kind, x, z, heading, by} (and its soot), 'hit' from combat.js land(),
// {type: 'upgrading', id, side, kind} and {type: 'upgraded', id, side, kind, level} (story 06; `kind` 'workshop' or 'tankWorks', issue #249).

import { RULES, bodyRadiusOf } from './rules.js';
import { creditKill } from './rank.js';
import { SIM_DT, bodyRadius, leaveBlocked, planStart } from './drive.js';
import { baseOf, homeRegion, startRegion } from './match.js';
import { navOf, reblockWrecks, salvageNav } from './salvage.js';
import { addSoot } from './hq.js';
import { refreshFellable } from './trees.js';
import { clearTree } from './destruction.js'; // destruction.js imports circlesNear from here: safe, both are only used inside functions
import { DOORS_OF, doorPlane } from './doors.js';
import { createRecord } from './build.js';
import { createBay } from './repair.js';
import { seeCables } from './power.js'; // power.js imports from here too: safe for the same reason
import { seesTank, visibleTo } from './vision.js';
import { baseDistance, baseGroundRange, isTreeKind, propColliders } from '../world/level.js';
import { NAV_CELL, TANK_RADIUS, blockBases, blockCircle, cellIndex, cellsOnce, forEachCellInCircle, passChanges, regionAt, relabelRegions, relabelRegionsAfterOpening } from '../world/navgrid.js';

export const STRUCTURE_ID = 200000; // the first structure id: far above tanks, shells (match.nextId) and scrap (100000)
const STRUCTURE_END = 300000; // the next range (mines, story 03)
// What the computer's pickSite keeps to (`strict`): the rules as they were before t69. Its duels were balanced on them (bot.test.js island_03:
// with the looser rules it builds where it never did and every-building kills fall from 16 to 3 of 48); a human gets the looser RULES.build.
const STRICT = { minGap: 4, maxTilt: 1 };
export const SQUARE = NAV_CELL; // metres, the side of a building square: a cell of the driving grid
export const APRON = 10; // metres a footprint (plus minGap) keeps from the point in front of each door
export const DOOR_OUT = 6; // metres in front of a door where that point lies
export const SEEN_EVERY = 0.5; // seconds of match time between two checks of what the enemy has seen

/** The structure kinds (see the header); tests add their own. */
export const STRUCTURES = {
  // The base building (tools/blender/kit/base_hq.py): 6 x 8 squares, its bay in front.
  hq: { length: 12, width: 16, height: 3.6, cap: 1, vision: true, vital: true, awayFromEnemy: true },
  // A round-roofed hangar 14 x 8 m plus a 14 x 4 m bay (the level-2 annex), 5 m to the eaves (tools/sculta/buildings/workshop, #241).
  workshop: { length: 14, width: 12, height: 5, cap: 1, needs: 'hq', vision: true, vital: true },
  // The Tank Works (issue #233): the Workshop's size and doors, with a tall stack (its model, #240, is 12.8 m high).
  tankWorks: { length: 14, width: 12, height: 12.8, cap: 1, needs: 'hq', vision: true, vital: true },
  // The Plant (issue #234): 5 x 5 squares, makes power (power.js), no doors. Never vital.
  plant: { length: 10, width: 10, height: 9.8, cap: Infinity, needs: 'hq', vision: true, awayFromEnemy: true },
  // The turrets (story 05, RULES.structure.gunTurret / rocketTurret): a 4 x 4 m base (tools/blender/kit/buildings.py), 3 m high; `group: 'turret'`
  // counts both kinds against RULES.turretCap; `gun` makes a finished one fire (hq_defence.js stepDefences). Never vital.
  gunTurret: { length: 4, width: 4, height: 3, group: 'turret', needs: 'hq', vision: true, gun: true },
  rocketTurret: { length: 4, width: 4, height: 3, group: 'turret', needs: 'hq', vision: true, gun: true },
  // The Airbase, trial version (issue #265; src/sim/air.js): a low pad 7 x 5 squares (the Dragonfly lands on its front part, the fuel tank and the
  // small tower stand on the back strip, render/air_view.js), no doors; it uses power. `trial`: only a match with createMatch {trial: true} builds it.
  airbase: { length: 14, width: 10, height: 0.5, cap: Infinity, needs: 'hq', vision: true, trial: true },
  // The repair bay (issue #242, src/sim/repair.js; tools/blender/kit/repair_bay.py): an open frame 6 x 5 squares over a steel floor with a ramp at
  // both ends, where the units are mended. `lane`: while it stands, only the strips more than `lane` metres to either side of its middle line (the
  // posts, the cabinets) block driving, so units drive through it along its heading; its ruin blocks all of it (blockDistance). `open`: shots and
  // sight pass over it (sightBoxes: the floor's height only, standing or fallen). It uses power; at most two a side; never vital.
  repairBay: { length: 12, width: 10, height: 9.2, cap: 2, needs: 'hq', vision: true, lane: 3.5, open: true },
};

/** The floor height of an `open` building for the line of sight (sightBoxes): its frame and its ruin hide nothing. */
export const OPEN_FLOOR = 0.6;

/**
 * Metres from (x, z) to what of structure `b` blocks driving (navgrid.js blockBases): the footprint (level.js baseDistance), but for a standing
 * building with a `lane` (the repair bay) only its sides, so the lane along its heading stays open. A footprint without a kind (a plan) or a ruin: all of it.
 */
export function blockDistance(b, x, z) {
  const lane = STRUCTURES[b.kind]?.lane;
  if (!lane || b.ruin) return baseDistance(b, x, z);
  const c = Math.cos(b.heading), s = Math.sin(b.heading), dx = x - b.x, dz = z - b.z;
  const u = Math.abs(dx * c + dz * s) - b.length / 2, v = Math.abs(-dx * s + dz * c);
  const dv = v < lane ? lane - v : Math.max(0, v - b.width / 2);
  return Math.hypot(Math.max(u, 0), dv);
}

export const LANE_SPEED = 1.5; // m/s on a standing repair bay's lane (issue #242): units roll in and out slowly, and a route goes round the bay unless it must cross

/** The lane cells of the standing open buildings among `sites` go no faster than LANE_SPEED in `speed` (a grid of nav's shape): routes go round, the unit on its way in rolls slowly. */
export function slowLanes(nav, sites, speed = nav.speed) {
  for (const b of sites) {
    const lane = STRUCTURES[b.kind]?.lane;
    if (!lane || b.ruin) continue;
    forEachCellInCircle(nav, b.x, b.z, Math.hypot(b.length, b.width) / 2, (o) => {
      const x = nav.minX + (o % nav.nx) * nav.cell, z = nav.minZ + Math.floor(o / nav.nx) * nav.cell;
      if (speed[o] > LANE_SPEED && baseDistance(b, x, z) <= 0) speed[o] = LANE_SPEED;
      return true;
    });
  }
}

/** Whether (x, z) lies on the lane of a standing open building of `structures` (within `pad` metres of its footprint): no spot to stop or park on. */
export const onLane = (structures, x, z, pad = 0) => (structures ?? []).some((b) => STRUCTURES[b.kind]?.lane && !b.ruin && baseDistance(b, x, z) <= pad);

/** The most live structures of `kind`'s cap group a side may have: RULES.turretCap for the turrets, else the kind's own `cap`. */
export const capOf = (kind) => (STRUCTURES[kind]?.group === 'turret' ? RULES.turretCap : STRUCTURES[kind]?.cap ?? 0);

/** How many live (not ruined) structures of `list` of `side` count against the cap of `kind` (the whole group, or the kind itself). */
export function capCount(list, side, kind) {
  const group = STRUCTURES[kind]?.group;
  let n = 0;
  for (const s of list ?? []) if (s.side === side && !s.ruin && (group ? STRUCTURES[s.kind]?.group === group : s.kind === kind)) n++;
  return n;
}

/** The side's HQ that is no ruin, rising or finished, or null. */
export const hqOf = (match, side) => match.structures.find((s) => s.side === side && s.kind === 'hq' && !s.ruin) ?? null;

/** The side's finished, live building of `kind`, or null. */
export const finishedOf = (match, side, kind) => match.structures.find((s) => s.side === side && s.kind === kind && s.built >= 1 && !s.ruin) ?? null;

/** Whether work on an HQ of `side` ever started (a ruin counts). */
export const everHq = (match, side) => match.structures.some((s) => s.side === side && s.kind === 'hq');

/** How the HQ of `side` stands: 'none' (never placed), 'rising', 'standing' or 'fallen' (and not placed again). */
export function hqState(match, side) {
  const hq = hqOf(match, side);
  return hq ? (hq.built >= 1 ? 'standing' : 'rising') : everHq(match, side) ? 'fallen' : 'none';
}

/** Whether an HQ of `side` fell and no finished one stands: the enemy is shown its vital structures. */
const hqFell = (match, side) => !finishedOf(match, side, 'hq') && match.structures.some((s) => s.side === side && s.kind === 'hq' && s.ruin);

/** Whether `side` has a live Mule. */
export const hasMule = (match, side) => match.tanks.some((t) => t.side === side && t.kind === 'salvage' && t.hp > 0);

/**
 * True while `side` is still in the match: a vital structure (STRUCTURES[kind].vital) that is no ruin, finished or rising. Until its first HQ
 * is finished it also needs a live Mule, as nothing else can finish one or make a Mule; before work on it started the Mule is enough.
 */
export function standing(match, side) {
  const finished = match.structures.some((s) => s.side === side && s.kind === 'hq' && s.built >= 1); // a ruin keeps `built`
  if (!finished && !hasMule(match, side)) return false;
  if (!everHq(match, side)) return true;
  return match.structures.some((s) => s.side === side && !s.ruin && STRUCTURES[s.kind]?.vital);
}

/** The level of the side's finished, live workshop: 0 without one; a running upgrade still counts as level 1. */
export const workshopLevel = (match, side) => finishedOf(match, side, 'workshop')?.level ?? 0;
/** The same for its Tank Works (issue #249). */
export const tankWorksLevel = (match, side) => finishedOf(match, side, 'tankWorks')?.level ?? 0;

/** The full health of structure `s` ({kind, level}): its kind's hp, plus upgradeHp at level 2. */
export function structureMaxHp(s) {
  const rule = RULES.structure?.[s.kind];
  return rule ? rule.hp + (s.level >= 2 ? rule.upgradeHp ?? 0 : 0) : 0;
}

/** The kind a structure of `kind` needs finished first (STRUCTURES[kind].needs, e.g. 'hq'), or null when it has it or needs none. */
export function missingUnlock(match, side, kind) {
  const need = STRUCTURES[kind]?.needs;
  return need && !finishedOf(match, side, need) ? need : null;
}

/** True for the id of a building (a placed structure). */
export const isBuildingId = (id) => id >= STRUCTURE_ID && id < STRUCTURE_END;

/** What placing `kind` costs `side` now and how long it rises, {cost, buildTime}: its first HQ has terms of its own. */
export function placeTerms(match, side, kind) {
  const rule = RULES.structure[kind];
  return kind === 'hq' && !everHq(match, side) ? { cost: rule.firstCost, buildTime: rule.firstBuildTime } : { cost: rule.cost, buildTime: rule.buildTime };
}

/** The quarter turn (0..3, see footprint) that looks from the start point of `side` towards the enemy's: a building's first direction. */
export function frontDir(level, side) {
  const a = baseOf(level, side), b = baseOf(level, 1 - side), dx = b.x - a.x, dz = b.z - a.z;
  return Math.abs(dx) >= Math.abs(dz) ? (dx >= 0 ? 0 : 2) : dz >= 0 ? 1 : 3;
}

/** The centre along one axis of `n` squares nearest to `v`, on the grid whose cell centres start at `min`. */
const snap = (v, min, n) => (n % 2 ? min + Math.round((v - min) / SQUARE) * SQUARE : min + Math.floor((v - min) / SQUARE) * SQUARE + SQUARE / 2);

/** The footprint {x, z, dir, heading, length, width, height} a structure of `kind` ordered at (x, z) with its front to `dir` (0 +x, 1 +z, 2 -x, 3 -z) gets: on whole squares. */
export function footprint(level, kind, x, z, dir = 0) {
  const { length, width, height } = STRUCTURES[kind], along = length / SQUARE, across = width / SQUARE;
  return {
    x: snap(x, level.minX, dir % 2 ? across : along), z: snap(z, level.minZ, dir % 2 ? along : across),
    dir, heading: dir * Math.PI / 2, length, width, height,
  };
}

/** The centres {x, z} of the squares of footprint `fp`. */
export function squaresOf(fp) {
  const hx = (fp.dir % 2 ? fp.width : fp.length) / 2, hz = (fp.dir % 2 ? fp.length : fp.width) / 2, out = [];
  for (let z = fp.z - hz + SQUARE / 2; z < fp.z + hz; z += SQUARE) for (let x = fp.x - hx + SQUARE / 2; x < fp.x + hx; x += SQUARE) out.push({ x, z });
  return out;
}

/** Live (not ruined) structures of `kind` that `side` has. */
export function liveStructures(match, side, kind) {
  let n = 0;
  for (const s of match.structures) if (s.side === side && s.kind === kind && !s.ruin) n++;
  return n;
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
  blockBases({ ...nav, speed: nav.baseSpeed }, structures, blockDistance);
  slowLanes(nav, structures, nav.baseSpeed);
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

/** The blocking props over nav cell `o`: -1 one stands, 1 only felled trees (`felled(id)`), 0 none. */
function propsOver(nav, level, o, felled) {
  const cx = nav.minX + (o % nav.nx) * nav.cell, cz = nav.minZ + Math.floor(o / nav.nx) * nav.cell;
  const { bins } = circleBins(level), r = TANK_RADIUS;
  let over = 0; // a plain loop over the bins round the cell, no callback: this runs per cell of every fall (#92)
  for (let a = Math.floor((cx - r) / BIN); a <= Math.floor((cx + r) / BIN); a++) {
    for (let b = Math.floor((cz - r) / BIN); b <= Math.floor((cz + r) / BIN); b++) {
      const bin = bins.get(a * 65536 + b);
      if (bin) for (let q = 0; q < bin.length; q++) {
        const c = bin[q];
        if (!c.p.blocks) continue;
        const dx = cx - c.x, dz = cz - c.z, rr = c.r + TANK_RADIUS;
        if (dx * dx + dz * dz > rr * rr) continue; // the test forEachCellInCircle blocks with (navgrid.js), exactly; no Math.hypot cost
        if (!felled(c.p.id)) return -1;
        over = 1;
      }
    }
  }
  return over;
}

/** Whether nav cell `o` (blocked now) is blocked only by felled trees (`felled(id)`): open ground, no standing prop circle, no structure, no wreck on it. */
function cellFreed(nav, level, o, felled, structures, wrecks) {
  if (!(nav.bare?.[o] > 0) || nav.dry?.[o] > 0 || nav.sea?.[o] > 0) return false;
  return propsOver(nav, level, o, felled) === 1 && cellClear(nav, o, structures, wrecks);
}

/** Whether no structure and no wreck blocks nav cell `o`. */
function cellClear(nav, o, structures, wrecks) {
  const cx = nav.minX + (o % nav.nx) * nav.cell, cz = nav.minZ + Math.floor(o / nav.nx) * nav.cell;
  for (const s of structures ?? []) if (blockDistance(s, cx, cz) <= TANK_RADIUS) return false;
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

/**
 * Whether `side` may place a structure of `kind` at (x, z) with its front to `dir` now: {ok, reason, cells} (see the header). Pure.
 * `connect: false` skips the 'cut' check (cheap enough for every frame of a drag; the server always makes it). `planned`: the side's buildings
 * ordered and not started ({kind, ...footprint}, jobs.js plannedOf): they keep their place and their doors free as standing ones do.
 */
export function canPlace(match, side, kind, x, z, dir = 0, { connect = true, strict = false, planned = [] } = {}) {
  const shape = Object.hasOwn(STRUCTURES, kind) ? STRUCTURES[kind] : null;
  if (!shape || (side !== 0 && side !== 1) || !Number.isFinite(x) || !Number.isFinite(z) || ![0, 1, 2, 3].includes(dir)) return { ok: false, reason: 'kind', cells: [] };
  const known = knownTo(match, side), { level, nav, structures } = known, gap = strict ? STRICT.minGap : RULES.build.minGap, fp = footprint(level, kind, x, z, dir), squares = squaresOf(fp);
  const no = (reason, test = () => true) => ({ ok: false, reason, cells: squares.filter(test) });
  const round = Math.hypot(fp.length, fp.width) / 2 + gap, maxX = nav.minX + (nav.nx - 1) * nav.cell, maxZ = nav.minZ + (nav.nz - 1) * nav.cell;
  // Off the grid there are no cells to say no.
  if (fp.x - round < nav.minX || fp.z - round < nav.minZ || fp.x + round > maxX || fp.z + round > maxZ) return no('edge', (c) => c.x < nav.minX + gap || c.z < nav.minZ + gap || c.x > maxX - gap || c.z > maxZ - gap);
  if (shape.awayFromEnemy) {
    const foe = baseOf(level, 1 - side), near = RULES.build.enemyStart;
    if (baseDistance(fp, foe.x, foe.z) < near) return no('start', (c) => Math.hypot(c.x - foe.x, c.z - foe.z) < near + SQUARE);
  }
  // Another own building too near is named as such, not as "rocks or trees" (the ground check below counts a building's cells as blocked).
  const near = structures.find((k) => k.side === side && !k.ruin && Object.hasOwn(STRUCTURES, k.kind) && apart(fp, footprint(level, k.kind, k.x, k.z, k.dir ?? 0)) < gap + TANK_RADIUS);
  if (near) return no('building', (c) => baseDistance(footprint(level, near.kind, near.x, near.z, near.dir ?? 0), c.x, c.z) < gap + TANK_RADIUS + SQUARE);
  const region = homeRegion(known, nav, side);
  // The pines this one would fell (not the ones already gone); more than fellMax (a wood) refuse, also for the computer's strict rules.
  const trees = propsUnder(level, fp).trees.filter((t) => !nav.felled?.has(t.id));
  if (trees.length > (strict ? 0 : RULES.build.fellMax)) return no('blocked', (c) => nav.speed[cellIndex(nav, c.x, c.z)] <= 0);
  const gone = new Set(trees.map((t) => t.id)); // felled by this one
  const felled = (id) => gone.has(id) || nav.felled?.has(id);
  let reason = null;
  const cells = [];
  forEachCellInCircle(nav, fp.x, fp.z, round, (o) => {
    const cx = nav.minX + (o % nav.nx) * nav.cell, cz = nav.minZ + Math.floor(o / nav.nx) * nav.cell;
    if (baseDistance(fp, cx, cz) > gap) return true;
    const why = groundReason(nav, o, region);
    if (!why || (why === 'blocked' && trees.length > 0 && cellFreed(nav, level, o, felled, structures, known.wrecks))) return true;
    reason ??= why;
    cells.push({ x: cx, z: cz });
    return true;
  });
  if (reason) return { ok: false, reason, cells };
  const [lo, hi] = baseGroundRange(level, fp);
  if (hi - lo > (strict ? STRICT.maxTilt : RULES.build.maxTilt)) return no('steep');
  const clash = planned.find((b) => apart(fp, b) < gap + TANK_RADIUS);
  if (clash) return no('planned', (c) => baseDistance(clash, c.x, c.z) < gap + TANK_RADIUS + SQUARE);
  // An own unit never refuses the spot: the idle ones step aside for the Mule (jobs.js), the others drive on.
  // An enemy unit the side cannot see does not refuse it either (no oracle through the fog): placing nudges it out (leaveBlocked).
  const inWay = (b) => baseDistance(fp, b.x, b.z) < bodyRadius(b) + TANK_RADIUS;
  const body = match.tanks.find((t) => t.side !== side && t.hp > 0 && t.mode !== 'air' && inWay(t) && seesTank(match, side, t)) ?? known.wrecks.find(inWay); // a wreck it has not seen is no reason either (knownTo; startStructure finds it)
  if (body) return no('unit', (c) => Math.hypot(c.x - body.x, c.z - body.z) < bodyRadius(body) + TANK_RADIUS + SQUARE);
  // The doors, both ways.
  const apron = (b, d) => baseDistance(b, d.x + d.nx * DOOR_OUT, d.z + d.nz * DOOR_OUT) < APRON + gap;
  const doors = (b) => [...(DOORS_OF[b.kind] ?? []).map((_, i) => doorPlane(b, i)), ...laneEnds(b)];
  for (const b of [...structures.filter((k) => k.side === side && !k.ruin), ...planned]) for (const d of doors(b)) if (apron(fp, d)) return no('door', (c) => Math.hypot(c.x - d.x - d.nx * DOOR_OUT, c.z - d.z - d.nz * DOOR_OUT) < APRON + gap + SQUARE);
  for (const o of outsideCells(nav, kind, fp)) if (!(nav.baseSpeed[o] > 0)) return no('door');
  for (const d of doors({ ...fp, kind })) if (planned.some((b) => apron(b, d)) || structures.some((b) => apron(b, d))) return no('door');
  return !connect || staysConnected(known, side, kind, fp) ? { ok: true, reason: null, cells: [] } : no('cut');
}

/** Metres between two footprints (both on the axes: quarter turns); 0 or less when they touch. */
function apart(a, b) {
  const half = (f, along) => ((f.dir % 2 === 0) === along ? f.length : f.width) / 2;
  return Math.max(Math.abs(a.x - b.x) - half(a, true) - half(b, true), Math.abs(a.z - b.z) - half(a, false) - half(b, false));
}

/** The nav cells DOOR_OUT metres outside the doors of a building of `kind` on footprint `fp`. */
function outsideCells(nav, kind, fp) {
  return [...(DOORS_OF[kind] ?? []).map((door, i) => {
    const d = doorPlane({ ...fp, kind }, i), out = DOOR_OUT + (door.face === 0 ? fp.length / 2 - door.u : 0); // the HQ's bay door lies behind its front
    return cellIndex(nav, d.x + d.nx * out, d.z + d.nz * out);
  }), ...laneEnds({ ...fp, kind }).map((d) => cellIndex(nav, d.x + d.nx * DOOR_OUT, d.z + d.nz * DOOR_OUT))];
}

/**
 * The two ends of a building with a `lane` (the repair bay, issue #242) as door planes {x, z, nx, nz, tx, tz}: its back end (the way in) and its front
 * (the way out). They keep an apron as doors do, and the ground before them must be drivable (canPlace 'door'). None for another kind.
 */
export function laneEnds(b) {
  if (!STRUCTURES[b.kind]?.lane) return [];
  const c = Math.cos(b.heading), s = Math.sin(b.heading), h = b.length / 2;
  return [1, -1].map((k) => ({ x: b.x + c * h * k, z: b.z + s * h * k, nx: c * k, nz: s * k, tx: -s * k, tz: c * k }));
}

/** Whether `side` knows of structure `b`: its own, or seen. The page's structures have no `seen`: it only holds what its side knows. */
export const isKnown = (b, side) => b.side === side || (b.seen?.[side] ?? true);

/** Whether `side` knows of wreck `w`: seen (an own unit's wreck is seen by its side where it fell, and forgotten when shoved out of sight; `seen` [side 0, side 1] is set when its spot is seen: seeWrecks). The page's wrecks and the level's scrap have none: known. */
export const wreckKnown = (w, side) => w.seen?.[side] ?? true;

const knownGrids = new WeakMap(); // match -> [side 0's, side 1's] {key, nav, navS}, the last grid knownTo made, and the same without wrecks once asked for

/**
 * The match as `side` knows it, for canPlace: `structures` without the enemy buildings it has not seen, `wrecks` without the ones it has not seen (#261), and `nav` with the ground under
 * those (and under the wrecks) given back and the trees they cleared standing, as on the page of that side. The match itself when there are none.
 */
function knownTo(match, side) {
  const hidden = match.structures.filter((b) => !isKnown(b, side)), unseen = match.wrecks.filter((w) => !wreckKnown(w, side));
  if (!hidden.length && !unseen.length) return match;
  const { level, nav } = match, structures = match.structures.filter((b) => isKnown(b, side)), wrecks = unseen.length ? match.wrecks.filter((w) => wreckKnown(w, side)) : match.wrecks;
  const key = `${hidden.map((b) => b.id)}|${structures.length}|${nav.felled?.size}|${unseen.map((w) => w.id)}|${wrecks.map((w) => `${w.id}@${w.x},${w.z}`)}`;
  if (!knownGrids.has(match)) knownGrids.set(match, [null, null]);
  const grids = knownGrids.get(match);
  if (grids[side]?.key === key) return { ...match, structures, wrecks, nav: grids[side].nav, navS: null };
  const under = (list) => list.flatMap((b) => propsUnder(level, b).trees), kept = new Set(under(structures).map((t) => t.id));
  const trees = under(hidden).filter((t) => !kept.has(t.id) && !match.fallen?.has(t.id)), up = new Set(trees.map((t) => t.id));
  const felled = new Set([...(nav.felled ?? [])].filter((id) => !up.has(id)));
  const grid = { ...nav, felled, speed: Float32Array.from(nav.speed), baseSpeed: Float32Array.from(nav.baseSpeed), region: new Int32Array(nav.region.length) };
  for (const t of trees) for (const c of propColliders(t)) for (const speed of [grid.speed, grid.baseSpeed]) blockCircle({ ...grid, speed }, c.x, c.z, c.r + TANK_RADIUS);
  for (const b of hidden) forEachCellInCircle(nav, b.x, b.z, Math.hypot(b.length, b.width) / 2 + TANK_RADIUS, (o) => {
    if (!blocksCell(nav, b, o) || !cellClear(nav, o, structures, null)) return true;
    const over = propsOver(nav, level, o, (id) => felled.has(id));
    if (over < 0 || (over > 0 && (nav.dry[o] > 0 || nav.sea[o] > 0))) return true; // a felled tree gives no water back (cellFreed)
    grid.baseSpeed[o] = nav.bare[o];
    if (cellClear(nav, o, null, match.wrecks)) grid.speed[o] = nav.bare[o];
    return true;
  });
  if (unseen.length) { // the wrecks it has not seen block nothing: the grid as built plus the ones it knows
    grid.speed.set(grid.baseSpeed);
    for (const w of wrecks) blockCircle(grid, w.x, w.z, bodyRadiusOf(w.kind) + TANK_RADIUS);
  }
  relabelRegions(grid);
  grids[side] = { key, nav: grid, navS: null };
  return { ...match, structures, wrecks, nav: grid, navS: null };
}

/** The grid without wrecks as `side` knows it (knownTo): what its cables are planned on. salvageNav's own when no building is hidden from it. */
export function knownSalvageNav(match, side) {
  const known = knownTo(match, side);
  return known === match ? salvageNav(match) : knownGrids.get(match)[side].navS ??= salvageNav(known);
}

/** The buildings of `list` that block ground on the way `points` ([{x, z}]). */
export function onWay(match, points, list) {
  const { nav } = match, cells = new Set();
  if (!list.length) return [];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i], n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / (nav.cell / 4)));
    for (let k = 0; k <= n; k++) cells.add(cellIndex(nav, a.x + (b.x - a.x) * k / n, a.z + (b.z - a.z) * k / n));
  }
  return list.filter((b) => [...cells].some((o) => o >= 0 && blocksCell(nav, b, o)));
}

/** Whether building `b` blocks nav cell `o` (navgrid.js blockBases). */
const blocksCell = (nav, b, o) => blockDistance(b, nav.minX + (o % nav.nx) * nav.cell, nav.minZ + Math.floor(o / nav.nx) * nav.cell) <= TANK_RADIUS;

/** Why nav cell `o` carries no building joined to `region`: 'water' | 'steep' | 'blocked' | 'unreachable', or null when it does. */
function groundReason(nav, o, region) {
  if (nav.dry[o] > 0 || nav.sea[o] > 0) return 'water';
  if (nav.bare[o] <= 0) return 'steep';
  if (nav.speed[o] <= 0) return 'blocked';
  return nav.region[o] === region ? null : 'unreachable';
}

/** With a building of `kind` on `fp` blocked on a scratch copy of the grid without wrecks: are both start points, the own HQ, the cells outside its doors and every unit that reached the own home still joined? */
function staysConnected(match, side, kind, fp) {
  const { nav } = match, trees = propsUnder(match.level, fp).trees.filter((t) => !nav.felled?.has(t.id)), outside = outsideCells(nav, kind, fp);
  const scratch = { ...nav, speed: Float32Array.from(nav.baseSpeed ?? nav.speed), region: new Int32Array(nav.region.length) };
  if (trees.length) freeCells({ ...scratch, baseSpeed: scratch.speed, felled: new Set([...(nav.felled ?? []), ...trees.map((t) => t.id)]) }, match.level, trees, match.structures); // the trees this one fells give their cells back
  blockBases(scratch, [fp]);
  relabelRegions(scratch);
  const home = homeRegion(match, scratch, side), starts = [side, 1 - side].map((k) => startRegion(scratch, match.level, k));
  if (!home || starts.some((r) => r !== home) || outside.some((o) => scratch.region[o] !== home)) return false;
  // Before, on the same grid without wrecks: a unit cut off only by wrecks gets out once they are picked up, so it counts.
  const before = { ...nav, speed: Float32Array.from(nav.baseSpeed ?? nav.speed), region: new Int32Array(nav.region.length) };
  relabelRegions(before);
  const homeBefore = homeRegion(match, before, side);
  for (const t of match.tanks) {
    if (t.hp <= 0 || (t.exit && !t.exit.arrived)) continue;
    if (baseDistance(fp, t.x, t.z) < bodyRadius(t) + TANK_RADIUS) continue; // an own one steps aside (jobs.js); an enemy's that got here is not seen: no oracle
    const now = planStart(before, t);
    if (!now || regionAt(before, now.x, now.z) !== homeBefore) continue; // cut off by the ground itself: not this building's doing
    const after = planStart(scratch, t);
    if (!after || regionAt(scratch, after.x, after.z) !== home) return false;
  }
  return true;
}

/**
 * A structure of `kind` of `side` starts at (x, z) with its front to `dir` (see the header): the inner step of a Mule's job at the place
 * (jobs.js), not an order of a player (orderBuild). {ok: true, id}, or {ok: false, reason} 'ended' | 'kind' | 'locked' | 'cap' |
 * 'mule' (an HQ without a live Mule) or canPlace's or startStructure's, checked in that order; nothing changes on a refusal. Takes no money:
 * `terms` {cost, buildTime} is what the job paid when its Mule set off (placeTerms then).
 */
export function orderPlace(match, side, kind, x, z, dir, terms) {
  if (match.result) return { ok: false, reason: 'ended' };
  if (!Object.hasOwn(STRUCTURES, kind) || !RULES.structure[kind] || (side !== 0 && side !== 1)) return { ok: false, reason: 'kind' };
  if (missingUnlock(match, side, kind)) return { ok: false, reason: 'locked' };
  if (capCount(match.structures, side, kind) >= capOf(kind)) return { ok: false, reason: 'cap' };
  if (kind === 'hq' && !hasMule(match, side)) return { ok: false, reason: 'mule' };
  const { ok, reason } = canPlace(match, side, kind, x, z, dir);
  if (!ok) return { ok: false, reason };
  return startStructure(match, side, kind, footprint(match.level, kind, x, z, dir), terms);
}

/**
 * Work starts on a structure of `kind` on footprint `fp`, a place canPlace allowed `side`: {ok: true, id}, or {ok: false, reason} with
 * nothing built when an enemy building that side did not know of stops it. canPlace says nothing of those, so this is where they count:
 *   - 'blocked': one stands in the way (on the ground the footprint needs, or in front of its doors). `side` has seen it from now on;
 *   - 'cut': together with the hidden ones it would close the only way (canPlace's 'cut'). Nothing is shown: none is near.
 * Takes no money: the caller pays.
 */
export function startStructure(match, side, kind, fp, { cost, buildTime }) {
  const { nav } = match, gap = RULES.build.minGap, ground = outsideCells(nav, kind, fp);
  forEachCellInCircle(nav, fp.x, fp.z, Math.hypot(fp.length, fp.width) / 2 + gap, (o) => {
    if (baseDistance(fp, nav.minX + (o % nav.nx) * nav.cell, nav.minZ + Math.floor(o / nav.nx) * nav.cell) <= gap) ground.push(o);
    return true;
  });
  const inWay = match.structures.filter((b) => ground.some((o) => blocksCell(nav, b, o)));
  for (const b of inWay) b.seen[side] = true;
  if (inWay.length) return { ok: false, reason: 'blocked' };
  // A wreck the side has not seen lies on the place after all (canPlace did not count it, #261): it is seen from now on, the place is refused as it is for a wreck it knew.
  const at = (o) => [nav.minX + (o % nav.nx) * nav.cell, nav.minZ + Math.floor(o / nav.nx) * nav.cell];
  const lying = match.wrecks.filter((w) => !wreckKnown(w, side) && (baseDistance(fp, w.x, w.z) < bodyRadiusOf(w.kind) + TANK_RADIUS
    || ground.some((o) => { const [cx, cz] = at(o); return Math.hypot(cx - w.x, cz - w.z) <= bodyRadiusOf(w.kind) + TANK_RADIUS; })));
  for (const w of lying) w.seen[side] = true;
  if (lying.length) return { ok: false, reason: 'unit' };
  if (match.structures.some((b) => !isKnown(b, side)) && !staysConnected(match, side, kind, fp)) return { ok: false, reason: 'cut' };
  return { ok: true, id: addStructure(match, side, kind, fp, { cost, buildTime }).id };
}

/** Puts a structure of `kind` on footprint `fp`, rising over `buildTime` seconds, and returns it: the trees under it fall, its cells are blocked, the statistics count it at `cost`. */
export function addStructure(match, side, kind, fp, { cost, buildTime }) {
  const s = {
    id: STRUCTURE_ID + match.nextStructure++, side, kind, ...fp,
    hp: RULES.build.startShare * RULES.structure[kind].hp, built: 0, buildTime, level: 1, upgrade: 0, ruin: false, seen: [side === 0, side === 1], hitAt: null,
    powered: false, // whether it gets power (power.js updatePower)
    builder: null, // the Mule at work on it in this step (jobs.js), null: it does not rise
  };
  if (STRUCTURES[kind].gun) { s.turret = s.heading; s.reload = 0; s.lock = null; } // a turret's head angle (world, as a tank's), reload and locked target (hq_defence.js)
  if (kind === 'plant') s.feeds = 0; // how many buildings it feeds (power.js)
  if (DOORS_OF[kind]) s.build = createRecord(); // its own build queue and exits (build.js)
  if (kind === 'repairBay') s.bay = createBay(); // the unit on it, its queue's numbers, the Mule upgrade (repair.js, issue #242)
  const { trees } = propsUnder(match.level, fp);
  if (trees.length) fellTrees(match, trees);
  match.structures.push(s);
  blockStructure(match, s);
  match.events.push({ type: 'placed', id: s.id, side, kind, x: s.x, z: s.z, heading: s.heading });
  const st = match.stats[side];
  st.builtBy[kind] = (st.builtBy[kind] ?? 0) + 1; st.buildSpent += cost;
  return s;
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
  for (const speed of new Set([nav.speed, nav.baseSpeed, match.navS?.speed])) if (speed) { blockBases({ ...nav, speed }, [s], blockDistance); slowLanes(nav, [s], speed); }
  if (nav.fellTree) blockBases({ ...nav, speed: nav.fellTree }, [s]); // all of it, lane too: no pine stands there // a building's cells are no pine to fell (trees.js)
  relabelRegions(nav);
  if (match.navS) relabelRegions(match.navS);
  for (const t of match.tanks) if (t.hp > 0) leaveBlocked(navOf(match, t), t);
}

/** The live (not ruined) structure with this id, or null. */
export function liveStructure(match, id) {
  for (const s of match.structures) if (s.id === id) return s.ruin ? null : s;
  return null;
}

/** Takes `dmg` off structure `s` (nothing once a ruin); at 0 it becomes a ruin: 'destroyed' and soot. */
export function damageStructure(match, s, dmg, by) {
  if (s.ruin) return;
  if (STRUCTURES[s.kind]?.vital) match.vitalDamage[s.side] += Math.min(dmg, s.hp);
  s.hp -= dmg;
  s.hitAt = match.time;
  if (s.hp > 0) return;
  s.hp = 0; s.ruin = true;
  match.events.push({ type: 'destroyed', id: s.id, side: s.side, kind: s.kind, x: s.x, z: s.z, heading: s.heading, by });
  creditKill(match, by, s); // rank.js (issue #169)
  addSoot(match, s.x, s.z, s.kind === 'hq' ? RULES.soot.hq : RULES.soot.structure);
  if (s.build) producerLost(match, s);
  if (STRUCTURES[s.kind]?.lane) blockStructure(match, s); // the repair bay's ruin blocks its lane too (issue #242): the units in it drive out (leaveBlocked)
}

/** The building `s` with a build queue fell (see the header): its queue refunded but for the unit in progress, the level and the upgrade lost. */
function producerLost(match, s) {
  const b = s.build;
  let refund = 0;
  for (const k of b.queue.slice(1)) refund += RULES.cost[k];
  for (const k of b.ready) refund += RULES.cost[k];
  match.money[s.side] += refund;
  b.queue.length = 0; b.ready.length = 0; b.left = 0;
  s.upgrade = 0; s.level = 1;
}

/** The kinds of building a side can upgrade (issue #249) and the highest level each reaches: the Workshop 3 (level 2, then the Rocket rack), the Tank Works 2. */
export const UPGRADABLE = Object.freeze({ workshop: 3, tankWorks: 2 });

/**
 * The price of the side's next upgrade of a building of `kind` (default the Workshop) at `level`: upgradeCost to level 2; the Workshop's
 * rackCost (the Rocket rack, story 01) to level 3.
 */
export const upgradeCostAt = (level, kind = 'workshop') => (level >= 2 && kind === 'workshop' ? RULES.structure.workshop.rackCost : RULES.structure[kind].upgradeCost);

/**
 * The side upgrades its building of `kind` (see the header; default the Workshop, a side has one of each): the Workshop from level 1 to 2, or at
 * level 2 the Rocket rack to level 3 (story 01: Scorpion volleys of RULES.artillery.rackVolley); the Tank Works from level 1 to 2 (issue #249).
 * {ok: true, id}, or {ok: false, reason} 'ended' | 'invalid' (no such kind, or no finished, live one) | 'max' (at its top level, or an upgrade
 * runs) | 'money', checked in that order; nothing changes on a refusal.
 */
export function orderUpgrade(match, side, kind = 'workshop') {
  if (match.result) return { ok: false, reason: 'ended' };
  const top = Object.hasOwn(UPGRADABLE, kind) ? UPGRADABLE[kind] : 0;
  const s = top ? finishedOf(match, side, kind) : null;
  if (!s) return { ok: false, reason: 'invalid' };
  if (s.level >= top || s.upgrade > 0) return { ok: false, reason: 'max' };
  const cost = upgradeCostAt(s.level, kind);
  if (match.money[side] < cost) return { ok: false, reason: 'money' };
  match.money[side] -= cost;
  s.upgrade = UPGRADE_START;
  match.events.push({ type: 'upgrading', id: s.id, side, kind });
  if (match.stats) match.stats[side].buildSpent += cost;
  return { ok: true, id: s.id };
}

const UPGRADE_START = 1e-6; // the upgrade's first value: > 0 marks it running

/** One step of a running upgrade of `s` (a Workshop or a Tank Works): at 1 the next level ('upgraded'); level 2 adds upgradeHp, the Rocket rack (level 3) none. */
function stepUpgrade(match, s) {
  const rule = RULES.structure[s.kind], rack = s.level >= 2 && s.kind === 'workshop';
  s.upgrade = Math.min(1, s.upgrade + SIM_DT / (rack ? rule.rackTime : rule.upgradeTime));
  if (s.upgrade < 1 - 1e-9) return;
  s.upgrade = 0; s.level = rack ? 3 : 2;
  if (!rack) s.hp += rule.upgradeHp;
  match.events.push({ type: 'upgraded', id: s.id, side: s.side, kind: s.kind, level: s.level });
}

/** One step of work on the unfinished building `s`. */
export function rise(match, s) {
  const { hp } = RULES.structure[s.kind], k = Math.min(1 - s.built, SIM_DT / s.buildTime);
  s.built += k;
  s.hp = Math.min(hp, s.hp + k * hp * (1 - RULES.build.startShare));
  if (s.built < 1 - 1e-9) return;
  s.built = 1;
  match.events.push({ type: 'finished', id: s.id, side: s.side, kind: s.kind });
}

/** Every SEEN_EVERY s: the wrecks a side sees are known to it from then on (`seen`, wreckKnown). One that was moved where it is not seen is not (moveSeen). */
function seeWrecks(match) {
  if (match.time + 1e-9 < (match.wreckSeenAt ?? 0)) return;
  match.wreckSeenAt = match.time + SEEN_EVERY;
  for (const w of match.wrecks) {
    if (!w.seen) continue;
    for (const side of [0, 1]) if (!w.seen[side] && visibleTo(match, side, w.x, w.z)) w.seen[side] = true;
  }
}

/** Wreck `w` was shoved to a new spot: a side that does not see it there does not know where it lies now. */
export function moveSeen(match, w) {
  if (!w.seen) return;
  for (const side of [0, 1]) if (w.seen[side] && !visibleTo(match, side, w.x, w.z)) w.seen[side] = false;
}

/** One step: construction where a Mule works (`builder`, jobs.js; hp grows with progress, 'finished' at 1), upgrades and, every SEEN_EVERY s, what each side has seen. */
export function stepStructures(match) {
  seeWrecks(match);
  const list = match.structures;
  if (!list?.length) return;
  for (const s of list) {
    if (!s.ruin && s.upgrade > 0 && s.powered) stepUpgrade(match, s); // without power it waits where it is (power.js)
    if (!s.ruin && s.built < 1 && s.builder !== null) rise(match, s);
  }
  if (match.time + 1e-9 < (match.seenAt ?? 0)) return;
  match.seenAt = match.time + SEEN_EVERY;
  const shown = [0, 1].map((side) => hqFell(match, side)); // what is left is shown
  for (const s of list) {
    for (const side of [0, 1]) if (!s.seen[side] && ((shown[s.side] && !s.ruin && STRUCTURES[s.kind]?.vital) || footprintSeen(match, side, s))) s.seen[side] = true;
  }
  seeCables(match);
}

/** Whether `side` sees the centre or a corner of the footprint of `s` (also the fog memory's test, fog_memory.js). */
export function footprintSeen(match, side, s) {
  if (visibleTo(match, side, s.x, s.z)) return true;
  const c = Math.cos(s.heading), n = Math.sin(s.heading), hu = s.length / 2, hv = s.width / 2;
  for (const [u, v] of [[hu, hv], [hu, -hv], [-hu, hv], [-hu, -hv]]) {
    if (visibleTo(match, side, s.x + u * c - v * n, s.z + u * n + v * c)) return true;
  }
  return false;
}

const NO_BOXES = [];
const boxCache = new WeakMap(); // match.structures -> {boxes, ruins} (structures never move; the list only grows, and a building falls once)

/** The structures as sight.js boxes {x, z, hw, hd, rot, top}: the footprint, its top `height` above the highest ground under it. A ruin keeps blocking: at its
 * kind's RULES.structure.ruinHeight (the kinds with a ruin model of their own, issue #255), else at its full height. */
export function sightBoxes(match) {
  const list = match.structures;
  if (!list?.length) return NO_BOXES;
  let ruins = 0;
  for (const s of list) if (s.ruin) ruins++;
  let kept = boxCache.get(list);
  if (!kept || kept.boxes.length !== list.length || kept.ruins !== ruins) {
    const top = (s) => (STRUCTURES[s.kind]?.open ? OPEN_FLOOR : s.ruin ? RULES.structure[s.kind]?.ruinHeight ?? s.height : s.height); // an open frame hides nothing (issue #242)
    kept = { ruins, boxes: list.map((s) => ({ x: s.x, z: s.z, hw: s.length / 2, hd: s.width / 2, rot: -s.heading, top: baseGroundRange(match.level, s)[1] + top(s) })) };
    boxCache.set(list, kept);
  }
  return kept.boxes;
}
