// Combat: attack orders, turrets, shells, hits and misses, craters and scorch marks. Pure JavaScript
// (no DOM, no Three.js), part of the match's step (src/sim/match.js), so the page and the
// Node server fight the same fight. All randomness comes from `match.rng`, drawn in a fixed
// order (tanks by their order in match.tanks), so the same seed and orders give the same
// match. The values come from RULES (src/sim/rules.js); the constants below are the builder's.
//
// Range: a tank's range on level ground is RULES[kind].range. Standing higher than its target
// adds heightBonusPerMetre of it per metre of ground height (sampleHeight) between the two,
// at most heightBonusMax; standing lower takes nothing off. Distances are on the ground plane.
//
// Line of sight (polish task 18; sight.js): a tank fires only at a target it sees, the straight
// line from its muzzle to the target's hull clear of the terrain, the blocking rocks and
// structures; trees do not block (they give cover, below). High ground matters
// twice: more range and a view over crests. Combat asks sees(), which keeps each tank pair's
// answer for SIGHT_EVERY seconds of match time (match.sight, a Map; a pair asked for the first
// time is looked at at once), so a tank looks at most a few times a second at each enemy in
// range. orderAttack and matchBusy ask sight.js directly and never write the cache, so asking
// them cannot change a fight. A tank with an attack order keeps whether it sees its target in
// `sight` (true, false, or null without a target; the page draws the attack ring dashed while
// it is false). Since #501 the side of the shooter must see the unit too (spotted): a gun that reaches further than its own eyes, such as a Viper's (70 m
// against 50) or a Bison's from a hill, needs a scout. Before, it hit units its player could not see.
//
// Aiming and firing, every step, for every live tank (match.tanks order):
//   - Its gun reloads: `reload` counts down to 0 (loaded).
//   - A burst (issue #166, RULES[kind].salvo shots, salvoGap s apart; 1 = single shots as before): the first shot of a burst
//     starts `burst` {left, target} on the tank; the next shots fire when `reload` (set to salvoGap) runs out and the turret still
//     aims at the same target, each with its own hit draw. Rng per shot: the hit draw (one; a miss two more), as always; the
//     reload jitter draw (one) only after the LAST shot of the burst, or when the burst is cut off (target dead, out of range
//     or sight). So a kind with salvo 1 draws exactly as before. Only a kind's own gun bursts:
//     the turrets and the HQ launcher fire single shots; the Scorpion's volley is its salvo, fired by artillery.js.
//     A burst shot also waits for the turret to point within AIM_TOLERANCE of the target, so the real gap can be longer than salvoGap.
//     The burst keeps firing at its own target while that is alive, in range and in sight, even when the auto-pick would now choose a
//     nearer enemy; a tank with an open burst is busy (matchBusy), so the sandbox does not sleep mid-burst.
//     A Fox (issue #429, kinds.js `tubes`) raises its launcher before the first shot of a burst (stepLift): both players see it come.
//   - What it aims at: its ordered target when that is in range and in sight; else the
//     nearest enemy in range and in sight; else (an ordered target out of range or out of
//     sight) it keeps its turret on the ordered target, without firing; else the turret turns
//     back along the hull.
//   - The turret turns at RULES[kind].turretRate rad/s (turnTurret in drive.js). It fires
//     when loaded, the target is in range and the turret points within AIM_TOLERANCE of it.
//     So in range and aimed, a tank fires every `reload` seconds, standing or driving.
//
// A shot (fireShell): the outcome is decided at launch with match.rng: one draw, a hit when
// below the hit chance
//     clamp(accuracy - accuracyFalloff * d / range, 0.1, accuracy), times the target kind's size,
//     times (1 - treeCover) among trees, times 1 - movingDodge * min(1, |target.speed| / dodgeSpeed)  (movingDodge the shooter kind's own `dodge`
//     where it has one: the Viper's missile, issue #341; the Viper's missile also flies straight at minRange and peaks at `arc` x distance at range)
//     (a moving target; polish task 19), times 1 - (1 - moveFire) * min(1, |shooter.speed| / topSpeed)
//     (the shooter driving; issue #165), and never below 0.1 or above 1 in the end,
// accuracy, accuracyFalloff and moveFire the shooter kind's (0.95, 0.5, 1 by default; #170 sets kinds apart), topSpeed its grass speed (topSpeedOf: grass x speedFactor, like dodgeSpeed for
// a target; on mud, damaged or uphill the penalty is smaller, on a road the share clamps at 1);
// a turret or the HQ launcher has no kind rule and keeps 0.95, 0.5 and 1,
// d the distance and `range` the effective range (with the height bonus). The shell leaves
// from the muzzle (RULES muzzleForward along the turret, muzzleHeight above the ground) and
// flies in a straight line at shellSpeed. A hit is aimed HIT_HEIGHT above the ground where the
// target will be when the shell arrives (its velocity over the last step); a miss lands on
// the ground at a point drawn around that spot (two more draws: an angle, and a distance of
// the target's body radius plus MISS_CLEAR plus up to MISS_SPREAD metres), or on the water
// surface (height 0) where the ground there is below WATER_LEVEL (a miss in the water).
// Shells are {id, from: {x, y, z}, to: {x, y, z}, t0, flight, hit, shooter, target, damage, crater}:
// t0 the match time after the step that fired, flight in seconds, so a view draws a shell at
// from + (to - from) * (time - t0) / flight (plus the arc: shellAt; `arc` is the apex height in metres, 0 for a straight flight). The shell lands in the first step that ends at
// or after t0 + flight:
//   - a hit takes RULES[kind].damage (the shooter's kind) times RULES.damageTable[weapon][armour] (issue #164: the shell carries the
//     shooter's kinds.js weapon, the target's armour class or 'building') off the target's hp, wherever the
//     target is by then; a shell with splash > 0 then blasts round where it landed, hit or miss (blast, the same factor per victim); the 'hit' event is at the shell's end, where it was drawn landing.
//     A target already destroyed (by another shell) takes nothing: the shell strikes where it
//     was (a 'hit' with damage 0 there);
//   - a miss on land adds a crater {x, z, r} to match.craters, r the shooter's RULES[kind].crater
//     (kept on the shell when it is fired, as its damage: the shooter may be gone when it
//     lands; CRATER_RADIUS for a shell without one). A crater is a mark on the ground only: it
//     does not change the navigation grid. A miss in the water (ground below WATER_LEVEL)
//     leaves no crater. A miss on land may fell a fellable pine next to it (issue #33, trees.js fellNear:
//     within RULES.trees.shellFell; only a unit's own cannon or mortar shell, trees.js shellFells, `fells` on the shell).
//
// Among trees (builder's definition): at least COVER_TREES blocking trees (`blocks` set, a pine
// or a palm: level.js isTreeKind) stand within COVER_RADIUS metres of the target's centre. The pines are
// sorted into a grid of COVER_RADIUS cells once per level (cached), so a shot looks at the
// trees in 3 x 3 cells, not at all the props. Documented limits: a level changed in place
// keeps its old cover grid, and only the kinds of isTreeKind give cover. A felled pine
// (match.fallen from the moment it begins to fall, nav.felled once a building cleared it) gives none either:
// the grid is the level's, the match's felled sets are passed in.
//
// Destroyed (issue #294): at hp <= 0 the tank leaves match.tanks and leaves nothing that blocks: no wreck, its cells stay drivable.
// It adds a scorch mark {x, z, r} to match.scorch (r = RULES.soot.factor x its bodyRadius; kept the whole match, sent whole in every
// snapshot) and the events {type: 'destroyed', id, side, kind, x, z, heading, by} and {type: 'exploded', id, side, kind, x, z, heading}
// (the view spawns the explosion and the wreckage from it). A helicopter that crashes (issue #265) does the same.
//
// Attack orders (orderAttack): the tanks' `target` is the enemy's id. A target out of sight
// counts as out of range everywhere below: the tank chases until it is in range and sees it.
// A tank with a target:
//   - out of range: it chases. Its firing spot lies ATTACK_RING of its level-ground range
//     from the target, in the direction `attackAngle`. orderAttack gives the angles: one fan
//     centred on the side of the target the group comes from (the line from the target to
//     the group's centre), ATTACK_SPACING metres apart on the light tanks' ring (at most a
//     full circle), handed out in the order the tanks stand around the target. So a group
//     fans out instead of queuing for one spot, and the heavy tanks, whose ring lies farther
//     out, never stand on the line a light tank drives in on (one tank: straight towards
//     itself). A chase plan makes one route search: to the firing spot, or else to the target
//     itself (straight to the target when it is in range but out of sight: the tank drives
//     towards it until it sees it), whichever first snaps (as an order does) to drivable ground in the tank's region
//     within its effective range of the target, less CHASE_END_SPARE (twice ARRIVE: a tank
//     stops up to ARRIVE short of its destination, and the range changes a little with the
//     ground height where it stops). Neither (the target is beyond water, or behind
//     a closed bridge, with no ground in range on this side): it gives up the order, target
//     cleared, a 'halted' event. So a tank never stands waiting out of range of a target it
//     cannot reach. It plans again when it has no route or the target has moved over
//     CHASE_MOVED metres or CHASE_MOVED_SHARE of the distance since (a far target moves a long
//     way before the route changes much), at most once every CHASE_REPLAN seconds. Each plan
//     takes its turn in the match's budget of one route search a step (src/sim/plans.js), so
//     an order to a group starts one chase a step; orderAttack itself plans nothing (it never
//     gives up an order in the same call).
//   - in range: it drives on until braking now would bring it to rest within CHASE_STOP of
//     the range, then brakes to a stop (stopSoon in drive.js) and fires. An attack order
//     given to a tank that is already in range stops it the same way at once: the attack
//     replaces a move order.
//   - a move order (orderMove) ends the attack order; so does the target's destruction (the
//     target and its angle cleared, a tank still chasing brakes to a stop; it does not go back
//     to an earlier move order), and giving up the route (held up too long, drive.js) while
//     the target is out of range. Giving up in range keeps the order: it stands and fires on.
//   - a tank with a target is busy: it does not give way to its own side (match.js).
//
// A building as the target (structures.js, ids from STRUCTURE_ID; the HQ is one): an own, ruined or never seen one is
// 'invalid'. A gun unit also auto-aims at it when no enemy unit is a target (t61); an explicit order always wins. Range
// counts to its footprint (hqGap), not its centre; line of sight is sight.js canSeeBase (the aim
// point just outside the footprint). The firing spots lie ATTACK_RING of the range from the
// footprint's edge (ring radius plus half its length from the centre). Every shell at a building hits,
// with no match.rng draw, aimed at that point at HIT_HEIGHT; land() damages it (structures.js damageStructure).
//
// The base is one whole (issue #385, structures.js): the HQ is the target, its halls are parts of it. An order on a hall is one on its HQ (hq.js targetOf),
// and auto-aim, the soft pick, a burst and a beam only ever hold the HQ's id. What a unit fires at is the nearest part of it that its side knows, in range and in
// sight (partInReach; the parts do not hide each other); range, the chase and the turret count to that part, and the shell flies to it. So a unit on the flank fires
// from its range to the hall there, and does not drive round it. A blast over several parts counts once, by the nearest.
//
// The HQ's launcher and the turrets (hq_defence.js, stepDefences, called at the end of the firing loop) fires
// through the same fireShell with its own rule and muzzle point; its shots carry the building's
// id, and its shells hit tanks as any other (hitChance with RULES.hq.defence.range).
//
// Events (match.events, drained by drainEvents), small plain objects:
//   {type: 'shot', id: shooter, shell, target, x, y, z, to, flight}  x, y, z the muzzle; to
//                                                    and flight as the shell's, at launch
//   {type: 'hit', id: target, shell, x, y, z, dx, dz, damage, hp, shooter}  the shell's end (or where its target died); shooter (not enumerable: never
//                                                    serialised) only on a shell's hit on a unit, for vision.js maskEvent (#167); a building's hit also carries its side and kind
//   {type: 'miss', shell, x, y, z, water}                     where it lands
//   {type: 'crater', x, z, r}                                 right after its miss
//   {type: 'destroyed', id, side, kind, x, z, heading, by}    by: the shooter's id
//
// Indirect fire (issue #139; kinds.js `indirect`, the Beetle): it lobs its shells over cover, so its own line of sight does not
// count. It fires at a unit or a building only while its side sees it now (looks: vision.js seesTank for a unit, visibleTo at a
// building's centre; never the fog memory `b.seen`, so a building seen once and gone into the fog is no target, auto or ordered),
// and never at one nearer than RULES[kind].minRange (a unit's centre distance, a building's gap): it then holds its fire, also on
// an attack order. Chase, soft pick, orderAttack and matchBusy ask the same. Its shells and 'shot' events carry `lob: true`, and each
// shot reveals it to the enemy for RULES[kind].revealTime s (`revealUntil`, as the Scorpion's volley). No extra match.rng draw.
// Issue #167: every gun kind's own shot does the same when its revealTime is above 0 (0: no reveal). Since #501 it is for every gun, so who is shot at sees the shooter.
//
// A tank without a gun (hasGun: RULES[kind].range 0: the Mantis, the Kestrel, the Condor) takes no attack order, never
// aims or fires (its turret follows its hull), has effectiveRange 0, and is shot at like any tank.
//
// The step (match.js): steerAttacks before the tanks drive, stepCombat after: shells land
// first, then every tank aims and fires, then the destroyed tanks explode. matchBusy
// tells the page whether stepping would change anything (always in a duel until its result,
// never after it; result.js).

