// How one tank drives: the route to an order, one step of SIM_DT, and the track stamps it
// leaves. Pure JavaScript: a tank changes only through planRoute and stepDrive (no clock, no
// randomness), so the same orders and steps always give the same drive. The match
// (src/sim/match.js) holds the tanks, steps them all and gives group orders.
//
// How a tank drives:
//   - It steers towards a point LOOKAHEAD metres ahead on its path, and only towards a point
//     it can reach in a straight line over drivable cells (segmentClear). When it has lost
//     sight of its path (for example after the ground changed), or it is within LOOKAHEAD of
//     its next waypoint while the leg after that waypoint is no longer clear (a wreck on it),
//     it plans again from where it stands. The nose turns at most RULES[kind].turnRate rad/s (1.6; the Hare 3, #340).
//   - Wheels (#350): a kind with RULES[kind].turnRadius turns only while it rolls, at most the metres driven / turnRadius,
//     and never on the spot. In a bend it keeps at least WHEEL_CREEP of its speed. `reverse` is its gear (chooseGear): it
//     backs up, its nose swinging towards its way, when its next waypoint lies inside its turning circle and there is no room
//     to drive a bend forward instead (planBend, #470: straight on for a bit, then round), or something stands before its nose; it drives tail first to a destination close behind it, or out of a lane too narrow to turn in. It stands still before it changes
//     gear. Jammed, it backs up only with room behind (roomInGear), so shut in before and behind (#430) it rests in forward (stranded: in its gear). `speed` stays positive: travelOf gives the direction it moves in. It has also arrived when it passes
//     its destination within WHEEL_ARRIVE metres, and gives up after WHEEL_STALL seconds without coming HELD_PROGRESS nearer.
//   - The wanted speed is the ground speed under the tank times its speed factor (the tank
//     kind's, see rules.js) times its uphill factor (uphillAt: the grade along its heading,
//     from sampleHeight at the nose and the tail of its hull, 2 x bodyRadius apart, through
//     navpath.js uphillFactor with the kind's uphillK: uphill slower, flat and downhill 1),
//     scaled down linearly as the heading error grows and zero above STOP_ERROR rad: the tank
//     then turns on the spot.
//   - Speed changes by at most the kind's accel (RULES[kind].accel, 4; the Hare 8) m/s^2 either way, and never exceeds
//     sqrt(2 * accel * remaining), so it brakes in time for its destination.
//   - It has arrived within ARRIVE metres of its destination: speed 0, path null.
//   - A step that would put the centre of the tank in a blocked cell is not taken: the tank
//     stops (speed 0) and only turns that step. So a tank on drivable ground never enters
//     blocked ground.
//   - Stranded: when the ground under a tank becomes blocked (later obstacles, craters), it
//     picks the nearest drivable cell centre within SNAP metres as its exit and keeps that
//     exit until it is out (a new one, within SNAP + EXIT_MARGIN, only if the exit itself
//     becomes blocked). Its speed is held at or below CRAWL_SPEED, and it stops at once
//     while facing more than STOP_ERROR away from the exit, so it only ever moves towards
//     the exit and crosses at most about SNAP metres of blocked ground. It never steps off
//     the grid. Back on drivable ground it plans its route again. With no drivable cell
//     within SNAP it stops where it is. It never arrives inside blocked ground.
//   - Whenever it plans again and its destination has become blocked or cut off, the
//     destination moves to the nearest drivable point within SNAP metres in the tank's
//     region; without one the tank stops.
//   - `mud` rises by MUD_RATE per second while the tank moves over ground with a mud weight
//     above WET_MUD; nothing lowers it in this step.
//   - Every TRACK_SPACING metres driven adds a track stamp; turning on the spot adds one per
//     TURN_STAMP rad. The log has no maximum and never expires. A stamp is STAMP_FLOATS
//     floats: x, z, heading, wet (0 or 1), flags = the tank's KIND_CODE (kinds.js code, bits 0-3, its fifth bit in 64: stampFlags, stampCode)
//     plus STAMP_PIVOT (16) when it was made turning on the spot, plus STAMP_SIDE1 (32) when a side-1 tank made it (issue #167:
//     the fog memory tests an enemy stamp at its kind's stealth; protocol.js strips the bit, it never goes on the wire). The view
//     draws the tracks from it alone (src/render/wear_stamp.js), so it needs the kind (track gauge) and the pivot.
//
// Avoidance: other tanks and wrecks (`others`, circles of their body radius) are avoided in
// three layers, all local, with no change to the navigation grid and no route search. With
// no others, a tank drives exactly as described above.
//   1. Steering: the way to the steering point is checked PROBE metres ahead (never past the
//      destination) against the circles, each widened by the tank's radius plus CLEARANCE.
//      A circle the tank is moving away from does not count, and neither does a tank driving
//      the same way (it is followed, see 2). When something is in the way, the tank tries
//      headings STEER_STEP rad apart, up to STEER_TRIES steps off, and steers to the first
//      one that is clear of circles and, for LOOKAHEAD metres, of blocked ground. The
//      smallest turn wins, at equal turns the side away from the nearest circle in the way
//      first (wheels: the least of the turn off the route plus STEER_TURN of the turn off their nose, WHEEL_PROBE ahead). A circle dead ahead, and a tank with an order coming the other way, are passed
//      on one fixed side (a negative turn), and past an oncoming tank every heading on that
//      side is tried before the other side. So two tanks head on both turn the same way and
//      pass, streams in opposite directions mostly form two lanes, and on a bridge, where no
//      side heading is drivable, a tank stays in line. Within PROBE metres of its
//      destination and in sight of it, a tank that finds its way blocked aims at the
//      destination itself (the route may run through a tank parked beside it), and a circle
//      nearest that end only needs the two radii, not the clearance: the tank stops there.
//      Not while stranded.
//   2. Speed: the speed is capped at sqrt(2 * accel * free), where `free` is how far the
//      tank can drive along its nose before touching a circle, less GAP. A tank behind
//      another follows it at its pace, and a tank brakes for anything in its way.
//   3. Never overlap: a step that would bring the tank closer to a circle than the sum of the
//      two radii is not taken; the tank stops and only turns that step, as at blocked ground.
//      When tanks are stepped one after another against the others' current positions (the
//      match does), no two tanks ever overlap from a start with no overlaps.
//   A wreck (an `others` entry with a kind but no hp) counts with the wreck's radius plus
//   TANK_RADIUS instead of the two radii (reach): the clearance of its footprint on the grid.
//   A stranded tank's exit is the nearest drivable cell centre that no body covers (at least
//   that far from every circle).
//   Held up: a tank below HELD_SPEED because of others is held. Once held, every step counts,
//   turning on the spot included, until it has come HELD_PROGRESS metres nearer its
//   destination along its route than where it was held (speed alone is no progress: a tank
//   rocking on a ramp beside a jam drives fast both ways; a new route sets that mark afresh,
//   and a stranded tank counts straight to its destination). `held` is those
//   seconds and `blocker` the id of the tank or wreck that held it last (null when not
//   held; a wreck keeps the id of its tank, which is no live tank any more). After
//   GIVE_UP_NEAR seconds within NEAR metres of its destination along its route (its place
//   is taken, it stands close by), and after GIVE_UP_FAR seconds anywhere
//   (stranded too: it then stays where it is until its next order), it gives up its order.
//   So no tank waits with a path for much over GIVE_UP_FAR seconds, and a jam dissolves.
//   The match makes an idle tank of the same side give way to a held one (match.js).
// Giving up an order (held up too long, no exit, no route any more) clears path and dest,
// and stepDrive returns true so the match can tell the view ('halted'). Arriving keeps dest.
// The turret turns with the hull; combat (combat.js) turns it on top of that (turnTurret),
// and ends orders smoothly with stopSoon (a new destination at the braking distance).
// Felling pines (issue #33, src/sim/trees.js): a kind with `fells` (the Bison) plans through fellable pines when that is
// quicker (navpath.js) and steers along such a route over them (segmentPassable instead of segmentClear for its path).
// Only on a route planned through them (tank.pathFells, route.fells > 0): on a route round a pine it never fells it.
// When its next step would enter a fellable cell on the way to its steering point, it asks the match's `fell(tank, cell)`
// (stepDrive's last argument): the pines there start to fall along its heading, the tank stops and is held while
// tank.felling is set (the match clears it once they are down); a held tank does not move, turn or count as held up.
// Route searches: the match passes `mayPlan` (its budget of one long search a step, see
// src/sim/plans.js). A tank that must plan again but is refused waits its turn: it brakes
// straight along its nose (it never enters blocked ground or another body doing so) and
// asks again next step.
// Why this way: it costs one pass over the others near the tank per step for the cap and the
// overlap test, and up to eleven passes while steering past something. The match passes the
// others as a body grid (body_grid.js, issue #132): stepDrive gathers once the bodies within
// a safe bound of every test (PROBE plus the clearance and the largest reach; further for the
// speed cap when the tank is fast enough to need it), in the list's order, so the tests find
// the same bodies, ties and "first" as over the whole list, at a cost that grows with the
// crowd round a tank rather than with all tanks. A shared flow field or reciprocal velocity
// obstacles would be smoother in big crowds but cost more, and the local rules keep the
// tanks apart and moving.

