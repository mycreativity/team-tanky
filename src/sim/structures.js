// Placed buildings (story 09, squares and the HQ: issue #232): the player buys a structure, places it, it rises over its
// build time, blocks driving and sight, can be shot and leaves a ruin that blocks forever. Pure
// JavaScript (no DOM, no Three.js), part of the match (src/sim/match.js); no randomness, structures
// are handled in match.structures order (by id).
//
// STRUCTURES holds the shapes: {length, width, height, cap, group, gun, needs, vision, vital} (`group` 'turret': both turret kinds share RULES.turretCap, capOf). length runs along the
// heading, width across, both whole squares of SQUARE (2) m; height counts for sight; `cap` live (not ruined) ones per side; `needs` the
// kind that must stand finished first (missingUnlock); `vision` whether a finished one gives its side sight
// (RULES.vision[kind], eye EYE_BASE); `vital` whether it keeps its side in the match (standing): only the HQ since #294. The tunable numbers
// are RULES.structure[kind].{hp, cost, buildTime}. A kind with doors (doors.js DOORS_OF) has a build record `s.build` (build.js).
//
// The HQ (kind 'hq') is a structure as any other, but nobody buys it: the game places a finished one for each side at its base site when a
// duel starts (match.js placeStartHq, issue #294), and it is never rebuilt (orderBuild refuses 'hq'). hqOf: the side's HQ that is no ruin, or
// null; finishedOf: the finished one, which sees and fires (hq_defence.js).
// Once an HQ of a side fell, the enemy is shown its vital structures (`seen`).
//
// Building (issue #294: no Mule): orderBuild pays RULES.structure[kind].cost and the building starts at once where canPlace allows it; it
// rises by itself over its buildTime (stepStructures).
//
// A building that falls (damageStructure): its queue is lost with no refund (issue #295), also the units built and waiting inside. A tank
// driving out keeps driving: the ruin's record steps its trip to the end (build.js).
// match.vitalDamage [side 0, side 1]: the hit points its vital structures lost over the whole match (result.js, the clock).
//
// The HQ extensions (issue #295): 'extWheeled' builds the wheeled kinds, 'extTracked' the tracked ones (kinds.js buyAt). One of each a side
// (cap 1), bought from the HQ menu: orderBuild ignores the point it is given and puts it at its fixed place on the own HQ (extensionSpot: wheeled on
// the HQ's left flank, tracked on its right, seen from behind the HQ looking along its front), with no placing rule but money, the cap and a
// finished HQ. It rises by itself, has its own health and queue (build.js), and can be destroyed and bought again: the new one stands on the
// ruin's place, and the ruin is `replaced` (no longer sent or drawn; it still steps a unit that was driving out of it). No building levels.
// Both places and their door aprons are kept free for them while they are not bought (canPlace 'building' / 'door').
// A Plant and the turrets (`nearHq`) stand with their centre within RULES.build.hqRadius of the own HQ's centre ('far'), also in front of it.
//
// match.structures = [{id, side, kind, x, z, dir, heading, length, width, height, hp, built, buildTime,
// ruin, replaced, seen, hitAt, powered, done, feeds (a Plant), build}]: ids from STRUCTURE_ID (match.nextStructure counts). `dir` 0..3 the quarter turn, heading = dir x 90 degrees.
// `done`: the order in which buildings were finished (power.js stamps it): the most recent stops first when power runs short.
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
//     its beach), 'steep' (too steep or rock), 'blocked' (a prop or building) or 'unreachable' (not joined to the own home, homeRegion);
//   - 'steep': more than RULES.build.maxTilt metres of ground height under the footprint (level.js baseGroundRange; the view levels a pad);
//   - trees (t69): the pines within RULES.build.fellMargin of the footprint (propsUnder) are felled when it is placed, so they do not
//     count as blocked ground; more than RULES.build.fellMax of them (a wood) refuse the spot ('blocked'). Felled ids: nav.felled (a Set; the
//     page derives the same from the structures, syncPlacementGrid and structure_view), their cells come back in nav.baseSpeed
//     from nav.bare (the grid before the props). Small props under a footprint are hidden by the view only. Felled trees give
//     no cover (combat.js amongTrees skips nav.felled; issue #33), and never blocked sight. A pine a building clears is gone in the
//     one tree model too (destruction.js clearTree, issue #77: 'shattered', nothing to show), so no blast breaks it again.
//   - 'unit': no enemy unit the side sees within the footprint plus its body radius plus TANK_RADIUS;
//   - 'building': an own building (not a ruin) within minGap plus a tank's radius of the footprint, named before the ground check;
//   - 'door': a building with doors (doors.js) keeps its apron: every other footprint plus minGap stays APRON metres from the point
//     DOOR_OUT in front of each door, so no unit drives out into a wall. It holds both ways (the new building's doors, and those of
//     every own building that is no ruin), and the ground DOOR_OUT metres outside the new building's doors must be drivable;
//   - 'cut' (only with `connect`: the server's check and the place the player stopped at; not while dragging): with the footprint blocked
//     on a scratch copy of nav.baseSpeed, both sides' start points, the own HQ and the ground outside the new doors
//     are still in one region and every live unit that could reach the own home still can.
// The grid (blockStructure): every cell within TANK_RADIUS of the footprint, in nav.speed and nav.baseSpeed, then the regions and
// every tank's leaveBlocked. Nothing is ever unblocked: a ruin keeps blocking.
//
// Events: {type: 'placed', id, side, kind, x, z, heading}, {type: 'finished', id, side, kind},
// {type: 'destroyed', id, side, kind, x, z, heading, by} (and its soot), 'hit' from combat.js land().