import { buildBusy } from './build.js';
import { isTreeKind, sampleHeight } from '../world/level.js';
import { WATER_LEVEL, regionAt } from '../world/navgrid.js';
import { ARRIVE, SIM_DT, bodyRadius, brakeDistance, planRoute, planStart, snapOrder, stopSoon, turnTurret } from './drive.js';
import { askPlan } from './plans.js';
import { seesTank, visibleTo } from './vision.js';
import { createBodyGrid, fillBodyGrid } from './body_grid.js';
import { RULES, accuracyFalloffOf, accuracyOf, damageFactor, damageReloadOf, dodgeOf, hurtShare, moveFireOf, revealTimeOf, salvoGapOf, salvoOf, sizeOf, splashFriendlyOf, stealthOfUnit, topSpeedOf } from './rules.js';
import { KINDS, armourOf, hasTubes, digs, holdsPlace, isAmbush, hasArcRamp, hasDrones, isBomber, isAntiAir, isBeam, isIndirect, isManual, isRadar, weaponOf } from './kinds.js';
import { airDefenceBusy, landIntercept, stepAirDefences } from './airdefence.js';
import { AUTO_ARMOUR, ambushBusy, ambushReady, arm, cutWire } from './atgm.js';
import { baseAimPoint, canSee, canSeeBase, muzzleSpot } from './sight.js';
import { hqGap, nearestPart, targetOf } from './hq.js';
import { STRUCTURES, boxesPast, damageStructure, hallsFalling, isBuildingId, isExtension, isKnown, partsOf, sightBoxes, wholeOf } from './structures.js';
import { hqEnemyInRange, stepDefences } from './hq_defence.js';
import { stepArtillery } from './artillery.js';
import { digBusy, dugShare, fromAbove } from './dig.js';
import { roofBusy, roofClass, stepRoofGun } from './roof_gun.js'; // it imports here too: safe, used inside a function only
import { BEAM_SLACK, beamBusy, droneInReach, inTheWay, landBeams, stepBeam } from './laser.js';
import { fellNear, shellFells, treesFalling } from './trees.js';
import { creditKill, rankHit, rankReload } from './rank.js';
import { countDamage } from './stats.js';
import { hqFactor } from './final_phase.js';
import { airborne, isAir, mayAim } from './air.js'; // air.js imports from here too: safe, both are only used inside functions
import { flightsBusy, stepFlights } from './airstrike.js'; // the Vulture (issue #437): the same
import { bombOf, bombsBusy, railBusy, stepBombers } from './bomber.js'; // the Condor (issue #375): the same
import { markOf, owlFor, radarBusy, rangeOf } from './radar.js'; // the Owl (issue #390): the same
import { dronesBusy, rackBusy, stepDrones } from './uav.js'; // uav.js imports from here too: safe, both are only used inside functions

/** Whether `id` is of something that stands still and is hit by every shell: a building. */
const isFixed = (id) => isBuildingId(id);

const TURRET_FIRST = 1e4; // metres a turret is counted nearer than a building without a gun when a unit picks a building to shoot at
const AIM_TOLERANCE = 0.05; // rad; the turret points this close to the target to fire
const BLIND_RADIUS = 3; // metres: the body radius a scorch mark is drawn for when its size would tell the kind (landAtPlace)
const HIT_HEIGHT = 1.3; // metres above the ground where a hit strikes the hull
const MISS_CLEAR = 1; // metres beyond the target's body radius a miss lands at least
const MISS_SPREAD = 5; // metres; a miss lands up to this much farther out
const CRATER_RADIUS = 1.5; // metres, a crater of a shell that carries no radius of its own
const COVER_RADIUS = 8; // metres around the target ...
const COVER_TREES = 3; // ... with at least this many pines: among trees
const ATTACK_RING = 0.8; // a firing spot is this fraction of the level-ground range from the target
const ATTACK_SPACING = 9; // metres between neighbouring firing spots of a group's light tanks
const CHASE_STOP = 0.85; // a chase ends with the tank at rest within this fraction of the range
const CHASE_MOVED = 5; // metres the target moves before a chase is planned again ...
const CHASE_MOVED_SHARE = 0.2; // ... or this share of the distance to it, whichever is more
const CHASE_REPLAN = 1; // seconds between two chase plans of a tank at least
const CHASE_END_SPARE = 2 * ARRIVE; // metres a chase's end lies inside the range at least
const EPS = 1e-6; // seconds; float slack on the reload and the shell's flight
const SIGHT_EVERY = 0.25; // seconds a tank pair's line of sight is kept before it is looked at again

/**
 * Whether tanks of `kind` have a gun that aims by itself and takes attack orders (the Mantis and the Kestrel have none: range 0). The Scorpion
 * (kinds.js `manual`, story 01) counts as none here: it picks and fires by its own rules (artillery.js stepArtillery, autoAim).
 */
export function hasGun(kind) {
  return RULES[kind].range > 0 && !isManual(kind);
}

/**
 * Orders the side's tanks `ids` to attack the enemy tank or building `targetId`. Ids that are not live
 * tanks of that side are ignored (as are repeats). Returns {ok: true}, or {ok: false, reason}:
 * 'ended' once match.result is set, 'invalid' when no id is a live tank with a gun of the side or the
 * target is not a live tank or building of another side; nothing changes then. See the header for what
 * the tanks do.
 */
export function orderAttack(match, side, ids, targetId) {
  if (match.result) return { ok: false, reason: 'ended' };
  const invalid = { ok: false, reason: 'invalid' };
  if (!Array.isArray(ids)) return invalid;
  const target = targetOf(match, targetId);
  if (!target || target.side === side) return invalid;
  if (isFixed(target.id) && !target.seen?.[side]) return invalid; // no fog leak: only a building the side has seen
  const tanks = [];
  for (const id of ids) {
    const t = liveTank(match, id);
    if (t && t.side === side && hasGun(t.kind) && !tanks.includes(t) && mayAim(t.kind, target)) tanks.push(t); // issue #265: a mortar or a Scorpion takes no order on a flying one; one that drives out of its building goes for it once out (#362)
  }
  if (!tanks.length) return invalid;
  attackAngles(target, tanks);
  for (const t of tanks) {
    t.target = target.id; t.pick = null; t.home = null;
    if (t.mark) t.mark = null; // a Viper's waiting shot at a contact (radar.js)
    t.chase = null; t.lost = null;
    // In range: the attack replaces a move order at once. Out of range: the chase is planned
    // in the coming steps, in turn (src/sim/plans.js); until then the tank drives on.
    if (inReach(match, t, target, isIndirect(t.kind) ? sideSees : canLook)) stopSoon(match.nav, t);
  }
  return { ok: true };
}