import { sampleHeight } from '../world/level.js';
import { TANK_RADIUS, cellIndex, fellRegions, mudAt, nearestDrivable, regionAt, segmentClear, segmentPassable, speedAt } from '../world/navgrid.js';
import { bendRoute, findNavPath, uphillFactor } from './navpath.js';
import { RULES, bodyRadiusOf } from './rules.js';
import { KINDS } from './kinds.js';

export const SIM_DT = 1 / 30; // seconds per step
export const TRACK_SPACING = 0.5; // metres between track stamps
export const MAX_CATCHUP_STEPS = 5; // steps per frame at most
export const SNAP = 8; // metres; a tap on blocked ground goes to the nearest drivable point this close

const LOOKAHEAD = 3; // metres
const STOP_ERROR = 0.8; // rad; above this heading error the tank turns on the spot
export const ARRIVE = 0.3; // metres; a tank has arrived this close to its destination
const SAME_SPOT = 0.5; // metres; an order this close to a standing tank changes nothing
const MUD_RATE = 0.15; // per second
const WET_MUD = 127; // mud weight above which the ground is wet
const TURN_STAMP = 0.2; // rad per stamp when turning on the spot
const CRAWL_SPEED = 2.5; // m/s while driving out of a blocked cell
const EXIT_MARGIN = 1; // metres; wider search for a new exit when the first one became blocked
export const STAMP_FLOATS = 5; // x, z, heading, wet, flags (see the header)
export const KIND_CODE = Object.fromEntries(Object.entries(KINDS).map(([k, v]) => [k, v.code])); // stampCode of a stamp's flags
/** The bits of a stamp's flags that hold kind code `code` (0..31): bits 0-3, and the fifth bit in 64 (#375: 16 and 32 were taken). */
export const stampFlags = (code) => (code & 15) | ((code & 16) << 2);
/** The kind code in a stamp's `flags`, whatever else they hold (stampFlags' inverse; the same as before for a code up to 15). */
export const stampCode = (flags) => (flags & 15) | ((flags & 64) >> 2);
export const STAMP_PIVOT = 16; // a stamp's flags bit: made turning on the spot
export const STAMP_SIDE1 = 32; // a stamp's flags bit: made by a side-1 tank (#167; the fog memory only, stripped from the wire)

// Avoidance (see the header).
const PROBE = 13; // metres; how far ahead a heading is checked for others
const WHEEL_PROBE = 18; // metres; the same for wheels, which need a longer run to bend round something
const DODGE_SKIP = 20; // metres; steering past others, a tank skips the waypoints this near, so it does not swing back into them
const CLEARANCE = 0.6; // metres kept between two circles when steering past
const STEER_STEP = 0.3; // rad between the headings tried
const STEER_TRIES = 5; // headings tried on each side, so up to 1.5 rad off the route
const STEER_TURN = 0.7; // wheels: how much a radian off the nose weighs against one off the route
const GAP = 0.4; // metres; the speed cap stops a tank this far short of touching
const FOLLOW_SPEED = 0.5; // m/s; a tank moving at least this fast the same way is followed
const FOLLOW_COS = 0.5; // the same way: headings within 60 degrees
const HELD_SPEED = 0.5; // m/s; slower than this while others are in the way counts as held
const HELD_PROGRESS = 2; // metres nearer the destination along the route: a held tank drives on
const GIVE_UP_NEAR = 2.5; // seconds held within NEAR of the destination: the tank stops there
const GIVE_UP_FAR = 8; // seconds held anywhere: the tank stops
const NEAR = 15; // metres
// Wheels (see the header).
const WHEEL_CREEP = 0.6, WHEEL_BACK = 0.4; // shares of the ground's speed: kept in the tightest bend, and backing up
const WHEEL_ERROR = 1.6; // rad of heading error at which that share is reached
export const WHEEL_ARRIVE = 3 * ARRIVE; // metres; the same slack as combat.js softSteer's way home
const WHEEL_STALL = 20; // seconds without coming nearer
const WHEEL_DETOUR = 25; // metres a new route must be longer than the nearest it came, to count as a detour and not as circling
const WHEEL_HELD = 0.2; // a held wheeled tank that rolls counts this share of the time: backing up to get round others takes it longer
const GEAR_ROOM = 0.1; // metres a jammed wheeled unit needs the other way to shift into that gear (#430)
const WHEEL_WAIT = 0.7; // seconds held by a unit on its way before a wheeled one backs up to get round it
const TAIL_FIRST = 2.2; // rad off the nose: a destination this far behind it, within 2.5 turning radii, is driven to tail first
// A bend forward in place of backing up (#470, planBend), in turning radii: how far it may drive straight on first, in steps of BEND_STEP; how much
// longer than its route the way may be; and it is only for a way at least BEND_WAY long (a short hop is quicker backwards).
const BEND_RUN = 3, BEND_STEP = 0.5, BEND_EXTRA = 4, BEND_WAY = 2.5;
const BEND_WIDE = 1.05; // the bend is planned this much wider than the tightest
const NEAR_SLACK = 1; // metres added to every radius gatherNear is asked for (rounding)

/**
 * A tank at rest at (x, z). `heading` and `turret` are world angles in radians
 * (atan2(dz, dx)); the turret starts along the hull. `hp` comes from RULES[kind].
 * Besides the documented fields the tank keeps its own odometer for track stamps
 * (`odometer`, `turnOdometer`), the seconds it has been held up by others (`held`) and the
 * id of the tank that held it (`blocker`), and when it last gave up an order (`haltedAt`,
 * match time, kept by the match, as are `yielding` and `yieldSpot` for giving way, #430). Combat (src/sim/combat.js) keeps the id of an ordered
 * target (`target`), the side of it the tank takes its firing spot on (`attackAngle`), the
 * seconds until the gun is loaded (`reload`, 0 = loaded) and where the target stood when the
 * chase was last planned (`chase`, {x, z, time} or null) and whether it sees its target
 * (`sight`, null without one). `serial` is the number on its plates (Task 9; #111: 10..99), given by the match and build.js
 * (unit_numbers.js nextSerial: the side's count offset per match, wrapping after 90 units); 0 = none (tests, tools).
 */