import { RULES } from './rules.js';
import { creditKill } from './rank.js';
import { SIM_DT, bodyRadius, leaveBlocked, planStart } from './drive.js';
import { baseOf, homeRegion, startRegion } from './match.js';
import { addSoot } from './hq.js';
import { refreshFellable } from './trees.js';
import { clearTree } from './destruction.js'; // destruction.js imports circlesNear from here: safe, both are only used inside functions
import { DOORS_OF, doorPlane } from './doors.js';
import { createRecord } from './build.js';
import { extensionsOf } from './loadout.js';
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
  // The HQ extensions (issue #295; tools/sculta/buildings/ext_wheeled, ext_tracked): 5 x 4 squares, a roller door in front (doors.js), on the
  // HQ's flank (extensionSpot). `height` the models' tops (lamp included).
  extWheeled: { length: 10, width: 8, height: 5.6, cap: 1, needs: 'hq', vision: true, extension: true },
  extTracked: { length: 10, width: 8, height: 6, cap: 1, needs: 'hq', vision: true, extension: true },
  // The Plant (issue #234): 5 x 5 squares, makes power (power.js), no doors. Never vital. Near the HQ (`nearHq`, issue #295).
  plant: { length: 10, width: 10, height: 9.8, cap: Infinity, needs: 'hq', vision: true, awayFromEnemy: true, nearHq: true },
  // The turrets (story 05, RULES.structure.gunTurret / rocketTurret): a 4 x 4 m base (tools/blender/kit/buildings.py), 3 m high; `group: 'turret'`
  // counts both kinds against RULES.turretCap; `gun` makes a finished one fire (hq_defence.js stepDefences). Never vital.
  gunTurret: { length: 4, width: 4, height: 3, group: 'turret', needs: 'hq', vision: true, gun: true, nearHq: true },
  rocketTurret: { length: 4, width: 4, height: 3, group: 'turret', needs: 'hq', vision: true, gun: true, nearHq: true },
  // The Airbase, trial version (issue #265; src/sim/air.js): a low pad 7 x 5 squares (the Dragonfly lands on its front part, the fuel tank and the
  // small tower stand on the back strip, render/air_view.js), no doors; it uses power. `trial`: only a match with createMatch {trial: true} builds it.
  airbase: { length: 14, width: 10, height: 0.5, cap: Infinity, needs: 'hq', vision: true, trial: true },
};

/** The two HQ extension kinds (issue #295), wheeled first. */
export const EXTENSIONS = Object.freeze(['extWheeled', 'extTracked']);
/** True for an HQ extension kind. */
export const isExtension = (kind) => STRUCTURES[kind]?.extension === true;

// Where an extension stands on its HQ, in the HQ's frame (u along its heading, v to its right): back walls level, flush against the flank.
const EXT_U = -1, EXT_V = { extWheeled: -12, extTracked: 12 };

/**
 * The fixed place {x, z, dir} of an extension of `kind` on `hq` ({x, z, dir, length, width}): the wheeled one on the HQ's left flank, the tracked one
 * on its right (seen from behind the HQ, looking along its front at the enemy), touching it, its front the same way. On whole squares as the HQ is.
 */