/**
 * The directions of the firing spots of the tanks attacking `target` (see the header): one
 * fan of angles centred on the side of the target the group comes from, ATTACK_SPACING
 * metres apart on the light tanks' ring (at most a full circle), given out in the order the
 * tanks stand around the target.
 */
function attackAngles(target, tanks) {
  let cx = 0, cz = 0;
  for (const t of tanks) { cx += t.x / tanks.length; cz += t.z / tanks.length; }
  const base = Math.atan2(cz - target.z, cx - target.x);
  const around = (t) => wrapAngle(Math.atan2(t.z - target.z, t.x - target.x) - base);
  const fan = [...tanks].sort((a, b) => around(a) - around(b) || a.id - b.id);
  const step = Math.min(ATTACK_SPACING / ring(target, RULES.light.range), (2 * Math.PI) / fan.length);
  fan.forEach((t, i) => { t.attackAngle = wrapAngle(base + (i - (fan.length - 1) / 2) * step); });
}

/** Metres from `target`'s centre to a firing spot for a gun of `range` (a building: from its edge). */
function ring(target, range) {
  return ATTACK_RING * range + (isBuildingId(target.id) ? target.length / 2 : 0);
}

/**
 * ring() for a base with halls, in direction `a`: as far out as leaves `want` metres to the nearest of its `parts`. Each step goes on by what is short, which never
 * overshoots: no part gets further away faster than the spot moves.
 */
function baseRing(parts, target, a, want) {
  let r = want + target.length / 2;
  for (let i = 0; i < 8; i++) {
    const x = target.x + Math.cos(a) * r, z = target.z + Math.sin(a) * r;
    let least = Infinity;
    for (const p of parts) least = Math.min(least, hqGap(p, x, z));
    if (want - least < 0.5) break;
    r += want - least;
  }
  return r;
}

/** Metres from `from` to `target`: to the footprint for a building (itself, or the part of a base at hand), to the centre for a tank. */
function gap(target, from) {
  return isFixed(target.id) ? hqGap(target, from.x, from.z) : Math.hypot(target.x - from.x, target.z - from.z);
}

/** The part of `o` that counts for unit `t`: of a base the nearest of its HQ and halls that t's side knows (issue #385); a unit or another building is itself. */
const partOf = (match, t, o) => (o.kind === 'hq' ? nearestPart(match, o, t.x, t.z, t.side) : o);

/**
 * The nearest part of building `o` that unit `t` can fire at from where it stands (issue #385): one its side knows, no nearer than `min` metres, nearer than
 * `under`, within `reach` metres (0: its effective range at that part) and in sight (`look`). null: none. A building that is no base is its own only part.
 */
function partInReach(match, t, o, min = 0, under = Infinity, reach = 0, look = looks) {
  const parts = partsOf(match, o), indirect = isIndirect(t.kind);
  let best = null, bd = under;
  for (let k = 0; k < parts.length; k++) {
    const p = parts[k];
    if (p !== o && !indirect && !isKnown(p, t.side)) continue; // a hall its side never saw (an indirect gun: `look` asks the side's vision of now)
    const d = hqGap(p, t.x, t.z);
    if (d >= bd || d < min || d > (reach || effectiveRange(match, t, p)) || !look(match, t, p)) continue;
    best = p; bd = d;
  }
  return best;
}

/** What `t` would strike of its target `o` from where it stands: a unit itself, of a building the part (partInReach); null when nothing of it is in range and in sight. */
function inReach(match, t, o, look = looks) {
  if (isFixed(o.id)) return partInReach(match, t, o, 0, Infinity, 0, look);
  return gap(o, t) <= effectiveRange(match, t, o) && look(match, t, o) ? o : null;
}