export function createTank({ id, side, kind, x, z, heading = 0, serial = 0 }) {
  return {
    id, side, kind, x, z, heading, turret: heading, serial,
    speed: 0, mud: 0, path: null, dest: null,
    stranded: null, // the exit {x, z} while escaping blocked ground; the route is planned again after
    hp: RULES[kind].hp,
    prevX: x, prevZ: z, prevHeading: heading, prevTurret: heading,
    odometer: 0, turnOdometer: 0, // driven distance and on-the-spot turn since the last stamp
    held: 0, blocker: null, heldLeft: 0, heldPath: null, // heldLeft: metres to go along heldPath when held (see the header)
    haltedAt: null, // match time of the last order given up (set by the match)
    yielding: false, yieldSpot: null, // giving way (#430, match.js): its order is to give way; where it last failed to, {x, z}
    groupSlot: null, // the slot of its group order, {group, x, z, swaps, partner, swapTry} (set by the match, match.js)
    pathFells: false, // its route was planned through fellable pines (issue #33): only then does it fell them
    reverse: false, gearRun: 1, backRun: 0, jammed: false, bend: null, stall: 0, stallLeft: 0, stallPath: null, stallDest: null, // wheels (#350): backing up, metres since the last gear change, metres to keep to it at least, the last step was refused; the bend it drives in place of backing up (planBend); seconds without progress
    dodging: false, // it steered past others in its last step: it lets go of the bends of its route near it (#351)
    felling: null, // the id of the pine this tank waits for while it falls (issue #33, src/sim/trees.js), else null
    target: null, attackAngle: null, reload: 0, burst: null, chase: null, lost: null, pick: null, home: null, skipPick: {}, sight: null, rank: 0, killValue: 0, // combat (combat.js); rank and the value it destroyed (rank.js)
    ...(KINDS[kind]?.air && { y: null, prevY: null, fuel: RULES[kind].fuel, base: null, mode: 'ground', goal: null, homing: false, dry: false, low: false }), // the Dragonfly (issue #265, air.js): height, fuel, its Airbase, mode, goal
    ...(KINDS[kind]?.deploys && { deploy: 0, unfold: 0, wantDeploy: false, volley: null, revealUntil: -Infinity }),
    ...(KINDS[kind]?.drones && { deploy: 0, unfold: 0, aboard: RULES[kind].startDrones, load: 0, coming: 0, revealUntil: -Infinity }), // the Kestrel (issue #263, uav.js): its rack (as the Scorpion's legs), drones aboard, seconds of a paid loading left and what it brings (loading.js)
    ...(KINDS[kind]?.bomber && { deploy: 0, unfold: 0, aboard: 1, load: 0, launch: null, revealUntil: -Infinity }), // the Condor (issue #375, bomber.js): its rail, its drone, the loading, a waiting launch
    ...(KINDS[kind]?.radar && { deploy: 0, unfold: 0, revealUntil: -Infinity }), // the Owl (issue #390, radar.js): its mast
    ...(KINDS[kind]?.antiAir && { rockets: RULES[kind].rockets, rearm: RULES[kind].rearm, aaGap: 0 }), // the Mantis (issue #246, airdefence.js): rockets ready, seconds to the next, seconds to its next launch // the Scorpion (artillery.js): legs and pod, the volley, seen by the enemy until
    ...(KINDS[kind]?.beam && { beam: null, heat: 0, hot: false, revealUntil: -Infinity }), // the Gecko (issue #349, laser.js): its beam and its heat
    ...(KINDS[kind]?.tubes && { unfold: 0 }), // the Fox (issue #429, combat.js stepLift): its launcher, 0 level .. 1 up
    ...(KINDS[kind]?.roof && { roofGun: { id, side, on: kind, kind: KINDS[kind].roof, turret: heading, prev: heading, reload: 0, burst: null, target: null } }), // the Bear's second gun (issue #433, roof_gun.js)
    ...(KINDS[kind]?.digs && { deploy: 0, unfold: 0 }), // the Armadillo (issue #431, dig.js): its hole
    ...(KINDS[kind]?.ambush && { deploy: 0, unfold: 0, wire: null, mark: null, revealUntil: -Infinity }), // the Viper (issue #262, atgm.js): its set-up, its missile in the air, the contact it is to fire at (radar.js)
  };
}

/** An empty track log: `count` stamps of STAMP_FLOATS floats (x, z, heading, wet 0 or 1, flags) in `data`. */
export function createTrackLog() {
  return { count: 0, data: new Float32Array(STAMP_FLOATS * 1024) };
}

/** The radius of a tank or wreck as a circle: its own `r`, or the body radius of its kind. */
export function bodyRadius(o) {
  return o.r ?? bodyRadiusOf(o.kind);
}

/**
 * How close the centre of a tank of radius `r` may come to `o`: the two radii for another
 * tank or a plain circle; for a wreck (an `o` with a kind but no hp) the wreck's radius plus
 * the grid's TANK_RADIUS, the same clearance its footprint on the navigation grid keeps
 * (combat.js), so the grid and the bodies agree on where a tank fits past a wreck. A hull
 * passing alongside a wreck then clears it (TANK_RADIUS is about half a hull's width).
 */
export function reach(r, o) {
  return (o.kind !== undefined && o.hp === undefined ? TANK_RADIUS : r) + bodyRadius(o);
}

/**
 * The point an order to (x, z) goes to for a tank in `region`: (x, z) itself when it is
 * drivable and in the region, else the nearest drivable point within `snap` metres in it.
 * {ok: true, x, z} or {ok: false, reason: 'blocked' | 'unreachable'}; region 0 (a tank with
 * no drivable ground near it) is always unreachable. `regions`: the numbering `region` is in (a felling kind's: fellRegions).
 */
export function snapOrder(nav, region, x, z, snap = SNAP, regions = nav.region) {
  let p = speedAt(nav, x, z) > 0 ? { x, z } : nearestDrivable(nav, x, z, snap);
  if (!p) return { ok: false, reason: 'blocked' };
  if (!region) return { ok: false, reason: 'unreachable' };
  if (regionAt(nav, p.x, p.z, regions) !== region) {
    p = nearestDrivable(nav, x, z, snap, region, regions);
    if (!p) return { ok: false, reason: 'unreachable' };
  }
  return { ok: true, x: p.x, z: p.z };
}

/** Where `tank` begins an order: where it stands, or, while it still drives out of its building (build.js), the end of its lane (#362). */
export const standOf = (tank) => (tank.exit && !tank.exit.arrived ? tank.exit.to : tank);

/** Where a tank plans from: where it stands (standOf), or the nearest drivable point within SNAP when that cell is blocked; null without one. */
export function planStart(nav, tank) {
  const at = standOf(tank), here = { x: at.x, z: at.z };
  return speedAt(nav, here.x, here.z) > 0 ? here : nearestDrivable(nav, here.x, here.z, SNAP);
}

/**
 * Orders the tank to (x, z). A point on blocked ground goes to the nearest drivable point
 * within 8 m, and a point outside the tank's region to the nearest point within 8 m that is
 * in it. Returns {ok: true, dest} or {ok: false, reason: 'blocked' | 'unreachable'}.
 * Never moves the tank: a new order while driving plans from where the tank is.
 */
export function planRoute(nav, tank, x, z) {
  if (KINDS[tank.kind]?.air) return { ok: false, reason: 'blocked' }; // a flying unit (issue #265) never drives: air.js orderFly
  // The tank plans from where it stands; only if that cell is blocked, from the nearest drivable point.
  const start = planStart(nav, tank), at = standOf(tank);
  const regions = regionsOf(nav, tank);
  const region = start ? regionAt(nav, start.x, start.z, regions) : 0;
  const p = snapOrder(nav, region, x, z, SNAP, regions);
  if (!p.ok) return { ok: false, reason: p.reason };
  const dest = { x: p.x, z: p.z };
  if (tank.speed === 0 && !tank.path && Math.hypot(dest.x - at.x, dest.z - at.z) <= SAME_SPOT) {
    return { ok: true, dest };
  }
  const route = findNavPath(nav, start, dest, routeProfile(tank.kind));
  if (!route) return { ok: false, reason: 'unreachable' };
  setPath(nav, tank, route, start.x === at.x && start.z === at.z);
  tank.dest = { x: dest.x, z: dest.z };
  tank.held = 0;
  tank.yielding = false; // the match sets it again for an order to give way
  return { ok: true, dest };
}

/** Puts the tank on `route` (findNavPath) with its own bends (#351), but not through pines it is to knock over. `onIt`: it stands at the first point. */
function setPath(nav, tank, route, onIt) {
  const points = route.fells > 0 ? route.points : bendRoute(nav, route.points, tank.id, routeProfile(tank.kind));
  tank.path = onIt ? points.slice(1) : points.slice();
  tank.pathFells = route.fells > 0;
}