export function extensionSpot(hq, kind) {
  const h = (hq.dir ?? 0) * Math.PI / 2, c = Math.round(Math.cos(h)), n = Math.round(Math.sin(h)), v = EXT_V[kind] ?? 0;
  return { x: hq.x + c * EXT_U - n * v, z: hq.z + n * EXT_U + c * v, dir: hq.dir ?? 0 };
}

/** The extensions `side` has not got standing, as footprints {kind, side, x, z, dir, ...} on its live HQ: kept free for them (canPlace). */
function extensionReserves(match, side, structures) {
  const hq = structures.find((s) => s.side === side && s.kind === 'hq' && !s.ruin);
  if (!hq) return [];
  return EXTENSIONS.filter((k) => STRUCTURES[k] && !structures.some((s) => s.side === side && s.kind === k && !s.ruin)).map((k) => {
    const at = extensionSpot(hq, k);
    return { ...footprint(match.level, k, at.x, at.z, at.dir), kind: k, side, ruin: false };
  });
}

/**
 * Why a `nearHq` kind (the Plant, the turrets) may not stand on footprint `fp` of `side` (issue #295): 'far' (its centre more than
 * RULES.build.hqRadius from the own HQ's centre) or null. Ahead of the HQ is allowed: the door aprons keep the way out free.
 */
export function hqReach(hq, fp) {
  return Math.hypot(fp.x - hq.x, fp.z - hq.z) > RULES.build.hqRadius + 1e-9 ? 'far' : null;
}

/** The most live structures of `kind`'s cap group a side may have: RULES.turretCap for the turrets, RULES.plantCap for the Plants (0: no limit), else the kind's own `cap`. */
export const capOf = (kind) => (STRUCTURES[kind]?.group === 'turret' ? RULES.turretCap : kind === 'plant' && RULES.plantCap > 0 ? RULES.plantCap : STRUCTURES[kind]?.cap ?? 0);

/** How many live (not ruined) structures of `list` of `side` count against the cap of `kind` (the whole group, or the kind itself). */
export function capCount(list, side, kind) {
  const group = STRUCTURES[kind]?.group;
  let n = 0;
  for (const s of list ?? []) if (s.side === side && !s.ruin && (group ? STRUCTURES[s.kind]?.group === group : s.kind === kind)) n++;
  return n;
}

/** The side's HQ that is no ruin, or null. */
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

/** Whether an HQ of `side` fell: the enemy is shown its vital structures. */
const hqFell = (match, side) => match.structures.some((s) => s.side === side && s.kind === 'hq' && s.ruin);

/**
 * True while `side` is still in the match (issue #294): its HQ stands. A side that never had one (a sandbox match, a test) counts as standing.
 */
export function standing(match, side) {
  if (!everHq(match, side)) return true;
  return match.structures.some((s) => s.side === side && !s.ruin && STRUCTURES[s.kind]?.vital);
}

/** The full health of structure `s` ({kind}): its kind's hp. */
export function structureMaxHp(s) {
  return RULES.structure?.[s.kind]?.hp ?? 0;
}

/** The kind a structure of `kind` needs finished first (STRUCTURES[kind].needs, e.g. 'hq'), or null when it has it or needs none. */
export function missingUnlock(match, side, kind) {
  const need = STRUCTURES[kind]?.needs;
  return need && !finishedOf(match, side, need) ? need : null;
}

/** True for the id of a building (a placed structure). */
export const isBuildingId = (id) => id >= STRUCTURE_ID && id < STRUCTURE_END;

/**
 * What building `kind` costs `side` now and how long it rises, {cost, buildTime}: RULES.structure[kind], an HQ extension by extensionCost. Only from the
 * side's own buildings, so the page works out the same price from the list it is sent.
 */
export function placeTerms(match, side, kind) {
  const rule = RULES.structure[kind];
  return { cost: isExtension(kind) ? extensionCost(match, side, kind) : rule.cost, buildTime: rule.buildTime };
}

/**
 * The price of an HQ extension of `kind` for `side` (issue #366, RULES.build): its own, or `nextExtensionCost` next to another one; an HQ without one gets it
 * free where `firstExtension` is on.
 */