function wrapAngle(a) {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

/** Before the tanks drive: every tank with an attack order chases or stops (see the header). */
export function steerAttacks(match) {
  for (const t of match.tanks) {
    if (t.hp <= 0 || !hasGun(t.kind) || isAir(t.kind)) continue; // a flying unit steers itself (air.js)
    if (t.target !== null) follow(match, t);
    else if (t.pick || t.home) softSteer(match, t);
  }
}

const PICK_SKIP = 15; // seconds a target is not picked again after a failed plan or a leash return
const HOME_RETRY = 5; // seconds between two tries to drive home

/** True while `t` drives (or stands) on a soft auto pick or back to its stand spot: it counts as idle (movable, no 'halted'). */
export function isSoft(t) {
  return !!(t.pick || t.home);
}

/** A soft pick ends (match time `now`): the target is not picked again for PICK_SKIP seconds when `skip`. */
export function dropPick(t, now, skip = true) {
  if (t.pick && skip) t.skipPick[t.pick.id] = now + PICK_SKIP;
  t.pick = null;
  for (const id of Object.keys(t.skipPick)) if (t.skipPick[id] <= now) delete t.skipPick[id];
}

/**
 * One idle tank's soft pick (see stepCombat): drives to a firing spot of the picked enemy while the
 * side still sees it and the tank stays inside the leash (a hard cap: it turns back one braking
 * distance early), then home to its stand spot (`home`, kept across cycles, so it never drifts).
 * No order, no 'halted' event; any player or bot order clears both (match.js endAttack).
 */
function softSteer(match, t) {
  const now = match.time;
  if (t.exit && !t.exit.arrived) { t.pick = null; t.home = null; return; }
  const home = t.home ?? (t.home = { x: t.x, z: t.z });
  if (t.pick) {
    const o = targetOf(match, t.pick.id);
    const out = Math.hypot(t.x - home.x, t.z - home.z) + brakeDistance(t.speed, t.kind) + (RULES[t.kind].turnRadius ?? 0) >= RULES.chaseLeash; // wheels need a bend to turn back (#350)
    if (o && inReach(match, t, o)) { if (t.path && !t.pick.braked) { stopSoon(match.nav, t); t.pick.braked = true; } return; } // in range: brake once, stand and fire
    if (!o || out || !(isIndirect(t.kind) ? sideSeesAny(match, t, o) : isBuildingId(o.id) || seesTank(match, t.side, o))) { dropPick(t, now); stopSoon(match.nav, t); }
    else {
      const d = gap(partOf(match, t, o), t), moved = t.pick.at ? Math.hypot(o.x - t.pick.x, o.z - t.pick.z) : Infinity;
      if (now - t.pick.time >= CHASE_REPLAN - EPS && (!t.path || moved > Math.max(CHASE_MOVED, CHASE_MOVED_SHARE * d)) && askPlan(match, t)) {
        if (planChase(match, t, o)) t.pick = { id: o.id, time: now, x: o.x, z: o.z, at: true };
        else { dropPick(t, now); stopSoon(match.nav, t); }
      }
      return;
    }
  }
  // Back to the stand spot.
  if (Math.hypot(t.x - home.x, t.z - home.z) <= 3 * ARRIVE) { if (!t.path) t.home = null; return; }
  if (t.path || now - (t.homeTry ?? -Infinity) < HOME_RETRY - EPS || !askPlan(match, t)) return;
  t.homeTry = now;
  planRoute(match.nav, t, home.x, home.z); // a refused plan keeps `home`: it tries again
}

/**
 * What the attack order of `t` goes for: its target, or the place `t.lost` {id, x, z, side, kind} where that target stood when its side did not see it and a missile of that side
 * at a radar contact was in the air (pinChases). null: nothing left.
 */
const goalOf = (match, t) => (t.target === null ? null : t.lost?.id === t.target ? t.lost : targetOf(match, t.target));

/**
 * Before the shells land: while a missile at a contact (radar.js, issue #401) is in the air, every attack order of its side on an enemy unit that side does not see goes no further than
 * the place where the enemy is now, and ends there. It does not depend on what the missile does, so the way of the unit, its turret, its route and the end of its order are the
 * same after a kill, a hit and a miss. An enemy its side sees again is its target again.
 */
function pinChases(match) {
  const flying = [0, 1].map((side) => match.shells.some((s) => s.contact && s.side === side));
  for (const t of match.tanks) {
    if (t.target === null || isFixed(t.target) || !(t.lost || flying[t.side])) continue;
    const o = targetOf(match, t.target);
    if (o && seesTank(match, t.side, o)) t.lost = null;
    else if (o && flying[t.side] && t.lost?.id !== t.target) t.lost = { id: o.id, x: o.x, z: o.z, side: o.side, kind: o.kind };
  }
}

/** One tank's attack order (see the header). */
function follow(match, t) {
  const target = goalOf(match, t), pinned = target !== null && target === t.lost;
  if (!target) {
    const chasing = t.chase !== null;
    t.target = null; t.attackAngle = null; t.chase = null; t.sight = null;
    if (chasing) stopSoon(match.nav, t);
    return;
  }
  const look = pinned && !isIndirect(t.kind) ? canLook : looks; // a pinned place has the id of its unit: never through the kept answers about that unit
  const hit = inReach(match, t, target, look), o = hit ?? partOf(match, t, target); // the part it can fire at, else the nearest
  const d = gap(o, t), range = effectiveRange(match, t, o);
  if (pinned && hit) { t.target = null; t.attackAngle = null; t.chase = null; t.sight = null; t.lost = null; stopSoon(match.nav, t); return; } // it is there and its side sees no enemy: the order ends
  t.sight = hit !== null || look(match, t, o);
  if (d > range || !t.sight) {
    const since = t.chase ? match.time - t.chase.time : Infinity;
    const moved = t.chase ? Math.hypot(target.x - t.chase.x, target.z - t.chase.z) : Infinity;
    if (since >= CHASE_REPLAN - EPS && (!t.path || moved > Math.max(CHASE_MOVED, CHASE_MOVED_SHARE * d)) && askPlan(match, t)) {
      chase(match, t, target);
    }
  } else if (t.chase && d - brakeDistance(t.speed, t.kind) <= range * CHASE_STOP) {
    t.chase = null;
    stopSoon(match.nav, t);
  }
}

/**
 * Plans the chase of `target` with one route search (the caller has the budget): to the
 * tank's firing spot, or to the target itself, whichever first snaps to drivable ground in
 * the tank's region within effective range of the target. Neither: gives up the order.
 */
function planChase(match, t, target) {
  return planChaseOn(match, match.nav, t, target);
}

function planChaseOn(match, nav, t, target) {
  const { level } = match, range = RULES[t.kind].range;
  const from = planStart(nav, t);
  const region = from ? regionAt(nav, from.x, from.z) : 0;
  const parts = isFixed(target.id) ? partsOf(match, target).filter((o) => o === target || isKnown(o, t.side)) : [target]; // of a base every part counts (issue #385)
  const usable = (x, z) => {
    const p = snapOrder(nav, region, x, z);
    if (!p.ok) return null;
    const h = sampleHeight(level, p.x, p.z);
    // A tank stops within ARRIVE of its destination, so the end needs that much to spare.
    return parts.some((o) => gap(o, p) <= rangeOver(range, h - sampleHeight(level, o.x, o.z)) - CHASE_END_SPARE) ? p : null;
  };
  const a = t.attackAngle ?? Math.atan2(t.z - target.z, t.x - target.x), near = partOf(match, t, target);
  const r = parts.length > 1 ? baseRing(parts, target, a, ATTACK_RING * range) : ring(target, range);
  // In range but out of sight: straight towards the target until it comes into view.
  const hidden = gap(near, t) <= effectiveRange(match, t, near);
  const p = (hidden ? null : usable(target.x + Math.cos(a) * r, target.z + Math.sin(a) * r))
    ?? usable(near.x, near.z) ?? (near === target ? null : usable(target.x, target.z));
  return !!p && planRoute(nav, t, p.x, p.z).ok;
}

/** An attack order's chase: plans the route, or gives the order up ('halted'). */
function chase(match, t, target) {
  if (planChase(match, t, target)) {
    t.chase = { x: target.x, z: target.z, time: match.time };
    return;
  }
  t.target = null; t.attackAngle = null; t.chase = null; t.sight = null;
  stopSoon(match.nav, t);
  t.haltedAt = match.time;
  match.events.push({ type: 'halted', id: t.id });
}

/**
 * True while `t` has an attack target that is alive, in its range and in sight. The match keeps
 * the attack order of a tank that gives up its route there (it stands and fires on).
 */
export function attackInRange(match, t) {
  const target = goalOf(match, t);
  return !!target && inReach(match, t, target, target === t.lost && !isIndirect(t.kind) ? canLook : looks) !== null;
}

/**
 * Whether `t` sees `o` now (sight.js canSee), kept per pair for
 * SIGHT_EVERY seconds of match time in match.sight (see the header).
 */
export function sees(match, t, o) {
  const cache = match.sight ?? (match.sight = new Map());
  const key = sightKey(t, o), kept = cache.get(key);
  if (kept && match.time - kept.at < SIGHT_EVERY - EPS) return kept.clear;
  const clear = canLook(match, t, o);
  if (kept) { kept.at = match.time; kept.clear = clear; } else cache.set(key, { at: match.time, clear });
  return clear;
}

/**
 * Whether `t` may fire at `o` as far as seeing goes: an indirect shooter (kinds.js `indirect`, the Beetle) asks whether its side
 * sees `o` now (sideSees), any other one whether it sees `o` itself (sees, cached).
 */
export function looks(match, t, o) {
  return isIndirect(t.kind) ? sideSees(match, t, o) : sees(match, t, o) && spotted(match, t, o);
}

/**
 * Whether a unit `t` has a clear line to is one its side sees now (issue #501: a direct gun fires at nothing its player does not see; a Viper reaches 70 m and sees 50). With a clear line
 * its own sight radius settles it; past that somebody else of its side must see `o`. A building: as before, its own rules (`seen`).
 */
export function spotted(match, t, o) {
  if (isFixed(o.id) || o.side === t.side) return true;
  const r = (RULES.vision[t.kind] ?? 0) * stealthOfUnit(o);
  return (t.x - o.x) ** 2 + (t.z - o.z) ** 2 <= r * r || seesTank(match, t.side, o);
}

/** Whether the side of `t` sees `o` now (vision.js; a building, or the part of a base at hand, at its centre): never the fog memory `b.seen`, never cached. */
function sideSees(match, t, o) {
  return isFixed(o.id) ? visibleTo(match, t.side, o.x, o.z) : seesTank(match, t.side, o);
}

/** sideSees for a target: of a base any part of it (issue #385). */
const sideSeesAny = (match, t, o) => (isFixed(o.id) ? partsOf(match, o).some((p) => sideSees(match, t, p)) : sideSees(match, t, o));

const KEY_SHIFT = 2 ** 21, KEY_OFFSET = 2 ** 20; // ids from -2^20 to 2^20 - 1 (HQs, tanks, structures, mines) fit one key

/** The cache key of a pair: any shooter id below 2^20 and any target id in [-2^20, 2^20) (an HQ, a tank, a structure). */
export function sightKey(t, o) {
  return t.id * KEY_SHIFT + (o.id + KEY_OFFSET);
}

/** The two ids of a sight key: [shooter, target]. */
export function sightKeyIds(key) {
  return [Math.floor(key / KEY_SHIFT), (key % KEY_SHIFT) - KEY_OFFSET];
}

/** sight.js for `o` a tank or a building (of a base: the part at hand), uncached; placed buildings block the line, but not the other parts of the same base. */
function canLook(match, t, o) {
  return isBuildingId(o.id) ? canSeeBase(match.level, t, o, boxesPast(match, o)) : canSee(match.level, t, o, sightBoxes(match));
}

/** Whether `t` sees `o`: the kept answer when there is one, else sight.js; never writes the cache. */
function seesNow(match, t, o) {
  const kept = match.sight?.get(sightKey(t, o));
  return kept ? kept.clear : canLook(match, t, o);
}

const combatGrid = createBodyGrid(); // stepCombat's grid of the live tanks, filled again every step
const GRID_SLACK = 1; // metres added to a grid query's radius (rounding)
const beamNear = []; // stepCombat: the enemy units in reach that the Gecko at hand and its side see, for laser.js inTheWay (#373)

/** After the tanks drove: shells land, tanks aim and fire, the destroyed explode. */
export function stepCombat(match) {
  const { level, events } = match;
  const now = match.time + SIM_DT;
  const dead = [], beams = []; // beams: the damage of the Geckos' beams due in this step (issue #349, laser.js)

  // The Mantises fire at the rockets and shells over their circles (issue #246, airdefence.js), before any shell lands.
  stepAirDefences(match);
  if (match.shells.length) pinChases(match);
  // Shells whose flight ends in this step land; one a Mantis destroyed in the air (`downed`) is dropped and lands nowhere.
  if (match.shells.length) {
    let keep = 0, downed = false;
    for (const s of match.shells) {
      if (s.downed) { downed = true; continue; }
      if (now < s.t0 + s.flight - EPS) match.shells[keep++] = s;
      else if (s.aa) { landIntercept(match, s); downed = true; }
      else land(match, s, dead);
    }
    match.shells.length = keep;
    if (downed) { keep = 0; for (const s of match.shells) if (!s.downed) match.shells[keep++] = s; match.shells.length = keep; }
  }
  // The Condors (issue #375, bomber.js): a destroyed loaded truck explodes, launches, their drones fly and strike.
  stepBombers(match, dead);
  stepFlights(match, dead); // the Vultures (issue #437, airstrike.js): they fly on, their bombs land
  // The Kestrels' drones (issue #263, uav.js): orders sent, legs flown, dives strike; the Hares fire at drones in reach (before their own guns).
  stepDrones(match, dead);

  // Every live tank reloads, aims and fires.
  const live = match.tanks.filter((t) => t.hp > 0);
  const buildings = match.structures;
  const ground = live.map((t) => sampleHeight(level, t.x, t.z));
  // The live tanks in a grid (body_grid.js, issue #132): a tank looks only at those within its reach, in the order of `live`.
  // Nothing in this loop moves a tank or changes what a side sees, so visibleTo of a live tank is worked out once per side.
  const grid = fillBodyGrid(combatGrid, live), ids = grid.out;
  const index = new Map();
  for (let j = 0; j < live.length; j++) index.set(live[j].id, j);
  const inView = [new Int8Array(live.length), new Int8Array(live.length)]; // per side: 0 not asked yet, 1 seen, -1 not
  const seesLive = (side, j) => {
    const o = live[j];
    if ((side !== 0 && side !== 1) || o.side === side || o.revealUntil > match.time) return true; // seesTank's own rules (a Scorpion's reveal can start in this loop)
    if (inView[side][j] === 0) inView[side][j] = visibleTo(match, side, o.x, o.z, stealthOfUnit(o)) ? 1 : -1;
    return inView[side][j] === 1;
  };
  for (let i = 0; i < live.length; i++) {
    const t = live[i], rule = RULES[t.kind], indirect = isIndirect(t.kind), minRange = rule.minRange ?? 0, ambush = isAmbush(t.kind); // ambush: the Viper (issue #262, atgm.js)
    if (isAntiAir(t.kind)) continue; // the Mantis: airdefence.js stepAirDefences above (no gun for the ground)
    if (isManual(t.kind)) { stepArtillery(match, t); continue; } // the Scorpion: its pod and its volley at an ordered point (artillery.js)
    if (!hasGun(t.kind)) { turnTurret(t, t.heading, rule.turretRate); continue; } // no gun: the turret follows the hull
    t.reload = Math.max(0, t.reload - SIM_DT);
    if (isAir(t.kind) && (!airborne(t) || t.homing || t.dry)) { turnTurret(t, t.heading, rule.turretRate); continue; } // issue #265: it fires only in the air, never on its way home
    const mark = t.mark ? markOf(match, t) : null; // a Viper ordered to fire at a contact (issue #390, radar.js): at that place and nothing else
    if (mark) {
      const left = turnTurret(t, Math.atan2(mark.z - t.z, mark.x - t.x), rule.turretRate);
      if (t.reload <= EPS && left <= AIM_TOLERANCE && ambushReady(match, t)) { arm(t, fireAtPlace(match, t, mark)); t.mark = null; }
      continue;
    }
    let aim = null, ordered = null, best = Infinity, part = null; // part: of a building in `aim` the part it fires at (issue #385), else null
    const beam = isBeam(t.kind);
    beamNear.length = 0;
    const heavyFirst = KINDS[t.kind].heavyFirst === true, sightR = RULES.vision[t.kind] ?? 0;
    const to = t.target === null ? undefined : index.get(t.target);
    if (to !== undefined && live[to].side !== t.side && !(live[to].exit && !live[to].exit.arrived)) ordered = live[to]; // at any distance
    if (t.target !== null && t.lost?.id === t.target) ordered = t.lost; // its turret points where it goes (pinChases)
    const owl = ambush ? owlFor(match, t) : null; // a set-up Viper with an Owl reaches further (issue #390, radar.js rangeOf)
    const reachMax = (owl ? Math.max(rule.range, rule.radarRange) : rule.range) * (1 + RULES.heightBonusMax);
    const n = grid.query(t.x, t.z, reachMax + GRID_SLACK);
    for (let k = 0; k < n; k++) {
      const j = ids[k], o = live[j];
      if (o.side === t.side || (o.exit && !o.exit.arrived)) continue; // nobody shoots a unit inside the bay
      if (!mayAim(t.kind, o)) continue; // issue #265: a flying one, out of reach of mortars and the Scorpion
      const d = Math.hypot(o.x - t.x, o.z - t.z);
      if (d > reachMax || d < minRange) continue;
      if (d > rangeOver(rule.range, ground[i] - ground[j]) && !(owl && d <= rangeOver(rangeOf(match, t, o, owl), ground[i] - ground[j]))) continue;
      if (!(indirect ? seesLive(t.side, j) : sees(match, t, o) && (d <= sightR * stealthOfUnit(o) || seesLive(t.side, j)))) continue; // spotted(), with the side's sight worked out once (#501)
      if (beam && seesLive(t.side, j)) beamNear.push(o); // not a hidden Viper: the beam's target is told to the page
      if (o.id === t.target) { aim = o; best = -1; } // the ordered target first
      else if (ambush) { const w = AUTO_ARMOUR[armourOf(o.kind)]; if (w && w * 1e4 + d < best) { aim = o; best = w * 1e4 + d; } } // the Viper: heavy, then medium armour only
      else if (heavyFirst) { const w = roofClass(o) * -1e4 + 2e4; if (w + d < best) { aim = o; best = w + d; } } // the Bear's large gun (#433): the thickest armour first, the nearest of it
      else if (d < best) { aim = o; best = d; }
    }
    // An ordered building: in range and in sight it is the target before any tank.
    const hq = t.target !== null && isFixed(t.target) ? targetOf(match, t.target) : null;
    if (hq) {
      ordered = hq;
      const p = partInReach(match, t, hq, minRange);
      if (p) { aim = hq; part = p; }
    }
    // No enemy unit to shoot and no order: the nearest enemy building it has seen (one under construction too) in range and sight.
    if (!aim && t.target === null && !ambush) { // (a Viper shoots at a building only on an order)
      let bd = Infinity;
      for (const b of buildings) {
        if (b.side === t.side || b.hp <= 0 || b.ruin || isExtension(b.kind) || (!indirect && !b.seen[t.side])) continue; // a hall is no target of its own: its HQ is in the list; an indirect shooter: looks asks the side's vision now instead
        const first = STRUCTURES[b.kind]?.gun && b.built >= 1 ? TURRET_FIRST : 0; // a finished turret shoots back: it counts before the Plant or the base
        const p = partInReach(match, t, b, minRange, bd + first);
        if (!p) continue;
        aim = b; part = p; bd = gap(p, t) - first;
      }
    } else if (aim && t.pick && !isBuildingId(aim.id) && aim.id !== t.pick.id) { t.pick = null; stopSoon(match.nav, t); } // a unit in range takes priority over a chase
    // Idle and nothing in range: pick the nearest enemy the side sees within the leash (units before buildings, not one given up lately); steerAttacks drives, and brings it back.
    if (!aim && t.target === null && !t.pick && !t.path && !(t.exit && !t.exit.arrived) && RULES.chaseLeash > 0 && !isAir(t.kind) && !ambush && !holdsPlace(t.kind)) { // a flying unit chases nothing by itself, a Viper keeps its ambush, a Heron its place
      const reach = rule.range + RULES.chaseLeash;
      let pick = null, pd = Infinity;
      const n = grid.query(t.x, t.z, reach + GRID_SLACK); // the live tanks that may be within the leash
      for (let k = 0; k < n; k++) {
        const j = ids[k], o = live[j];
        if (o.side === t.side || o.hp <= 0 || o.ruin || (o.exit && !o.exit.arrived) || (t.skipPick[o.id] > match.time)) continue;
        if (!mayAim(t.kind, o)) continue; // issue #265
        if (!seesLive(t.side, j)) continue; // the side's fog, no peeking
        const d = gap(o, t);
        if (d >= pd || d > reach || d < minRange || !(indirect || sees(match, t, o))) continue; // indirect: seesLive above is its sight
        pick = o; pd = d;
      }
      if (!pick) {
        for (const o of buildings) {
          if (o.side === t.side || o.hp <= 0 || o.ruin || isExtension(o.kind) || (t.skipPick[o.id] > match.time)) continue;
          if (!indirect && !o.seen[t.side]) continue; // the side's fog, no peeking (indirect: looks, the side's vision now)
          const p = partInReach(match, t, o, minRange, pd, reach);
          if (p) { pick = o; pd = gap(p, t); }
        }
      }
      if (pick) { t.pick = { id: pick.id, time: -Infinity }; t.home ??= { x: t.x, z: t.z }; }
    }
    const held = t.burst ?? (t.beam && !(aim && aim.id === t.target) ? t.beam : null); // a beam too (issue #349), but an order in reach takes it over
    if (held && aim?.id !== held.target) { // a burst keeps its own target while that stays valid (alive, in range and sight); a nearer pick does not cut it
      const j = index.get(held.target), b = j !== undefined ? live[j] : isFixed(held.target) ? targetOf(match, held.target) : null;
      if (b && isFixed(b.id)) { const p = b.side !== t.side && b.hp > 0 ? partInReach(match, t, b, minRange) : null; if (p) { aim = b; part = p; } }
      else {
        const d = b ? gap(b, t) : Infinity;
        if (b && b.side !== t.side && b.hp > 0 && !(b.exit && !b.exit.arrived) && d <= effectiveRange(match, t, b) && d >= minRange && mayAim(t.kind, b) && looks(match, t, b)) aim = b;
      }
    }
    const drone = beam && !(aim && aim.id === t.target) ? droneInReach(match, t) : null; // a Gecko burns drones down by itself (#349), but not off an ordered target
    if (drone) aim = drone;
    if (!aim || !isFixed(aim.id)) part = null; // a unit or a drone took over
    const at = ambush && t.deploy !== 2 ? null : part ?? aim ?? (ordered && partOf(match, t, ordered)); // a Viper's launcher turns only set up; folded it points ahead
    const left = turnTurret(t, at ? Math.atan2(at.z - t.z, at.x - t.x) : t.heading, rule.turretRate);
    if (beam) {
      const struck = aim && !drone ? inTheWay(t, aim, beamNear, part ?? aim) : aim; // an enemy that drove into the beam catches it (#373)
      const on = aim !== null && t.beam !== null && (t.beam.target === aim.id || t.beam.target === struck.id);
      stepBeam(match, t, aim && left <= (on ? BEAM_SLACK : AIM_TOLERANCE) ? struck : null, beams, drone !== null, struck === aim ? part : null);
      continue;
    }
    if (t.burst && (!aim || aim.id !== t.burst.target)) endBurst(match, t, rule); // the burst's target died or left range or sight (held above)
    const tubes = hasTubes(t.kind);
    if (tubes) stepLift(t, rule, aim !== null && (t.burst !== null || t.reload <= EPS));
    if (aim && t.reload <= EPS && left <= AIM_TOLERANCE && (!ambush || ambushReady(match, t)) && (!tubes || t.unfold >= 1) && (!digs(t.kind) || t.deploy === 2)) { // an Armadillo fires only dug in (dig.js)
      const shell = fireShell(match, t, aim, rule, null, part);
      if (ambush) arm(t, shell); // its missile, on a wire (atgm.js)
    }
    if (t.roofGun) stepRoofGun(match, t, live, ground, i, grid); // the Bear's second gun, after its first (#433)
  }

  landBeams(match, beams, dead);
  stepDefences(match);

  // The destroyed explode (see the header): no wreck, a scorch mark. Each event carries the unit's own stealth at its death, not enumerable (never sent, as a
  // hit's shooter): vision.js maskEvent tells the enemy of a set-up Viper's death only where it would have seen the Viper (issue #262).
  const destroyedEvent = (t, by, bySide) => Object.defineProperties({ type: 'destroyed', id: t.id, side: t.side, kind: t.kind, x: t.x, z: t.z, heading: t.heading, ...(by !== undefined && { by }) }, { stealth: { value: t.revealUntil > match.time ? null : stealthOfUnit(t) }, bySide: { value: bySide } }); // revealed by a shot: seen anywhere (null)
  if (dead.length) {
    for (const { tank: t, by, bySide, blind } of dead) {
      events.push(destroyedEvent(t, by, bySide)); // bySide: only a Condor's blast sets it (bomber.js), not enumerable either
      explode(match, t, blind);
      bombOf(match, t); // a loaded Condor blows up in one of the next steps (bomber.js)
      if (!isAir(t.kind)) cutWire(match, t); // a Viper's missile in the air misses (atgm.js)
      creditKill(match, by, t); // the last hit's shooter (rank.js, issue #169)
    }
    // Forget the lines of sight of the destroyed (ids are never reused).
    if (match.sight) {
      for (const key of match.sight.keys()) {
        const [a, b] = sightKeyIds(key);
        if (dead.some(({ tank }) => tank.id === a || tank.id === b)) match.sight.delete(key);
      }
    }
    let keep = 0;
    for (const t of match.tanks) if (t.hp > 0) match.tanks[keep++] = t;
    match.tanks.length = keep;
  }
}

/**
 * Destroyed unit `t` explodes (issue #294): its scorch mark {x, z, r} goes on match.scorch and the event {type: 'exploded', id, side, kind, x,
 * z, heading} with it, told as 'destroyed' is (vision.js maskEvent). Nothing blocks: the grid is not touched. The mark is the unit's
 * position and RULES.soot.factor x its kind's body radius (`blind`: the side that killed it at a contact without seeing it, landAtPlace), so a page that hears the event and one that joins later (the snapshot's scorch) draw the same mark.
 */
export function explode(match, t, blind = undefined) {
  const mark = { x: t.x, z: t.z, r: RULES.soot.factor * bodyRadius(t) };
  if (blind !== undefined) Object.defineProperty(mark, 'blind', { value: { side: blind, until: match.time + RULES.radar.turn, r: RULES.soot.factor * BLIND_RADIUS } }); // killed at a contact by `blind`, which does not see it: fog_memory.js
  const stealth = t.revealUntil > match.time ? null : stealthOfUnit(t);
  // Who died and how well hidden: not enumerable (never sent, a mark is [x, z, r]); the fog memory tells each side only the marks of deaths it saw (vision.js unitDeathSeen, issue #296).
  Object.defineProperties(mark, { side: { value: t.side }, kind: { value: t.kind }, stealth: { value: stealth } });
  match.scorch.push(mark);
  const e = { type: 'exploded', id: t.id, side: t.side, kind: t.kind, x: t.x, z: t.z, heading: t.heading };
  Object.defineProperty(e, 'stealth', { value: stealth }); // as 'destroyed': told where the enemy would have seen it
  match.events.push(e);
}

/** A shell lands (see the header); a target it destroys goes on `dead`; a splash shell then blasts round the landing point. */
export { land as landShell }; // a Kestrel's drone ends its dive as a shell that lands (issue #263, uav.js)
function land(match, s, dead) {
  if (s.wire) { const v = liveTank(match, s.shooter); if (v && v.wire === s.id) v.wire = null; } // a Viper's missile is down: its wire is free (atgm.js)
  if (s.contact && !s.cut) { landAtPlace(match, s, dead); return; } // a Viper's missile at a contact (radar.js); one whose wire was cut is a plain miss
  landOne(match, s, dead);
  if (!(s.splash > 0)) return;
  const done = blast(match, s.to.x, s.to.z, s.splash, s.damage, s.splashShare, s.side, s.shooter, s.hit ? s.target : null, dead, s.buildingShare ?? 1, s.weapon, s.friendly, null, fromAbove(s));
  if (s.arty && match.stats && (s.side === 0 || s.side === 1)) match.stats[s.side].artyDamage = (match.stats[s.side].artyDamage ?? 0) + done; // story 01: a Scorpion rocket's damage
}

/**
 * Damage round (x, z): every live unit, HQ and live placed building of the side opposite `side` within `r` metres takes
 * dmg * share * (1 - d / r), d the distance to its body edge (bodyRadius) or footprint (a base counts once, by its nearest part: issue #385); own units take
 * `friendly` of that (the shooter kind's splashFriendlyOf; own buildings nothing). `skip` is the id that took the direct hit. Units inside a
 * door take nothing; a unit with RULES[kind].coverShare among trees takes that share of it. Destroyed units go on
 * `dead` with `by`. Buildings take `buildingShare` of their amount (the Scorpion's rockets: half, story 01).
 * Every amount is times damageFactor(weapon, the victim's armour) (issue #164; no weapon: 1).
 * `hqDamage` (the Condor's, issue #375): what an HQ within `r` takes instead, whatever the distance (null: as any building).
 * `above` (issue #431): it came from above, so an Armadillo's hole does not help (dig.js); false: a dug-in one takes its share.
 * Order: match.tanks, then match.structures. No rng. Returns the damage done in all.
 */
export function blast(match, x, z, r, dmg, share, side, by, skip, dead, buildingShare = 1, weapon = null, friendly = RULES.splashFriendly, hqDamage = null, above = true) {
  const { level, events } = match;
  let done = 0;
  const hurt = (d, f, armour) => (d >= r ? 0 : dmg * share * (1 - d / r) * f * damageFactor(weapon, armour)); // at `d` metres
  for (const t of match.tanks) {
    if (t.hp <= 0 || t.id === skip || (t.exit && !t.exit.arrived) || airborne(t)) continue; // issue #265: a blast on the ground misses a flying one
    let f = t.side === side ? friendly : 1;
    if (f <= 0) continue;
    const cover = RULES[t.kind]?.coverShare; // story 02's marines: among trees a squad takes only this share
    if (cover != null && amongTrees(level, t.x, t.z, match.fallen, match.nav?.felled)) f *= cover;
    const amount = hurt(Math.max(0, Math.hypot(t.x - x, t.z - z) - bodyRadius(t)), f, armourOf(t.kind)) * dugShare(t, above);
    if (amount <= 0) continue;
    done += Math.min(amount, t.hp);
    countDamage(match, side, t, amount);
    t.hp -= amount;
    const dl = Math.hypot(t.x - x, t.z - z) || 1; // away from the blast, for the soot mark
    events.push({ type: 'hit', id: t.id, x: t.x, y: sampleHeight(level, t.x, t.z) + HIT_HEIGHT, z: t.z, dx: (t.x - x) / dl, dz: (t.z - z) / dl, damage: amount, hp: Math.max(0, t.hp), splash: true });
    if (t.hp <= 0) dead.push({ tank: t, by });
  }
  for (const b of match.structures) {
    if (b.side === side || b.hp <= 0 || b.id === skip || b.ruin || isExtension(b.kind)) continue; // a hall: its HQ counts, once
    const part = nearestPart(match, b, x, z), gap = hqGap(part, x, z);
    const amount = (hqDamage !== null && b.kind === 'hq' ? (gap < r ? hqDamage : 0) : hurt(gap, buildingShare, 'building')) * hqFactor(match, b);
    if (amount <= 0) continue;
    done += Math.min(amount, b.hp);
    countDamage(match, side, b, amount);
    damageStructure(match, b, amount, by);
    const p = nearestOnFootprint(part, x, z), dl = Math.hypot(p.x - x, p.z - z) || 1; // the spark lands on the building, pointing away from the blast
    events.push({ type: 'hit', id: b.id, side: b.side, kind: b.kind, x: p.x, y: sampleHeight(level, p.x, p.z) + HIT_HEIGHT, z: p.z, dx: (p.x - x) / dl, dz: (p.z - z) / dl, damage: amount, hp: b.hp, splash: true });
  }
  return done;
}

/** The point of the footprint of building `b` ({x, z, heading, length, width}) nearest to (x, z); (x, z) itself when inside. */
function nearestOnFootprint(b, x, z) {
  const c = Math.cos(b.heading), s = Math.sin(b.heading), dx = x - b.x, dz = z - b.z;
  const u = Math.max(-b.length / 2, Math.min(b.length / 2, dx * c + dz * s)), v = Math.max(-b.width / 2, Math.min(b.width / 2, -dx * s + dz * c));
  return { x: b.x + u * c - v * s, z: b.z + u * s + v * c };
}

/**
 * A Viper's missile at a contact lands (issue #390, radar.js): it hits the enemy ground unit whose body covers the place now, the nearest one, for the damage of any Viper
 * missile; nothing is drawn for it. The shooter's side learns from it that it struck something, and nothing else: its score goes up by the damage at once (#356, the owner's
 * choice; how much depends on the armour and on the health that was left). The picture still tells no more than a miss: the ground is marked alike, hit or not, and while it does not see the unit its 'hit'
 * reads as that miss (`unseen`, vision.js maskEvent). The kill has no `by`, so it gives no rank; its scorch mark is `blind` for that side (explode).
 */
function landAtPlace(match, s, dead) {
  const { level, events } = match, { x, y, z } = s.to;
  const water = sampleHeight(level, x, z) < WATER_LEVEL, miss = { type: 'miss', shell: s.id, x, y, z, water };
  let t = null, td = Infinity;
  for (const o of match.tanks) {
    if (o.side === s.side || o.hp <= 0 || airborne(o) || (o.exit && !o.exit.arrived)) continue;
    const d = Math.hypot(o.x - x, o.z - z);
    if (d <= bodyRadius(o) && d < td) { t = o; td = d; }
  }
  if (t) {
    const seen = seesTank(match, s.side, t), damage = s.damage * damageFactor(s.weapon, armourOf(t.kind)) * dugShare(t, fromAbove(s)), dl = Math.hypot(x - s.from.x, z - s.from.z) || 1;
    countDamage(match, s.side, t, damage);
    t.hp -= damage;
    events.push(Object.defineProperties({ type: 'hit', id: t.id, shell: s.id, x, y: y + HIT_HEIGHT, z, dx: (x - s.from.x) / dl, dz: (z - s.from.z) / dl, damage, hp: Math.max(0, t.hp) },
      { shooter: { value: s.shooter }, unseen: { value: seen ? null : { side: s.side, as: miss } } }));
    if (t.hp <= 0) dead.push({ tank: t, by: undefined, blind: seen ? undefined : s.side });
    if (t.hp <= 0 && !seen) { // nor may what is still on its way to that unit tell it: a shell (landOne), a drone (uav.js: it waits as for one gone from sight)
      (match.blindDead ??= new Map()).set(t.id, { side: s.side, stealth: stealthOfUnit(t) });
      for (const d of match.drones ?? []) if (d.side === s.side && d.target === t.id) d.sees = false;
    }
  } else events.push(miss);
  if (water) return;
  match.craters.push({ x, z, r: s.crater });
  events.push({ type: 'crater', x, z, r: s.crater });
}

function landOne(match, s, dead) {
  const { level, events } = match;
  if (s.hit && isBuildingId(s.target)) {
    const struck = match.structures.find((k) => k.id === s.target), b = wholeOf(match, struck) ?? struck;
    const dmg = s.damage * damageFactor(s.weapon, 'building') * hqFactor(match, b), damage = b.hp > 0 ? dmg : 0; // a shell landing after the building fell strikes the ruin
    countDamage(match, s.side, b, damage);
    damageStructure(match, b, dmg, s.shooter);
    events.push({ type: 'hit', id: b.id, side: b.side, kind: b.kind, shell: s.id, x: s.to.x, y: s.to.y, z: s.to.z, damage, hp: b.hp, ...(s.splash > 0 && { blast: s.splash }) });
    return;
  }
  const inBay = s.hit && s.target >= 0 && match.tanks.some((k) => k.id === s.target && k.exit && !k.exit.arrived); // a unit in the bay (or hidden in a door) cannot be hit: the shell lands as a miss
  if (s.hit && !inBay) {
    const t = liveTank(match, s.target);
    if (t) {
      const damage = s.damage * damageFactor(s.weapon, armourOf(t.kind)) * dugShare(t, fromAbove(s));
      countDamage(match, s.side, t, damage);
      t.hp -= damage;
      const dl = Math.hypot(s.to.x - s.from.x, s.to.z - s.from.z) || 1; // the shell's way, for the soot mark on the tank (view)
      const hit = { type: 'hit', id: t.id, shell: s.id, x: s.to.x, y: s.to.y, z: s.to.z, dx: (s.to.x - s.from.x) / dl, dz: (s.to.z - s.from.z) / dl, damage, hp: Math.max(0, t.hp), ...(s.splash > 0 && { blast: s.splash }) };
      Object.defineProperty(hit, 'shooter', { value: s.shooter }); // for vision.js maskEvent only (#167): not enumerable, so never serialised or copied
      events.push(hit);
      if (t.hp <= 0) dead.push({ tank: t, by: s.shooter });
    } else {
      // Destroyed meanwhile: the shell strikes where it was aimed (or the tank dying in this step).
      const w = match.tanks.find((k) => k.id === s.target) ?? s.to;
      const hit = { type: 'hit', id: s.target, shell: s.id, x: w.x, y: sampleHeight(level, w.x, w.z) + HIT_HEIGHT, z: w.z, damage: 0, hp: 0, ...(s.splash > 0 && { blast: s.splash }) };
      const blind = match.blindDead?.get(s.target);
      if (blind) Object.defineProperty(hit, 'blindDead', { value: blind }); // killed unseen at a contact: told where a hit on the living unit would be (vision.js)
      events.push(hit);
    }
    return;
  }
  const { x, y, z } = s.to;
  const water = sampleHeight(level, x, z) < WATER_LEVEL;
  events.push({ type: 'miss', shell: s.id, x, y, z, water, ...(s.splash > 0 && { blast: s.splash }) });
  if (!water) {
    const r = s.crater > 0 ? s.crater : CRATER_RADIUS;
    match.craters.push({ x, z, r });
    events.push({ type: 'crater', x, z, r });
    fellNear(match, x, z, x - s.from.x, z - s.from.z, s.fells === true); // a pine beside it may fall (issue #33, trees.js)
  }
}

/**
 * Fires one shell from `shooter` at `target` now, whatever the range, aim or reload (the
 * step checks those): the outcome drawn from match.rng, the shell added to match.shells, a
 * 'shot' event, the gun reloading. Returns the shell. `part`: of a base the part it flies to (issue #385; the nearest when not given); the shell's target is the HQ, also when `target` is a hall.
 */
export function fireShell(match, shooter, target, rule = RULES[shooter.kind], from = null, part = null) {
  const { level } = match;
  const atHq = isBuildingId(target.id);
  if (atHq) { part ??= partOf(match, shooter, target); target = wholeOf(match, target) ?? target; } else part = target;
  const hit = atHq || match.rng() < hitChance(match, shooter, target, rangeOver(rule.range, sampleHeight(level, shooter.x, shooter.z) - sampleHeight(level, target.x, target.z))); // every shell at a building hits, no draw
  // `rule` and `from` are the HQ launcher's (hq_defence.js): its own numbers and muzzle point.
  from ??= {
    ...muzzleSpot(shooter, shooter.turret, rule),
    y: (isAir(shooter.kind) && shooter.y != null ? shooter.y : sampleHeight(level, shooter.x, shooter.z)) + rule.muzzleHeight, // a helicopter fires from its height (issue #265)
  };
  // Where the target will be when the shell gets there, at its speed over the last step (an HQ stands still: its aim point).
  const lead = atHq ? 0 : Math.hypot(target.x - from.x, target.z - from.z) / rule.shellSpeed / SIM_DT;
  const aimed = atHq ? baseAimPoint(part, shooter.x, shooter.z) : target;
  const ax = aimed.x + (atHq ? 0 : (target.x - target.prevX) * lead), az = aimed.z + (atHq ? 0 : (target.z - target.prevZ) * lead);
  let to;
  if (hit) to = { x: ax, y: airborne(target) ? target.y : sampleHeight(level, ax, az) + HIT_HEIGHT, z: az }; // a flying one is hit at its height (issue #265)
  else {
    const angle = match.rng() * 2 * Math.PI, r = bodyRadius(target) + MISS_CLEAR + match.rng() * MISS_SPREAD;
    const x = ax + Math.cos(angle) * r, z = az + Math.sin(angle) * r;
    const g = sampleHeight(level, x, z);
    to = { x, y: g < WATER_LEVEL ? 0 : g, z }; // in the water (as land() counts it): on its surface
  }
  const flat = Math.hypot(to.x - from.x, to.z - from.z), ramp = rule === RULES[shooter.kind] && hasArcRamp(shooter.kind) && rule.range > (rule.minRange ?? 0) // a Viper's own missile (issue #341)
    ? Math.min(1, Math.max(0, (Math.hypot(part.x - shooter.x, part.z - shooter.z) - (rule.minRange ?? 0)) / (rule.range - (rule.minRange ?? 0)))) : 1; // 0 at minRange, 1 at range: the shooter's centre to the target, as the range check measures
  const arc = (rule.arc ?? 0) * flat * ramp; // metres the flight peaks above the straight line (Hornet rockets)
  const flight = arcLength(from, to, arc) / rule.shellSpeed;
  const lob = isIndirect(shooter.kind) && rule === RULES[shooter.kind]; // a Beetle's shell (not the HQ launcher's, whose rule is its own)
  const shell = { id: match.nextId++, from, to, t0: match.time + SIM_DT, flight, hit, shooter: shooter.id, target: target.id, damage: rule.damage, crater: rule.crater, arc, splash: rule.splash ?? 0, splashShare: rule.splashShare ?? 0.5, buildingShare: rule.buildingShare ?? 1, weapon: weaponOf(shooter.kind), friendly: splashFriendlyOf(shooter.kind), side: shooter.side, fells: rule === RULES[shooter.kind] && shellFells(shooter.kind) }; // fells: its miss may fell a pine (trees.js; decided at the shot: the shooter may be gone when it lands)
  if (lob) shell.lob = true;
  if (isAmbush(shooter.kind) && rule === RULES[shooter.kind]) shell.missile = true; // a Viper's guided missile (issue #262): for the Mantis (#246) to tell it from a shell; not on the wire
  match.shells.push(shell);
  match.events.push({ type: 'shot', id: shooter.id, shell: shell.id, target: target.id, x: from.x, y: from.y, z: from.z, to: { ...to }, flight, arc, ...(lob && { lob: true }), ...(shooter.on && { roof: true }) }); // roof: a Bear's small gun, not its large one (#433)
  const own = rule === RULES[shooter.kind]; // a tank's own gun
  if (own && isAir(shooter.kind)) shooter.fuel = Math.max(0, shooter.fuel - RULES[shooter.kind].shotFuel); // a rocket costs fuel (issue #265, air.js), not the HQ launcher's or a turret's (their rule is a copy)
  if (own && revealTimeOf(shooter.kind) > 0) shooter.revealUntil = match.time + SIM_DT + revealTimeOf(shooter.kind); // the enemy sees where it fires from (vision.js seesTank)
  const salvo = own ? salvoOf(shooter.kind) : 1;
  if (salvo > 1) {
    const left = (shooter.burst ? shooter.burst.left : salvo) - 1; // shots still to come after this one
    if (left > 0) { shooter.burst = { left, target: target.id }; shooter.reload = salvoGapOf(shooter.kind); return shell; } // no jitter draw between the shots
    shooter.burst = null;
  }
  setReload(match, shooter, rule);
  return shell;
}

/**
 * The Viper `shooter` fires its missile at the ground at `place` {x, z} (a contact, radar.js): no target, no hit chance, a high arc of contactArc x the distance. What it does is
 * decided where it lands (landAtPlace), so nothing about this shot depends on what stands there. Returns the shell.
 */
function fireAtPlace(match, shooter, { x, z }) {
  const { level } = match, rule = RULES[shooter.kind], g = sampleHeight(level, x, z);
  const from = { ...muzzleSpot(shooter, shooter.turret, rule), y: sampleHeight(level, shooter.x, shooter.z) + rule.muzzleHeight }, to = { x, y: g < WATER_LEVEL ? 0 : g, z };
  const arc = rule.contactArc * Math.hypot(x - from.x, z - from.z), flight = arcLength(from, to, arc) / rule.shellSpeed;
  const shell = { id: match.nextId++, from, to, t0: match.time + SIM_DT, flight, hit: false, shooter: shooter.id, target: null, damage: rule.damage, crater: rule.crater > 0 ? rule.crater : CRATER_RADIUS, arc, splash: 0, weapon: weaponOf(shooter.kind), side: shooter.side, missile: true, contact: true };
  match.shells.push(shell);
  match.events.push({ type: 'shot', id: shooter.id, shell: shell.id, x: from.x, y: from.y, z: from.z, to: { ...to }, flight, arc });
  if (revealTimeOf(shooter.kind) > 0) shooter.revealUntil = match.time + SIM_DT + revealTimeOf(shooter.kind);
  setReload(match, shooter, rule);
  return shell;
}

/** The full reload after a burst (or a single shot): with the damage effect and the jitter (one match.rng draw). */
function setReload(match, shooter, rule) {
  const hurt = rule === RULES[shooter.kind] ? 1 + damageReloadOf(shooter.kind) * hurtShare(shooter.kind, shooter.hp) : 1; // not the HQ launcher's
  const rank = rule === RULES[shooter.kind] ? rankReload(shooter) : 1; // issue #169: RULES.rank.reload per rank
  shooter.reload = rule.reload * hurt * rank * (1 + (match.rng() * 2 - 1) * RULES.reloadJitter); // seeded, so server and replays agree
}

/** A Fox's launcher (issue #429): `unfold` 0 level .. 1 up. It comes up in `liftTime` s while it is `wanted` (loaded, a target in reach) and sinks back in twice that; it fires only when it is up. */
function stepLift(t, rule, wanted) {
  const step = rule.liftTime > 0 ? SIM_DT / rule.liftTime : 1;
  t.unfold = wanted ? (t.unfold + step > 1 - 1e-9 ? 1 : t.unfold + step) : Math.max(0, t.unfold - step / 2);
}

/** A burst cut off before its last shot: the full reload starts now. */
export function endBurst(match, t, rule) {
  t.burst = null;
  setReload(match, t, rule);
}

/** The point of a shell's path at share k (0..1) of its flight: the straight line plus a parabola of height `arc` at k = 0.5. */
export function shellAt(from, to, arc, k, out = {}) {
  out.x = from.x + (to.x - from.x) * k;
  out.y = from.y + (to.y - from.y) * k + 4 * (arc ?? 0) * k * (1 - k);
  out.z = from.z + (to.z - from.z) * k;
  return out;
}

const _a = {}, _b = {};
/** The length of the path shellAt draws, summed over 32 chords (the flight time is this over the shell speed). */
export function arcLength(from, to, arc) {
  let len = 0, a = shellAt(from, to, arc, 0, _a), b = _b;
  for (let i = 1; i <= 32; i++) {
    shellAt(from, to, arc, i / 32, b);
    len += Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    const t = a; a = b; b = t; // the two scratch points swap
  }
  return len;
}

/** The chance that a shot from `shooter` hits `target` where both stand now (see the header). */
export function hitChance(match, shooter, target, range = rangeOver(RULES[shooter.kind].range, sampleHeight(match.level, shooter.x, shooter.z) - sampleHeight(match.level, target.x, target.z))) {
  const d = Math.hypot(target.x - shooter.x, target.z - shooter.z);
  const acc = accuracyOf(shooter.kind);
  let p = Math.min(acc, Math.max(0.1, acc - accuracyFalloffOf(shooter.kind) * d / range)) * sizeOf(target.kind);
  if (amongTrees(match.level, target.x, target.z, match.fallen, match.nav?.felled)) p *= 1 - RULES.treeCover;
  p *= 1 - dodgeOf(shooter.kind) * Math.min(1, Math.abs(target.speed ?? 0) / RULES.dodgeSpeed);
  const mf = moveFireOf(shooter.kind);
  if (mf !== 1) p *= 1 - (1 - mf) * Math.min(1, Math.abs(shooter.speed ?? 0) / topSpeedOf(shooter.on ?? shooter.kind)); // `on`: a gun that rides on a unit (roof_gun.js)
  p *= rankHit(shooter); // issue #169: RULES.rank.hit per rank (1 for a turret or the HQ launcher)
  return Math.min(1, Math.max(0.1, p)); // a size above 1 may lift it over the muzzle accuracy, never over a sure hit
}

/** The range of `shooter` at `target`: its level-ground range there (a Viper's is longer with an Owl: radar.js rangeOf) plus the height bonus. */
export function effectiveRange(match, shooter, target) {
  if (!hasGun(shooter.kind)) return 0;
  const dh = sampleHeight(match.level, shooter.x, shooter.z) - sampleHeight(match.level, target.x, target.z);
  return rangeOver(rangeOf(match, shooter, target), dh);
}

export function rangeOver(range, dh) {
  return range * (1 + Math.min(RULES.heightBonusMax, RULES.heightBonusPerMetre * Math.max(0, dh)));
}

// The pines of each level in a grid of COVER_RADIUS cells (see the header), built on first use.
const coverGrids = new WeakMap();

function coverGrid(level) {
  let g = coverGrids.get(level);
  if (g) return g;
  const trees = level.props.filter((p) => p.blocks && isTreeKind(p.kind));
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (const p of trees) { minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z); }
  const nx = trees.length ? Math.floor((maxX - minX) / COVER_RADIUS) + 1 : 0;
  const nz = trees.length ? Math.floor((maxZ - minZ) / COVER_RADIUS) + 1 : 0;
  const cellOf = (p) => Math.floor((p.z - minZ) / COVER_RADIUS) * nx + Math.floor((p.x - minX) / COVER_RADIUS);
  // Trees sorted by cell: those of cell c are start[c] .. start[c + 1] - 1.
  const start = new Int32Array(nx * nz + 1);
  for (const p of trees) start[cellOf(p) + 1]++;
  for (let c = 0; c < nx * nz; c++) start[c + 1] += start[c];
  const fill = start.slice(0, -1), xs = new Float64Array(trees.length), zs = new Float64Array(trees.length), ids = new Array(trees.length);
  for (const p of trees) { const k = fill[cellOf(p)]++; xs[k] = p.x; zs[k] = p.z; ids[k] = p.id; }
  g = { minX, minZ, nx, nz, start, xs, zs, ids };
  coverGrids.set(level, g);
  return g;
}