/**
 * One step of SIM_DT for one tank. `speedFactor` scales the ground speed. `others` are the
 * other live tanks and the wrecks ({x, z} with `r` or a `kind`); the tank itself may be in
 * the list and is skipped. `others` may also be a body grid of that list (body_grid.js
 * fillBodyGrid, or its tankView): the same result, looking only at the cells near the tank. Track stamps go to `tracks` (createTrackLog). `mayPlan(tank)`, when
 * given, is asked before every route search (the match's budget, src/sim/plans.js): refused,
 * the tank waits its turn, braking along its nose. Returns true when the tank gave up its
 * order this step (path and dest cleared), false otherwise. `fell(tank, cell)`, when given, starts the pines of a
 * fellable cell falling for a kind that fells (see the header) and returns true when the tank is to wait for them.
 * `ignores(tank, wreck)`, when given, says which wrecks are no body to this tank: those it pushes aside (push.js, issue #257).
 */
export function stepDrive(nav, tank, speedFactor, others, tracks, mayPlan = null, fell = null, ignores = null) {
  tank.prevX = tank.x; tank.prevZ = tank.z; tank.prevHeading = tank.heading; tank.prevTurret = tank.turret;
  if (tank.felling != null) { tank.speed = 0; tank.held = 0; tank.blocker = null; return false; } // waits for its pine to be down (see the header)
  if (!tank.path) { tank.speed = 0; tank.held = 0; tank.blocker = null; return false; }
  // Fells only along a route planned through fellable pines: steering past a lone pine on a route round it never knocks
  // it over, so RULES.trees.fellCost alone decides whether the Bison fells (see the header).
  const fells = !!fell && !!nav.fellTree && KINDS[tank.kind]?.fells === true && tank.pathFells === true;

  const r = bodyRadius(tank);
  const here = cellIndex(nav, tank.x, tank.z);
  const stranded = here < 0 || nav.speed[here] === 0;
  // The others that can matter this step, with their reach (see gatherNear), once for all the tests below.
  const maxReach = Math.max(r, TANK_RADIUS) + (others.grid ? others.grid.maxRad : 0);
  const probe = RULES[tank.kind].turnRadius ? WHEEL_PROBE : PROBE;
  const nearRadius = Math.max(probe + CLEARANCE, SNAP + EXIT_MARGIN) + maxReach + NEAR_SLACK;
  gatherNear(tank, r, others, nearRadius, ignores);
  let target, waiting = false;
  if (stranded) {
    // Head for the nearest drivable ground no body covers and keep that exit until out
    // (searching again only if it became blocked too); plan again once there.
    const exit = tank.stranded;
    if (!exit || speedAt(nav, exit.x, exit.z) === 0) {
      tank.stranded = nearestExit(nav, tank, exit ? SNAP + EXIT_MARGIN : SNAP);
      if (!tank.stranded) return halt(tank);
    }
    target = tank.stranded;
    tank.speed = Math.min(tank.speed, CRAWL_SPEED);
  } else {
    if (tank.stranded) {
      // Out of blocked ground: plan again from here (when it is this tank's turn).
      if (mayPlan && !mayPlan(tank)) waiting = true;
      else {
        tank.stranded = null;
        if (!replan(nav, tank)) return halt(tank);
      }
    }
    if (!waiting) {
      if (tank.bend && tank.bend.path !== tank.path) tank.bend = null; // a new order or route
      if (tank.bend) target = tank.path[tank.bend.at]; // out of sight until it is round: no reason to plan again
      else {
        dropPassedPoints(nav, tank, fells);
        target = pickTarget(nav, tank, fells);
      }
      if (!target) {
        // Lost sight of the path (the ground changed): plan again from here.
        if (mayPlan && !mayPlan(tank)) waiting = true;
        else {
          if (!replan(nav, tank)) return halt(tank);
          target = pickTarget(nav, tank, fells) ?? tank.path[0];
        }
      }
    }
    // Waiting for its turn to plan: straight on along the nose, braking.
    if (waiting) target = { x: tank.x + Math.cos(tank.heading) * LOOKAHEAD, z: tank.z + Math.sin(tank.heading) * LOOKAHEAD };
  }

  const left = stranded ? 0 : remaining(tank);
  // Steer past others in the way (not while stranded: the exit is the only way out).
  let avoiding = false, holder = null;
  if (!stranded && !waiting && others.length) {
    const steer = steerPast(nav, tank, r, target, Math.min(probe, left), left <= probe);
    if (steer) { avoiding = steer !== target; target = steer; }
    else { avoiding = true; holder = inTheWay; } // nothing clear: keep the route heading and let the speed cap hold it
  }

  tank.dodging = avoiding;

  // Turn towards the target (wheels: below, with the move).
  const want = Math.atan2(target.z - tank.z, target.x - tank.x);
  const accel = RULES[tank.kind].accel, maxTurn = RULES[tank.kind].turnRate * SIM_DT, radius = RULES[tank.kind].turnRadius ?? 0;
  let diff = wrapAngle(want - tank.heading), shift = false; // shift: brake for a gear change
  if (tank.bend && (waiting || stranded || avoiding || tank.jammed || tank.reverse)) tank.bend = null;
  if (tank.bend) diff = tank.bend.run > 0 ? 0 : tank.bend.turn * Math.min(tank.bend.sweep, STOP_ERROR);
  else if (radius && !waiting) {
    let gear = chooseGear(tank, stranded ? target : tank.path[0], diff, radius, stranded, nav);
    if (gear.reverse && !tank.reverse && !tank.jammed && !stranded && !avoiding && left >= BEND_WAY * radius) {
      if (others.grid) gatherNear(tank, r, others, Math.max(nearRadius, (BEND_RUN + 2 * BEND_WIDE) * radius + GAP + maxReach + NEAR_SLACK), ignores); // every body the bend can come near
      tank.bend = planBend(nav, tank, radius, left);
    }
    if (tank.bend) {
      gear = FORWARD;
      diff = tank.bend.run > 0 ? 0 : tank.bend.turn * Math.min(tank.bend.sweep, STOP_ERROR);
    }
    if (gear.reverse !== tank.reverse) {
      if (tank.speed === 0) { tank.reverse = gear.reverse; tank.gearRun = 0; tank.backRun = tank.jammed ? 0.6 * radius : 0; tank.jammed = false; } else shift = true;
    }
    if (gear.tail) diff = wrapAngle(diff + Math.PI);
  }
  let turn = radius ? 0 : Math.max(-maxTurn, Math.min(maxTurn, diff));
  tank.heading = wrapAngle(tank.heading + turn);
  tank.turret = wrapAngle(tank.turret + turn);
  const error = Math.abs(diff - turn);
  // Stranded and facing away from the exit: stop at once rather than roll away from it.
  if (stranded && !radius && error > STOP_ERROR) tank.speed = 0;

  // Speed: ground speed, less when facing away, braking in time, limited acceleration.
  const ground = stranded ? CRAWL_SPEED : speedAt(nav, tank.x, tank.z, RULES[tank.kind].waterFactor) * speedFactor * uphillAt(nav, tank);
  let wanted = error > STOP_ERROR ? 0 : ground * (1 - error / STOP_ERROR);
  if (radius) wanted = ground * (tank.reverse ? WHEEL_BACK : Math.max(WHEEL_CREEP, 1 - error / WHEEL_ERROR));
  if (!stranded) wanted = Math.min(wanted, Math.sqrt(2 * accel * (radius ? Math.max(left, WHEEL_ARRIVE) : left)));
  if (tank.bend) wanted = Math.min(wanted, RULES[tank.kind].turnRate * BEND_WIDE * radius); // faster it would swing wider than the bend it planned
  if (waiting || shift) wanted = 0;
  // ... and braking in time for others ahead along the nose.
  let heldBy = false;
  if (others.length) {
    // A body farther than this cannot bring the cap below `wanted` (its hit is at least its distance less two reaches).
    const matters = (wanted * wanted) / (2 * accel) + GAP + 2 * maxReach + NEAR_SLACK;
    if (others.grid && matters > nearRadius) gatherNear(tank, r, others, matters, ignores);
    const cap = Math.sqrt(2 * accel * Math.max(0, freeAhead(tank) - GAP));
    if (cap < wanted) { wanted = cap; heldBy = true; holder = aheadBody; }
  }
  const dv = accel * SIM_DT;
  tank.speed = Math.max(0, tank.speed + Math.max(-dv, Math.min(dv, wanted - tank.speed)));

  // Move, unless that puts the centre in a blocked cell or the body into another.
  let moved = 0;
  tank.jammed = radius > 0 && heldBy && tank.speed === 0 && wanted === 0;
  if (tank.speed > 0) {
    const step = tank.speed * SIM_DT, was = tank.heading;
    if (radius) { // wheels turn by rolling
      const most = Math.min(maxTurn, step / radius);
      turn = Math.max(-most, Math.min(most, diff));
      tank.heading = wrapAngle(was + turn);
    }
    const dir = tank.reverse ? -step : step;
    const nx = tank.x + Math.cos(tank.heading) * dir, nz = tank.z + Math.sin(tank.heading) * dir;
    const to = cellIndex(nav, nx, nz);
    const intoBlocked = to < 0 || nav.speed[to] === 0;
    const bumped = to < 0 || (intoBlocked && !stranded) ? null : bumps(tank, nx, nz);
    // A pine on the way to the steering point (a route through it, not a steer past others): knock it over and wait.
    if (fells && intoBlocked && !stranded && !waiting && to >= 0 && nav.fellTree[to] > 0 && !segmentClear(nav, tank, target)) fell(tank, to);
    if (to < 0 || (intoBlocked && !stranded)) tank.speed = 0;
    else if (bumped) { tank.speed = 0; heldBy = true; holder = bumped; }
    else { tank.x = nx; tank.z = nz; moved = step; }
    if (radius) {
      if (moved > 0) {
        tank.turret = wrapAngle(tank.turret + turn); tank.gearRun += moved;
        const b = tank.bend;
        if (b && (b.run > 0 ? (b.run -= moved) <= 0 && b.sweep <= 0 : (b.sweep -= Math.abs(turn)) <= 1e-6)) { // driven: on along the route, from the point it now looks at
          tank.path.splice(0, b.at); tank.bend = null;
        }
      } else { tank.heading = was; turn = 0; tank.jammed = true; }
    }
  }

  if (moved > 0 && mudAt(nav, tank.x, tank.z) > WET_MUD) tank.mud = Math.min(1, tank.mud + MUD_RATE * SIM_DT);
  leaveTracks(nav, tank, tracks, moved, turn);

  const d = tank.dest;
  if (Math.hypot(tank.x - d.x, tank.z - d.z) < ARRIVE && speedAt(nav, tank.x, tank.z) > 0) { stop(tank); return false; }
  if (radius && !stranded && tank.path.length === 1 && passed(tank, d)) { stop(tank); return false; }

  // Held up by others: give up the order after a while, sooner close (along the route) to
  // the destination. Once held, every step counts until the tank has made HELD_PROGRESS.
  if (radius) {
    const go = stranded ? Math.hypot(tank.x - d.x, tank.z - d.z) : left;
    // A new route to the same place does not start the count again (a unit that circles plans often), unless it is a real detour.
    const s = tank.stallDest, same = s && s.x === d.x && s.z === d.z && !(tank.path !== tank.stallPath && go > tank.stallLeft + WHEEL_DETOUR);
    if (!same || go <= tank.stallLeft - HELD_PROGRESS) { tank.stallDest = { x: d.x, z: d.z }; tank.stallLeft = go; tank.stall = 0; }
    else if ((tank.stall += SIM_DT) >= WHEEL_STALL) return halt(tank);
    tank.stallPath = tank.path;
  }
  const togo = stranded ? Math.hypot(tank.x - d.x, tank.z - d.z) : left;
  if (tank.held > 0) {
    if (tank.path !== tank.heldPath) { tank.heldPath = tank.path; tank.heldLeft = togo; }
    if (togo <= tank.heldLeft - HELD_PROGRESS) { tank.held = 0; tank.blocker = null; tank.heldPath = null; }
    else { tank.held += radius && moved > 0 ? WHEEL_HELD * SIM_DT : SIM_DT; if (holder) tank.blocker = holder.id ?? null; }
  } else if (tank.speed < HELD_SPEED && (heldBy || avoiding)) {
    tank.held = SIM_DT; tank.heldPath = tank.path; tank.heldLeft = togo;
    if (holder) tank.blocker = holder.id ?? null;
  }
  if (tank.held >= GIVE_UP_FAR || (tank.held >= GIVE_UP_NEAR && !stranded && left <= NEAR)) return halt(tank);
  return false;
}