function extensionCost(match, side, kind) {
  const { firstExtension, nextExtensionCost } = RULES.build, { cost } = RULES.structure[kind];
  if (!match.structures.some((s) => s.side === side && isExtension(s.kind) && !s.ruin)) return firstExtension > 0 ? 0 : cost;
  return nextExtensionCost > 0 ? nextExtensionCost : cost;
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
 * baseSpeed as built; the known structures blocked into baseSpeed and speed, regions relabelled.
 * `fallen`: the ids of the pines felled by tanks and shells that are down (issue #33): their cells open as the server's.
 */
export function syncPlacementGrid(nav, pristine, structures, level = null, fallen = []) {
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

/** Whether nav cell `o` (blocked now) is blocked only by felled trees (`felled(id)`): open ground, no standing prop circle, no structure on it. */
function cellFreed(nav, level, o, felled, structures) {
  if (!(nav.bare?.[o] > 0) || nav.dry?.[o] > 0 || nav.sea?.[o] > 0) return false;
  return propsOver(nav, level, o, felled) === 1 && cellClear(nav, o, structures);
}

/** Whether no structure blocks nav cell `o`. */
function cellClear(nav, o, structures) {
  const cx = nav.minX + (o % nav.nx) * nav.cell, cz = nav.minZ + Math.floor(o / nav.nx) * nav.cell;
  for (const s of structures ?? []) if (baseDistance(s, cx, cz) <= TANK_RADIUS) return false;
  return true;
}

/** Gives back, in nav.baseSpeed, the cells the felled `trees` (already in nav.felled) blocked alone; `structures` are the ones standing. Pushes each cell given back to `changed`. */
function freeCells(nav, level, trees, structures, changed = null) {
  const felled = (id) => nav.felled.has(id);
  const once = trees.length > 1 ? cellsOnce(nav) : null; // many trees at once (a blast in a wood): each cell once, not once per tree covering it
  for (const t of trees) for (const c of propColliders(t)) {
    forEachCellInCircle(nav, c.x, c.z, c.r + TANK_RADIUS, (o) => {
      if (once && !once(o)) return true;
      if (nav.baseSpeed[o] <= 0 && cellFreed(nav, level, o, felled, structures)) { nav.baseSpeed[o] = nav.bare[o]; changed?.push(o); }
      return true;
    });
  }
}

/**
 * Whether `side` may place a structure of `kind` at (x, z) with its front to `dir` now: {ok, reason, cells} (see the header). Pure.
 * `connect: false` skips the 'cut' check (cheap enough for every frame of a drag; the server always makes it).
 */
export function canPlace(match, side, kind, x, z, dir = 0, { connect = true, strict = false } = {}) {
  const shape = Object.hasOwn(STRUCTURES, kind) ? STRUCTURES[kind] : null;
  if (!shape || (side !== 0 && side !== 1) || !Number.isFinite(x) || !Number.isFinite(z) || ![0, 1, 2, 3].includes(dir)) return { ok: false, reason: 'kind', cells: [] };
  const known = knownTo(match, side), { level, nav, structures } = known, gap = strict ? STRICT.minGap : RULES.build.minGap, fp = footprint(level, kind, x, z, dir), squares = squaresOf(fp);
  const no = (reason, test = () => true) => ({ ok: false, reason, cells: squares.filter(test) });
  const round = Math.hypot(fp.length, fp.width) / 2 + gap, maxX = nav.minX + (nav.nx - 1) * nav.cell, maxZ = nav.minZ + (nav.nz - 1) * nav.cell;
  // Off the grid there are no cells to say no.
  if (fp.x - round < nav.minX || fp.z - round < nav.minZ || fp.x + round > maxX || fp.z + round > maxZ) return no('edge', (c) => c.x < nav.minX + gap || c.z < nav.minZ + gap || c.x > maxX - gap || c.z > maxZ - gap);
  if (shape.nearHq) { // issue #295: the Plant and the turrets stay by the own HQ
    const hq = structures.find((k) => k.side === side && k.kind === 'hq' && !k.ruin);
    const why = hq && hqReach(hq, fp);
    if (why) return no(why);
  }
  if (shape.awayFromEnemy) {
    const foe = baseOf(level, 1 - side), near = RULES.build.enemyStart;
    if (baseDistance(fp, foe.x, foe.z) < near) return no('start', (c) => Math.hypot(c.x - foe.x, c.z - foe.z) < near + SQUARE);
  }
  // Another own building too near is named as such, not as "rocks or trees" (the ground check below counts a building's cells as blocked); the
  // places of the extensions not bought yet count as standing (issue #295).
  const reserved = shape.extension ? [] : extensionReserves(known, side, structures);
  const near = [...structures, ...reserved].find((k) => k.side === side && !k.ruin && Object.hasOwn(STRUCTURES, k.kind) && apart(fp, footprint(level, k.kind, k.x, k.z, k.dir ?? 0)) < gap + TANK_RADIUS);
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
    if (!why || (why === 'blocked' && trees.length > 0 && cellFreed(nav, level, o, felled, structures))) return true;
    reason ??= why;
    cells.push({ x: cx, z: cz });
    return true;
  });
  if (reason) return { ok: false, reason, cells };
  const [lo, hi] = baseGroundRange(level, fp);
  if (hi - lo > (strict ? STRICT.maxTilt : RULES.build.maxTilt)) return no('steep');
  // An own unit never refuses the spot: it is nudged out (leaveBlocked).
  // An enemy unit the side cannot see does not refuse it either (no oracle through the fog): placing nudges it out (leaveBlocked).
  const body = enemyInWay(match, side, fp);
  if (body) return no('unit', (c) => Math.hypot(c.x - body.x, c.z - body.z) < bodyRadius(body) + TANK_RADIUS + SQUARE);
  // The doors, both ways.
  const apron = (b, d) => baseDistance(b, d.x + d.nx * DOOR_OUT, d.z + d.nz * DOOR_OUT) < APRON + gap;
  const doors = (b) => (DOORS_OF[b.kind] ?? []).map((_, i) => doorPlane(b, i));
  for (const b of [...structures.filter((k) => k.side === side && !k.ruin), ...reserved]) for (const d of doors(b)) if (apron(fp, d)) return no('door', (c) => Math.hypot(c.x - d.x - d.nx * DOOR_OUT, c.z - d.z - d.nz * DOOR_OUT) < APRON + gap + SQUARE);
  for (const o of outsideCells(nav, kind, fp)) if (!(nav.baseSpeed[o] > 0)) return no('door');
  for (const d of doors({ ...fp, kind })) if (structures.some((b) => apron(b, d))) return no('door');
  return !connect || staysConnected(known, side, kind, fp) ? { ok: true, reason: null, cells: [] } : no('cut');
}

/** Metres between two footprints (both on the axes: quarter turns); 0 or less when they touch. */
function apart(a, b) {
  const half = (f, along) => ((f.dir % 2 === 0) === along ? f.length : f.width) / 2;
  return Math.max(Math.abs(a.x - b.x) - half(a, true) - half(b, true), Math.abs(a.z - b.z) - half(a, false) - half(b, false));
}

/** The nav cells DOOR_OUT metres outside the doors of a building of `kind` on footprint `fp`. */
function outsideCells(nav, kind, fp) {
  return (DOORS_OF[kind] ?? []).map((door, i) => {
    const d = doorPlane({ ...fp, kind }, i), out = DOOR_OUT + (door.face === 0 ? fp.length / 2 - door.u : 0); // the HQ's bay door lies behind its front
    return cellIndex(nav, d.x + d.nx * out, d.z + d.nz * out);
  });
}

/** Whether `side` knows of structure `b`: its own, or seen. The page's structures have no `seen`: it only holds what its side knows. */
export const isKnown = (b, side) => b.side === side || (b.seen?.[side] ?? true);

const knownGrids = new WeakMap(); // match -> [side 0's, side 1's] {key, nav}, the last grid knownTo made

/**
 * The match as `side` knows it, for canPlace: `structures` without the enemy buildings it has not seen, and `nav` with the ground under
 * those given back and the trees they cleared standing, as on the page of that side. The match itself when there are none.
 */
function knownTo(match, side) {
  const hidden = match.structures.filter((b) => !isKnown(b, side));
  if (!hidden.length) return match;
  const { level, nav } = match, structures = match.structures.filter((b) => isKnown(b, side));
  const key = `${hidden.map((b) => b.id)}|${structures.length}|${nav.felled?.size}`;
  if (!knownGrids.has(match)) knownGrids.set(match, [null, null]);
  const grids = knownGrids.get(match);
  if (grids[side]?.key === key) return { ...match, structures, nav: grids[side].nav };
  const under = (list) => list.flatMap((b) => propsUnder(level, b).trees), kept = new Set(under(structures).map((t) => t.id));
  const trees = under(hidden).filter((t) => !kept.has(t.id) && !match.fallen?.has(t.id)), up = new Set(trees.map((t) => t.id));
  const felled = new Set([...(nav.felled ?? [])].filter((id) => !up.has(id)));
  const grid = { ...nav, felled, speed: Float32Array.from(nav.speed), baseSpeed: Float32Array.from(nav.baseSpeed), region: new Int32Array(nav.region.length) };
  for (const t of trees) for (const c of propColliders(t)) for (const speed of [grid.speed, grid.baseSpeed]) blockCircle({ ...grid, speed }, c.x, c.z, c.r + TANK_RADIUS);
  for (const b of hidden) forEachCellInCircle(nav, b.x, b.z, Math.hypot(b.length, b.width) / 2 + TANK_RADIUS, (o) => {
    if (!blocksCell(nav, b, o) || !cellClear(nav, o, structures)) return true;
    const over = propsOver(nav, level, o, (id) => felled.has(id));
    if (over < 0 || (over > 0 && (nav.dry[o] > 0 || nav.sea[o] > 0))) return true; // a felled tree gives no water back (cellFreed)
    grid.baseSpeed[o] = nav.bare[o];
    grid.speed[o] = nav.bare[o];
    return true;
  });
  relabelRegions(grid);
  grids[side] = { key, nav: grid };
  return { ...match, structures, nav: grid };
}

/** Whether building `b` blocks nav cell `o` (navgrid.js blockBases). */
const blocksCell = (nav, b, o) => baseDistance(b, nav.minX + (o % nav.nx) * nav.cell, nav.minZ + Math.floor(o / nav.nx) * nav.cell) <= TANK_RADIUS;

/** Why nav cell `o` carries no building joined to `region`: 'water' | 'steep' | 'blocked' | 'unreachable', or null when it does. */
function groundReason(nav, o, region) {
  if (nav.dry[o] > 0 || nav.sea[o] > 0) return 'water';
  if (nav.bare[o] <= 0) return 'steep';
  if (nav.speed[o] <= 0) return 'blocked';
  return nav.region[o] === region ? null : 'unreachable';
}

/** With a building of `kind` on `fp` blocked on a scratch copy of the grid: are both start points, the own HQ, the cells outside its doors and every unit that reached the own home still joined? */
function staysConnected(match, side, kind, fp) {
  const { nav } = match, trees = propsUnder(match.level, fp).trees.filter((t) => !nav.felled?.has(t.id)), outside = outsideCells(nav, kind, fp);
  const scratch = { ...nav, speed: Float32Array.from(nav.baseSpeed ?? nav.speed), region: new Int32Array(nav.region.length) };
  if (trees.length) freeCells({ ...scratch, baseSpeed: scratch.speed, felled: new Set([...(nav.felled ?? []), ...trees.map((t) => t.id)]) }, match.level, trees, match.structures); // the trees this one fells give their cells back
  blockBases(scratch, [fp]);
  relabelRegions(scratch);
  const home = homeRegion(match, scratch, side), starts = [side, 1 - side].map((k) => startRegion(scratch, match.level, k));
  if (!home || starts.some((r) => r !== home) || outside.some((o) => scratch.region[o] !== home)) return false;
  // Before, on the same grid.
  const before = { ...nav, speed: Float32Array.from(nav.baseSpeed ?? nav.speed), region: new Int32Array(nav.region.length) };
  relabelRegions(before);
  const homeBefore = homeRegion(match, before, side);
  for (const t of match.tanks) {
    if (t.hp <= 0 || (t.exit && !t.exit.arrived)) continue;
    if (baseDistance(fp, t.x, t.z) < bodyRadius(t) + TANK_RADIUS) continue; // an own one is nudged aside (leaveBlocked); an enemy's that got here is not seen: no oracle
    const now = planStart(before, t);
    if (!now || regionAt(before, now.x, now.z) !== homeBefore) continue; // cut off by the ground itself: not this building's doing
    const after = planStart(scratch, t);
    if (!after || regionAt(scratch, after.x, after.z) !== home) return false;
  }
  return true;
}

/**
 * The side builds a structure of `kind` at (x, z) with its front to `dir` (see the header; issue #294: no Mule, it starts at once and rises by
 * itself). {ok: true, id}, or {ok: false, reason} 'ended' | 'kind' (also the HQ: the game places it, nobody builds one) | 'locked' | 'cap' |
 * 'money' or canPlace's or startStructure's, checked in that order; nothing changes on a refusal. Accepted, it pays RULES.structure[kind].cost.
 */
export function orderBuild(match, side, kind, x, z, dir = 0) {
  if (match.result) return { ok: false, reason: 'ended' };
  if (kind === 'hq' || !Object.hasOwn(STRUCTURES, kind) || !RULES.structure[kind] || (side !== 0 && side !== 1)) return { ok: false, reason: 'kind' };
  if (STRUCTURES[kind].trial && !match.trial) return { ok: false, reason: 'kind' }; // issue #265: the Airbase only in the sandbox
  if (missingUnlock(match, side, kind)) return { ok: false, reason: 'locked' };
  if (capCount(match.structures, side, kind) >= capOf(kind)) return { ok: false, reason: 'cap' };
  const terms = placeTerms(match, side, kind);
  if (match.money[side] < terms.cost) return { ok: false, reason: 'money' };
  if (STRUCTURES[kind].extension) return buildExtension(match, side, kind, terms);
  const { ok, reason } = canPlace(match, side, kind, x, z, dir);
  if (!ok) return { ok: false, reason };
  const r = startStructure(match, side, kind, footprint(match.level, kind, x, z, dir), terms);
  if (r.ok) match.money[side] -= terms.cost;
  return r;
}

/**
 * An extension of `kind` for `side` at its place on the own finished HQ (extensionSpot; orderBuild checked the rest): no placing rule. A ruin of an
 * earlier one there is `replaced`. Pays the cost; {ok: true, id}.
 */
/** A live ground enemy unit of `side` that the side sees and that stands on footprint `fp` (with its body and a tank's margin), or undefined. */
export function enemyInWay(match, side, fp) {
  return match.tanks.find((t) => t.side !== side && t.hp > 0 && t.mode !== 'air' && baseDistance(fp, t.x, t.z) < bodyRadius(t) + TANK_RADIUS && seesTank(match, side, t));
}

function buildExtension(match, side, kind, terms) {
  const hq = finishedOf(match, side, 'hq'), at = extensionSpot(hq, kind), fp = footprint(match.level, kind, at.x, at.z, at.dir);
  if (enemyInWay(match, side, fp)) return { ok: false, reason: 'unit' }; // as canPlace: a seen enemy unit on the spot refuses it; own units are nudged out (addStructure)
  for (const s of match.structures) if (s.side === side && s.kind === kind && s.ruin) s.replaced = true;
  const s = addStructure(match, side, kind, fp, terms); // blockStructure: every tank on it leaves (leaveBlocked)
  match.money[side] -= terms.cost;
  return { ok: true, id: s.id };
}

/**
 * The extensions that start by themselves, free (issue #366, RULES.build): from `firstAfter` seconds on the main one of a side that chose none (with
 * firstExtension 1), from `otherAfter` seconds on every other one that makes something of its loadout (loadout.js extensionsOf). Each kind once: a side
 * that ever had it, a ruin too, gets none.
 */
export function startFreeExtensions(match) {
  const { firstExtension, firstAfter, otherAfter } = RULES.build, due = (at) => at > 0 && match.time + 1e-9 >= at;
  const first = firstExtension === 1 && due(firstAfter), other = due(otherAfter);
  if (!first && !other) return;
  for (const side of [0, 1]) {
    const had = (kind) => match.structures.some((s) => s.side === side && (kind ? s.kind === kind : isExtension(s.kind)));
    if (!finishedOf(match, side, 'hq')) continue;
    for (const [i, kind] of extensionsOf(match.loadouts?.[side]).entries()) if (other ? !had(kind) : i === 0 && !had()) buildExtension(match, side, kind, { ...placeTerms(match, side, kind), cost: 0 });
  }
}

const PLANT_U = -24; // metres behind the HQ (its frame) where a Plant of the start stands: where the computer puts its own (bot_build.js)

/**
 * What stands beside the HQ of `side` from 0:00 (issue #366, RULES.build), finished and whole: with firstExtension 2 the extension most of its loadout
 * needs, with 3 every one that makes something of it; with startPlant a Plant right behind the HQ. With the defaults nothing.
 */
export function placeStartBuildings(match, side) {
  const { firstExtension, startPlant } = RULES.build, hq = hqOf(match, side), c = Math.round(Math.cos(hq.heading)), n = Math.round(Math.sin(hq.heading));
  const sites = extensionsOf(match.loadouts?.[side]).slice(0, Math.max(0, firstExtension - 1)).map((kind) => [kind, extensionSpot(hq, kind)]); // two at most: 2 the first, 3 both
  if (startPlant > 0) sites.push(['plant', { x: hq.x + c * PLANT_U, z: hq.z + n * PLANT_U, dir: hq.dir }]);
  for (const [kind, at] of sites) {
    const s = addStructure(match, side, kind, footprint(match.level, kind, at.x, at.z, at.dir), { cost: 0, buildTime: 1 });
    s.built = 1; s.hp = structureMaxHp(s);
    delete match.stats[side].builtBy[kind]; // not bought, as the HQ (match.js placeStartHq)
  }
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
  if (match.structures.some((b) => !isKnown(b, side)) && !staysConnected(match, side, kind, fp)) return { ok: false, reason: 'cut' };
  return { ok: true, id: addStructure(match, side, kind, fp, { cost, buildTime }).id };
}

/** Puts a structure of `kind` on footprint `fp`, rising over `buildTime` seconds, and returns it: the trees under it fall, its cells are blocked, the statistics count it at `cost`. */
export function addStructure(match, side, kind, fp, { cost, buildTime }) {
  const s = {
    id: STRUCTURE_ID + match.nextStructure++, side, kind, ...fp,
    hp: RULES.build.startShare * RULES.structure[kind].hp, built: 0, buildTime, ruin: false, seen: [side === 0, side === 1], hitAt: null,
    powered: false, // whether it gets power (power.js updatePower)
  };
  if (STRUCTURES[kind].gun) { s.turret = s.heading; s.reload = 0; s.lock = null; } // a turret's head angle (world, as a tank's), reload and locked target (hq_defence.js)
  if (kind === 'plant') s.feeds = 0; // how many buildings it feeds (power.js)
  if (DOORS_OF[kind]) s.build = createRecord(); // its own build queue and exits (build.js)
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
  // The regions as relabelRegions gives them, grown from the changed cells instead of flooded.
  nav.speed.set(nav.baseSpeed);
  relabelRegionsAfterOpening(nav, changed);
}

/** Blocks the structure's cells for good (see the header). */
function blockStructure(match, s) {
  const { nav } = match;
  for (const speed of new Set([nav.speed, nav.baseSpeed])) blockBases({ ...nav, speed }, [s]);
  if (nav.fellTree) blockBases({ ...nav, speed: nav.fellTree }, [s]); // a building's cells are no pine to fell (trees.js)
  relabelRegions(nav);
  for (const t of match.tanks) if (t.hp > 0) leaveBlocked(nav, t);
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
}

/** The building `s` with a build queue fell (see the header): its queue is lost, no refund (issue #295); a unit driving out keeps going. */
function producerLost(match, s) {
  const b = s.build;
  b.queue.length = 0; b.ready.length = 0; b.left = 0;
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

/** One step: construction (every unfinished building rises by itself, issue #294; hp grows with progress, 'finished' at 1) and, every SEEN_EVERY s, what each side has seen. */
export function stepStructures(match) {
  const list = match.structures;
  if (!list?.length) return;
  for (const s of list) if (!s.ruin && s.built < 1) rise(match, s);
  if (match.time + 1e-9 < (match.seenAt ?? 0)) return;
  match.seenAt = match.time + SEEN_EVERY;
  const shown = [0, 1].map((side) => hqFell(match, side)); // what is left is shown
  for (const s of list) {
    for (const side of [0, 1]) if (!s.seen[side] && ((shown[s.side] && !s.ruin && STRUCTURES[s.kind]?.vital) || footprintSeen(match, side, s))) s.seen[side] = true;
  }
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
    const top = (s) => (s.ruin ? RULES.structure[s.kind]?.ruinHeight ?? s.height : s.height);
    kept = { ruins, boxes: list.map((s) => ({ x: s.x, z: s.z, hw: s.length / 2, hd: s.width / 2, rot: -s.heading, top: baseGroundRange(match.level, s)[1] + top(s) })) };
    boxCache.set(list, kept);
  }
  return kept.boxes;
}