/**
 * True when at least COVER_TREES blocking pines stand within COVER_RADIUS of (x, z). A pine whose id is in `fallen` or
 * `felled` (Sets: the match's felled pines from when they begin to fall, issue #33, and nav.felled, cleared by a building)
 * gives no cover; the grid itself stays per level (levels are shared between matches).
 */
export function amongTrees(level, x, z, fallen = null, felled = null) {
  const g = coverGrid(level);
  const cx = Math.floor((x - g.minX) / COVER_RADIUS), cz = Math.floor((z - g.minZ) / COVER_RADIUS);
  let n = 0;
  for (let iz = Math.max(0, cz - 1); iz <= Math.min(g.nz - 1, cz + 1); iz++) {
    for (let ix = Math.max(0, cx - 1); ix <= Math.min(g.nx - 1, cx + 1); ix++) {
      const c = iz * g.nx + ix;
      for (let k = g.start[c]; k < g.start[c + 1]; k++) {
        if ((g.xs[k] - x) ** 2 + (g.zs[k] - z) ** 2 > COVER_RADIUS * COVER_RADIUS) continue;
        if ((fallen?.size && fallen.has(g.ids[k])) || (felled?.size && felled.has(g.ids[k]))) continue;
        if (++n >= COVER_TREES) return true;
      }
    }
  }
  return false;
}