/** The world angle a tank moves in: its heading, or the other way when it backs up. */
export const travelOf = (tank) => (tank.reverse ? tank.heading + Math.PI : tank.heading);

const GEAR = { reverse: false, tail: false }, FORWARD = Object.freeze({ reverse: false, tail: false });

/**
 * A bend forward for a wheeled tank that would back up (#470): straight on for `run` metres, then `sweep` radians round to `turn` (1: heading up), until it
 * looks along the straight line to one of the next points of its path. The shortest over drivable ground and clear of every standing body, or null: no room,
 * or a long way round. `at` is that point's place in `path`: the points before it are dropped once the bend is
 * driven, not sooner, so a bend broken off leaves the route as it was. {run, turn, sweep, at, path}
 */
function planBend(nav, tank, radius, left) {
  const r = BEND_WIDE * radius, h = tank.heading, c = Math.cos(h), n = Math.sin(h), path = tank.path;
  let best = null, bestWay = left + BEND_EXTRA * radius, skipped = Math.hypot(path[0].x - tank.x, path[0].z - tank.z);
  for (let k = 0; k < Math.min(3, path.length); k++) {
    if (k) skipped += Math.hypot(path[k].x - path[k - 1].x, path[k].z - path[k - 1].z);
    const p = path[k], rest = left - skipped;
    for (let run = 0; run <= BEND_RUN * radius; run += BEND_STEP * radius) {
      const q = { x: tank.x + c * run, z: tank.z + n * run };
      if (run > 0 && !roomAlong(nav, tank, tank, q)) break;
      for (let turn = -1; turn <= 1; turn += 2) {
        const mx = q.x - turn * r * n, mz = q.z + turn * r * c, dx = p.x - mx, dz = p.z - mz, d2 = dx * dx + dz * dz; // the circle's middle
        if (d2 < r * r) continue;
        const line = Math.sqrt(d2 - r * r), sweep = turnOf(turn * (Math.atan2(dz, dx) + turn * Math.atan2(r, line) - h));
        const way = run + r * sweep + line + rest;
        if (way >= bestWay || !roomRound(nav, tank, q, h, turn, r, sweep, p)) continue;
        best = { run, turn, sweep, at: k, path }; bestWay = way;
      }
    }
  }
  return best;
}

/** `a` brought to 0..2 pi. */
const turnOf = (a) => a - Math.floor(a / (2 * Math.PI)) * 2 * Math.PI;

/** True when the bend from `q` (heading `h`) and the straight line from its end to `p` are free. */
function roomRound(nav, tank, q, h, turn, r, sweep, p) {
  const pieces = Math.max(1, Math.ceil((sweep * r) / 1.5));
  let a = q;
  for (let i = 1; i <= pieces; i++) {
    const g = h + (turn * sweep * i) / pieces, b = { x: q.x + turn * r * (Math.sin(g) - Math.sin(h)), z: q.z - turn * r * (Math.cos(g) - Math.cos(h)) };
    if (!roomAlong(nav, tank, a, b)) return false;
    a = b;
  }
  return segmentClear(nav, a, p);
}

/** True when the tank can drive the straight piece a-b: over drivable ground, and past every standing body near it. */
function roomAlong(nav, tank, a, b) {
  if (!segmentClear(nav, a, b)) return false;
  const dx = b.x - a.x, dz = b.z - a.z, l2 = dx * dx + dz * dz || 1;
  for (let k = 0; k < nearCount; k++) {
    const o = near[k];
    if (o.path) continue; // on its way: the speed cap and the steering look after it
    const u = Math.min(1, Math.max(0, ((o.x - a.x) * dx + (o.z - a.z) * dz) / l2)), ex = o.x - a.x - dx * u, ez = o.z - a.z - dz * u;
    const R = nearReach[k] + GAP;
    if (ex * ex + ez * ez < R * R && (o.x - a.x) * dx + (o.z - a.z) * dz > 0) return false;
  }
  return true;
}