/**
 * True while stepping the match would change something the page shows: a duel that has not
 * ended (its clock runs towards RULES.matchTime, even with
 * nobody driving), a shell in flight, a live tank with a path, speed, an attack order or a
 * turret off its hull, or two enemies in range and in sight of each other (computed from
 * where they stand, so a match that was never stepped, or restored, wakes too). With combat off
 * (createMatch {combat: false}) only driving and the duel's clock count. Always false once
 * match.result is set: stepMatch does nothing more. False means the page may stop stepping
 * until the next order.
 */
export function matchBusy(match) {
  if (match.result) return false;
  if (match.mode === 'duel') return true;
  if (match.shells.length || dronesBusy(match) || bombsBusy(match) || flightsBusy(match) || buildBusy(match) || treesFalling(match) || hallsFalling(match)) return true;
  const live = match.tanks.filter((t) => t.hp > 0);
  const combat = match.combat !== false;
  for (const t of live) if (t.path || t.speed !== 0 || (combat && t.target !== null) || t.burst || (combat && hasTubes(t.kind) && t.unfold > 0) || (isBeam(t.kind) && beamBusy(t)) || (isAntiAir(t.kind) ? airDefenceBusy(t) : isManual(t.kind) ? manualBusy(t) : hasDrones(t.kind) ? rackBusy(t) : isBomber(t.kind) ? railBusy(match, t) : isRadar(t.kind) ? radarBusy(match, t) : t.turret !== t.heading) || (isAmbush(t.kind) && ambushBusy(match, t)) || (digs(t.kind) && digBusy(t)) || (combat && t.roofGun && roofBusy(t))) return true;
  if (!combat) return false;
  if (hqEnemyInRange(match)) return true;
  const fires = (k) => hasGun(k) && !isManual(k); // a Scorpion's own fire is manualBusy's
  for (let i = 0; i < live.length; i++) for (let j = i + 1; j < live.length; j++) {
    const a = live[i], b = live[j];
    if (a.side === b.side || !fires(a.kind) && !fires(b.kind)) continue;
    const d = Math.hypot(a.x - b.x, a.z - b.z);
    if (reaches(match, a, b, d) || reaches(match, b, a, d)) return true;
  }
  return false;
}

/** matchBusy: whether `a` would fire at `b`, `d` metres off, where both stand (an indirect shooter: beyond minRange, the side's vision now). */
function reaches(match, a, b, d) {
  if (d > effectiveRange(match, a, b)) return false;
  if (d < (RULES[a.kind].minRange ?? 0)) return false; // inside its minRange it holds its fire (every kind that has one, issue #341)
  return isIndirect(a.kind) ? sideSees(match, a, b) : seesNow(match, a, b) && spotted(match, a, b);
}

/**
 * Whether a Scorpion (story 01, artillery.js) still changes by itself: a volley, an unfold or fold under way (or one
 * wanted), a reload counting down, an auto-fire target in range (issue #160), or its pod not yet at rest (heading + PI while packed or
 * folding; deployed it holds where it is). At rest, loaded and deployed with nothing to fire at, or packed, it is still.
 */
function manualBusy(t) {
  if (t.volley || t.deploy === 1 || t.deploy === 3 || t.wantDeploy || t.reload > 0) return true;
  if (t.deploy === 2) return t.autoPick === undefined || t.autoPick.id !== null; // artillery.js autoPoint's cached pick: none made yet, or a target
  const off = t.turret - (t.heading + Math.PI);
  return Math.abs(Math.atan2(Math.sin(off), Math.cos(off))) > 1e-6;
}

/** The live tank with this id, or null. */
function liveTank(match, id) {
  for (const t of match.tanks) if (t.id === id) return t.hp > 0 ? t : null;
  return null;
}