/**
 * The gear of a wheeled tank (see the header): {reverse, tail}, tail: the tail, not the nose, is to point at the target.
 * `p` is its next waypoint (stranded: its exit), `diff` the turn to its steering point.
 * A turn round to a point behind it takes 2 radii beside it: without that room it drives there tail first.
 */
function chooseGear(tank, p, diff, radius, stranded, nav) {
  const dx = p.x - tank.x, dz = p.z - tank.z, d2 = dx * dx + dz * dz;
  const err = Math.abs(wrapAngle(Math.atan2(dz, dx) - tank.heading));
  GEAR.tail = false;
  if (stranded) {
    GEAR.reverse = GEAR.tail = !(tank.jammed && tank.speed === 0) ? err > Math.PI / 2
      : roomInGear(nav, tank, !tank.reverse, true) ? !tank.reverse : tank.reverse;
    return GEAR;
  }
  const beside = 2 * Math.sqrt(d2) * Math.sin(err); // the point lies inside the circle of radius r when d2 < r * beside
  const last = tank.path.length === 1, inside = d2 < radius * beside;
  const tail = (from) => err > from && !inside && ((last && d2 < (2.5 * radius) ** 2) || !roomToTurn(nav, tank, p, radius));
  if (!tank.reverse) {
    // Jammed: a unit on its way gets a moment to clear off, a parked one or a wall does not. Not into a gear with no room.
    if (tank.jammed) GEAR.reverse = (!inFrontOf(tank)?.path || tank.held > WHEEL_WAIT) && roomInGear(nav, tank, true);
    else if (tank.gearRun < tank.backRun) GEAR.reverse = false; // it backed into something: on for a bit first, or it backs into it again at once, for good (#400)
    else if (tail(TAIL_FIRST)) GEAR.reverse = GEAR.tail = true;
    else GEAR.reverse = tank.gearRun >= 1 && Math.abs(diff) > 0.35 && err > 0.35 && inside;
    return GEAR;
  }
  if (tank.jammed) { GEAR.reverse = false; return GEAR; }
  if (tail(Math.PI / 2)) { GEAR.reverse = GEAR.tail = true; return GEAR; }
  GEAR.reverse = tank.gearRun < tank.backRun
    || (tank.gearRun < 1.5 * radius && Math.abs(diff) > 0.3 && !(err < 1 && d2 >= 1.15 * radius * beside));
  return GEAR;
}

/** True when the tank could move off in that gear: no body within GEAR_ROOM beyond GAP, and drivable ground (stranded: any). */
function roomInGear(nav, tank, reverse, stranded = false) {
  const was = tank.reverse, ahead = aheadBody;
  tank.reverse = reverse;
  const free = freeAhead(tank), dir = travelOf(tank);
  tank.reverse = was; aheadBody = ahead;
  return free > GAP + GEAR_ROOM && (stranded || speedAt(nav, tank.x + Math.cos(dir) * GEAR_ROOM, tank.z + Math.sin(dir) * GEAR_ROOM) > 0);
}

/** The body right before the tank the way it drives, or null. */
const inFrontOf = (tank) => (freeAhead(tank) <= GAP + 0.1 ? aheadBody : null);

/** True when the ground two radii beside the tank, on the side of `p`, is clear: the room to turn round in one bend. */
function roomToTurn(nav, tank, p, radius) {
  const c = Math.cos(tank.heading), n = Math.sin(tank.heading);
  const w = 2 * radius * (c * (p.z - tank.z) - n * (p.x - tank.x) < 0 ? -1 : 1);
  return segmentClear(nav, tank, { x: tank.x - n * w, z: tank.z + c * w });
}

/** True when a wheeled tank within WHEEL_ARRIVE of `d` is moving past it. */
function passed(tank, d) {
  const dx = d.x - tank.x, dz = d.z - tank.z, dir = travelOf(tank);
  return dx * dx + dz * dz < WHEEL_ARRIVE * WHEEL_ARRIVE && Math.cos(Math.atan2(dz, dx) - dir) < 0.8;
}

/**
 * The grade under `tank` along its heading: the rise per metre from the tail to the nose of its
 * hull (2 x bodyRadius apart, sampleHeight on the grid's height); 0 on a grid without heights.
 */
export function gradeAt(nav, tank) {
  if (!nav.height) return 0;
  const half = bodyRadius(tank), c = Math.cos(tank.heading) * half, s = Math.sin(tank.heading) * half;
  return (sampleHeight(nav, tank.x + c, tank.z + s) - sampleHeight(nav, tank.x - c, tank.z - s)) / (2 * half);
}

/** What the router needs of a kind: its uphill and water numbers (read at use: ?admin overrides RULES after load), and whether it fells pines. */
export const routeProfile = (kind) => ({ uphillK: RULES[kind].uphillK, waterFactor: RULES[kind].waterFactor ?? 1, fell: KINDS[kind]?.fells === true });

/** The region numbering a tank plans in: a kind that fells pines counts their cells drivable (navgrid.js fellRegions). */
const regionsOf = (nav, tank) => (KINDS[tank.kind]?.fells === true && nav.fellTree ? fellRegions(nav) : nav.region);

/** The tank's uphill speed factor where it stands, along its heading (see the header). */
export function uphillAt(nav, tank) {
  return uphillFactor(tank.reverse ? -gradeAt(nav, tank) : gradeAt(nav, tank), RULES[tank.kind].uphillK);
}

/**
 * Turns the turret towards the world angle `want` (in -PI..PI, as atan2 gives) by at most
 * `rate` * SIM_DT, landing on it exactly once within reach. The hull's turn is already in
 * the turret (stepDrive turns both), so this is the turret's own turn on top. Returns the
 * angle left to turn (radians, >= 0).
 */
export function turnTurret(tank, want, rate) {
  const diff = wrapAngle(want - tank.turret);
  const max = rate * SIM_DT;
  if (Math.abs(diff) <= max) { tank.turret = want; return 0; }
  tank.turret = wrapAngle(tank.turret + Math.sign(diff) * max);
  return Math.abs(diff) - max;
}

/**
 * Ends the tank's order smoothly: a standing (or nearly standing) tank just loses its path; a
 * moving one gets a new destination along its nose at its braking distance, so it brakes at
 * the kind's accel as on arriving. Without a route there it stops at once.
 */
export function stopSoon(nav, tank) {
  if (KINDS[tank.kind]?.air) return; // a flying unit brakes by itself (air.js)
  if (!tank.path) return;
  if (tank.speed < HELD_SPEED) { stop(tank); tank.dest = null; return; }
  const brake = brakeDistance(tank.speed, tank.kind) + ARRIVE;
  const dir = travelOf(tank), x = tank.x + Math.cos(dir) * brake, z = tank.z + Math.sin(dir) * brake;
  if (!planRoute(nav, tank, x, z).ok) { stop(tank); tank.dest = null; }
}

/**
 * Gives a tank without a route that stands on blocked ground (a building's footprint grew under
 * it) an order to the nearest drivable cell centre within SNAP metres, so it drives out by
 * the stranded rules (the exit no body covers, at a crawl) and stops there. Nothing happens
 * to a tank with a route (stepDrive's stranded rules already apply) or on drivable ground, or
 * without drivable ground near. One that drives out of its own hall is asked about the end of its lane (standOf, #362): it stood in the hall,
 * so before, a building placed at that moment sent it back to the hall's wall as soon as it was out.
 */
export function leaveBlocked(nav, tank) {
  if (KINDS[tank.kind]?.air) return; // it flies over blocked ground and lands on its pad (issue #265)
  const at = standOf(tank);
  if (tank.path || speedAt(nav, at.x, at.z) > 0) return;
  const p = nearestDrivable(nav, at.x, at.z, SNAP);
  if (!p) return;
  tank.dest = { x: p.x, z: p.z };
  tank.path = [{ x: p.x, z: p.z }];
  tank.pathFells = false;
  tank.held = 0;
  tank.yielding = false;
}

/** Metres a tank of `kind` at `speed` m/s rolls while braking to a stop at its accel. */
export function brakeDistance(speed, kind) {
  return (speed * speed) / (2 * RULES[kind].accel);
}

/** Arrived, or the order is over: no path, standing still. */
function stop(tank) {
  tank.path = null; tank.speed = 0; tank.held = 0; tank.blocker = null; tank.stranded = null;
  tank.reverse = false; tank.gearRun = 1; tank.backRun = 0; tank.jammed = false; tank.stallPath = null; tank.stallDest = null;
}

/** Gives up the order: stops and forgets the destination. Returns true (stepDrive's "halted"). */
function halt(tank) {
  stop(tank);
  tank.dest = null;
  return true;
}

/**
 * The centre of the drivable cell closest to the tank within maxDist metres that no body
 * covers (every circle of `others` at least its radius plus the tank's away), or null.
 * Ties go to the first cell in scan order; with no others this is nearestDrivable.
 */
function nearestExit(nav, tank, maxDist) {
  const { minX, minZ, cell, nx, nz, speed } = nav;
  const x = tank.x, z = tank.z;
  const ix0 = Math.max(0, Math.ceil((x - maxDist - minX) / cell)), ix1 = Math.min(nx - 1, Math.floor((x + maxDist - minX) / cell));
  const iz0 = Math.max(0, Math.ceil((z - maxDist - minZ) / cell)), iz1 = Math.min(nz - 1, Math.floor((z + maxDist - minZ) / cell));
  let best = null, bestD2 = maxDist * maxDist;
  for (let iz = iz0; iz <= iz1; iz++) for (let ix = ix0; ix <= ix1; ix++) {
    if (speed[iz * nx + ix] === 0) continue;
    const cx = minX + ix * cell, cz = minZ + iz * cell;
    const d2 = (cx - x) * (cx - x) + (cz - z) * (cz - z);
    if (!(d2 <= bestD2 && (best === null || d2 < bestD2))) continue;
    let covered = false;
    for (let k = 0; k < nearCount; k++) {
      const o = near[k], R = nearReach[k];
      if ((cx - o.x) ** 2 + (cz - o.z) ** 2 < R * R) { covered = true; break; }
    }
    if (!covered) { best = { x: cx, z: cz }; bestD2 = d2; }
  }
  return best;
}

// The others near the tank being stepped, in the order of `others`, and their reach (reach(r, o)):
// filled by gatherNear at the start of stepDrive, read by nearestExit, blocker, freeAhead and bumps.
let near = [], nearReach = new Float64Array(64), nearCount = 0;

/**
 * Fills near / nearReach with the others (not the tank itself) that may lie within `radius`
 * metres of the tank: all of a plain list, or those in the grid cells round it when `others`
 * is a body grid (body_grid.js, or its tankView), in the list's order either way. Each body's
 * reach is worked out once here rather than in every loop (bodyRadius reads RULES).
 */
function gatherNear(tank, r, others, radius, ignores) {
  nearCount = 0;
  const g = others.grid;
  if (g) {
    const k = g.query(tank.x, tank.z, radius, others.length);
    if (nearReach.length < k) nearReach = new Float64Array(Math.max(k, nearReach.length * 2));
    const ids = g.out, bodies = g.bodies, rad = g.rad, wreck = g.wreck;
    for (let j = 0; j < k; j++) {
      const i = ids[j], o = bodies[i];
      if (o === tank || (ignores !== null && wreck[i] && ignores(tank, o))) continue;
      near[nearCount] = o; nearReach[nearCount++] = (wreck[i] ? TANK_RADIUS : r) + rad[i];
    }
  } else {
    if (nearReach.length < others.length) nearReach = new Float64Array(Math.max(others.length, nearReach.length * 2));
    for (const o of others) {
      if (o === tank || (ignores !== null && o.kind !== undefined && o.hp === undefined && ignores(tank, o))) continue;
      near[nearCount] = o; nearReach[nearCount++] = reach(r, o);
    }
  }
}

// What the last steerPast found in the way and what the last freeAhead found ahead (scratch
// results of the two helpers, read right after the call).
let inTheWay = null, aheadBody = null;

/**
 * The steering target past others: `target` itself when the way to it is clear of others
 * for `probe` metres, else a point LOOKAHEAD metres along the first clear heading over
 * drivable cells (tried STEER_STEP apart, in the order the header gives). Null when no
 * heading is clear; `inTheWay` is then the nearest circle in the way. Tanks driving the
 * same way are followed, not steered past.
 */
function steerPast(nav, tank, r, target, probe, atDest) {
  let base = Math.atan2(target.z - tank.z, target.x - tank.x);
  let first = blocker(tank, Math.cos(base), Math.sin(base), probe, base, atDest);
  inTheWay = first;
  if (!first) return target;
  // Within PROBE metres of the destination and in sight of it, aim at the destination itself
  // rather than at a route that may run through a tank parked beside it.
  const d = tank.dest, dd = Math.hypot(d.x - tank.x, d.z - tank.z);
  if (dd <= PROBE && segmentClear(nav, tank, d)) {
    base = Math.atan2(d.z - tank.z, d.x - tank.x);
    probe = dd; atDest = true;
    first = blocker(tank, Math.cos(base), Math.sin(base), probe, base, atDest);
    if (!first) return { x: d.x, z: d.z };
    inTheWay = first;
  }
  // First the side away from the circle in the way. A circle dead ahead, and a tank coming
  // the other way, are always passed on the same side (a negative turn), so two tanks head
  // on both keep to that side and streams in opposite directions form two lanes.
  const cross = Math.cos(base) * (first.z - tank.z) - Math.sin(base) * (first.x - tank.x);
  const oncoming = first.path && Math.cos(travelOf(first) - base) < -FOLLOW_COS;
  const away = oncoming || cross >= 0 ? -1 : 1;
  // Past a tank coming the other way every heading on the keep side is tried before the
  // other side; otherwise the smallest turn wins, the side away first.
  const wheels = RULES[tank.kind].turnRadius > 0;
  let best = null, bestCost = Infinity;
  for (let i = 0; i < 2 * STEER_TRIES; i++) {
    const k = oncoming ? (i % STEER_TRIES) + 1 : (i >> 1) + 1;
    const s = (oncoming ? i < STEER_TRIES : i % 2 === 0) ? away : -away;
    const h = base + s * k * STEER_STEP;
    const cx = Math.cos(h), cz = Math.sin(h);
    if (blocker(tank, cx, cz, probe, base, atDest)) continue;
    const p = { x: tank.x + cx * LOOKAHEAD, z: tank.z + cz * LOOKAHEAD };
    if (!segmentClear(nav, tank, p)) continue;
    if (!wheels) return p;
    // Wheels cannot swing to any heading at once: the way with the least turn from their nose as well, so they do not dither.
    const cost = k * STEER_STEP + STEER_TURN * Math.abs(wrapAngle(h - tank.heading)) + (oncoming && s !== away ? STEER_TRIES * STEER_STEP : 0);
    if (cost < bestCost) { best = p; bestCost = cost; }
  }
  return best;
}

/**
 * The nearest of `others` that the segment from the tank `probe` metres along (cx, cz)
 * passes within the two radii plus CLEARANCE of while closing in on it, or null. When the
 * segment ends at the destination (`atDest`), a circle whose nearest point is that end only
 * needs the two radii. Tanks moving the same way as the route heading `base` are left out
 * (they are followed).
 */
function blocker(tank, cx, cz, probe, base, atDest) {
  let best = null, bestT = Infinity;
  for (let k = 0; k < nearCount; k++) {
    const o = near[k];
    if (o.path && o.speed >= FOLLOW_SPEED && Math.cos(travelOf(o) - base) > FOLLOW_COS) continue;
    const dx = o.x - tank.x, dz = o.z - tank.z;
    const t = dx * cx + dz * cz; // along the heading
    if (t <= 0) continue; // behind or beside: this heading moves away from it
    // No clearance needed from a circle nearest the destination itself: the tank stops there.
    const R = nearReach[k] + (atDest && t >= probe ? 0 : CLEARANCE);
    const c = Math.min(t, probe);
    const ex = dx - cx * c, ez = dz - cz * c; // from the closest point of the segment
    if (ex * ex + ez * ez < R * R && t < bestT) { best = o; bestT = t; }
  }
  return best;
}

/**
 * Metres the tank can drive the way it moves (travelOf) before its circle touches another; Infinity when
 * nothing is ahead. `aheadBody` is then the circle it would touch first (or null).
 */
function freeAhead(tank) {
  const dir = travelOf(tank), cx = Math.cos(dir), cz = Math.sin(dir);
  let free = Infinity;
  aheadBody = null;
  for (let k = 0; k < nearCount; k++) {
    const o = near[k], R = nearReach[k];
    const dx = o.x - tank.x, dz = o.z - tank.z;
    const t = dx * cx + dz * cz;
    if (t <= 0) continue;
    const side2 = dx * dx + dz * dz - t * t;
    if (side2 >= R * R) continue;
    const hit = Math.max(0, t - Math.sqrt(R * R - side2));
    if (hit < free) { free = hit; aheadBody = o; }
  }
  return free;
}

/** The circle that moving the tank to (nx, nz) would bring it closer to while overlapping it, or null. */
function bumps(tank, nx, nz) {
  for (let k = 0; k < nearCount; k++) {
    const o = near[k], R = nearReach[k];
    const d2 = (nx - o.x) ** 2 + (nz - o.z) ** 2;
    if (d2 < R * R && d2 < (tank.x - o.x) ** 2 + (tank.z - o.z) ** 2) return o;
  }
  return null;
}

/**
 * Plans again from where the tank stands to its destination. A destination that is no
 * longer drivable or in the tank's region moves to the nearest drivable point within SNAP
 * metres in that region. False when there is no such point or no route.
 */
function replan(nav, tank) {
  const regions = regionsOf(nav, tank);
  const region = regionAt(nav, tank.x, tank.z, regions);
  if (!region) return false;
  let dest = tank.dest;
  if (regionAt(nav, dest.x, dest.z, regions) !== region) {
    dest = nearestDrivable(nav, dest.x, dest.z, SNAP, region, regions);
    if (!dest) return false;
    tank.dest = dest;
  }
  const route = findNavPath(nav, { x: tank.x, z: tank.z }, dest, routeProfile(tank.kind));
  if (!route) return false;
  setPath(nav, tank, route, true);
  return true;
}

const segmentClearStrict = segmentClear;

/** Drops waypoints the tank is close to, has driven past or that a parked body covers (#351), once it can see the one after them in a straight line. */
function dropPassedPoints(nav, tank, fells = false) {
  const path = tank.path, clear = fells ? segmentPassable : segmentClear;
  const near = Math.max(LOOKAHEAD, RULES[tank.kind].turnRadius ?? 0); // wheels start their bend earlier
  while (path.length > 1 && done(tank, path[0], path[1], near) && clear(nav, tank, path[1])) {
    path.shift();
  }
}

function done(tank, p, next, close) {
  const dx = tank.x - p.x, dz = tank.z - p.z;
  if (Math.hypot(dx, dz) < (tank.dodging ? DODGE_SKIP : close) || (Math.hypot(dx, dz) < PROBE && dx * (next.x - p.x) + dz * (next.z - p.z) > 0)) return true;
  if (Math.hypot(dx, dz) > PROBE) return false; // gatherNear holds every body this near
  for (let k = 0; k < nearCount; k++) {
    const o = near[k];
    if (!o.path && (p.x - o.x) ** 2 + (p.z - o.z) ** 2 < nearReach[k] ** 2) return true;
  }
  return false;
}

/**
 * The point LOOKAHEAD metres ahead along the path, or the next waypoint; only if clear. Null
 * otherwise, and also when the tank is within LOOKAHEAD of the next waypoint while the leg
 * after it is no longer clear (the ground changed there, a wreck): it would only circle that
 * waypoint, so it plans again. A kind that fells (`fells`) counts fellable pines' cells as clear.
 */
function pickTarget(nav, tank, fells = false) {
  const path = tank.path, segmentClear = fells ? segmentPassable : segmentClearStrict; // a felling kind's way runs over fellable pines
  if (path.length > 1 && Math.hypot(path[0].x - tank.x, path[0].z - tank.z) < LOOKAHEAD && !segmentClear(nav, path[0], path[1])) return null;
  let rest = LOOKAHEAD, px = tank.x, pz = tank.z, ahead = null;
  for (const q of path) {
    const d = Math.hypot(q.x - px, q.z - pz);
    if (d >= rest) { ahead = { x: px + ((q.x - px) * rest) / d, z: pz + ((q.z - pz) * rest) / d }; break; }
    rest -= d; px = q.x; pz = q.z;
  }
  if (!ahead) ahead = path[path.length - 1];
  if (segmentClear(nav, tank, ahead)) return ahead;
  if (segmentClear(nav, tank, path[0])) return path[0];
  return null;
}

/** Distance left to drive along the path. */
function remaining(tank) {
  let sum = 0, px = tank.x, pz = tank.z;
  for (const q of tank.path) { sum += Math.hypot(q.x - px, q.z - pz); px = q.x; pz = q.z; }
  return sum;
}

function wrapAngle(a) {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

function leaveTracks(nav, tank, tracks, moved, turn) {
  if (moved > 0) {
    tank.odometer += moved;
    while (tank.odometer >= TRACK_SPACING) {
      tank.odometer -= TRACK_SPACING;
      // The stamp lies where the tank passed the spacing mark, `back` metres behind it.
      const back = tank.reverse ? -tank.odometer : tank.odometer;
      const x = tank.x - Math.cos(tank.heading) * back, z = tank.z - Math.sin(tank.heading) * back;
      addStamp(tracks, x, z, tank.heading, mudAt(nav, x, z) > WET_MUD ? 1 : 0, stampFlags(KIND_CODE[tank.kind] ?? 0) + (tank.side === 1 ? STAMP_SIDE1 : 0));
    }
  } else if (turn !== 0) {
    tank.turnOdometer += Math.abs(turn);
    while (tank.turnOdometer >= TURN_STAMP) {
      tank.turnOdometer -= TURN_STAMP;
      addStamp(tracks, tank.x, tank.z, tank.heading, mudAt(nav, tank.x, tank.z) > WET_MUD ? 1 : 0, stampFlags(KIND_CODE[tank.kind] ?? 0) + STAMP_PIVOT + (tank.side === 1 ? STAMP_SIDE1 : 0));
    }
  }
}

/** Appends a stamp; the storage doubles when full and has no maximum. */
function addStamp(tracks, x, z, heading, wet, flags) {
  if ((tracks.count + 1) * STAMP_FLOATS > tracks.data.length) {
    const grown = new Float32Array(tracks.data.length * 2);
    grown.set(tracks.data);
    tracks.data = grown;
  }
  const o = tracks.count * STAMP_FLOATS;
  tracks.data[o] = x;
  tracks.data[o + 1] = z;
  tracks.data[o + 2] = heading;
  tracks.data[o + 3] = wet;
  tracks.data[o + 4] = flags;
  tracks.count++;
}

/**
 * Fixed-step clock for `step(state)` (stepMatch for a match). advance(state, elapsedSeconds)
 * runs the steps that fit, at most MAX_CATCHUP_STEPS per call, and drops the rest of the
 * backlog (back from the background, the game does not race through minutes). Returns
 * alpha, 0 to 1: how far the picture is between the previous step (the tanks' prev*) and
 * the current one.
 */
export function createClock(step) {
  let backlog = 0;
  return {
    advance(state, elapsedSeconds) {
      if (elapsedSeconds > 0 && Number.isFinite(elapsedSeconds)) backlog += elapsedSeconds;
      else if (elapsedSeconds === Infinity) backlog = MAX_CATCHUP_STEPS * SIM_DT; // away forever
      let steps = 0;
      while (backlog >= SIM_DT - 1e-9 && steps < MAX_CATCHUP_STEPS) {
        step(state);
        backlog -= SIM_DT;
        steps++;
      }
      if (backlog >= SIM_DT) backlog %= SIM_DT; // drop what could not be caught up
      if (backlog < 0) backlog = 0;
      return Math.min(1, backlog / SIM_DT);
    },
  };
}
