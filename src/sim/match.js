// The match: many tanks on one level, the orders they take and one step of SIM_DT for all of
// them. Pure JavaScript (no DOM, no Three.js), so the Node server and the page run the same
// rules. The state changes only through orderMove and stepMatch, and all randomness comes from
// `match.rng` (seeded), so the same seed, orders and steps always give the same match.
// Each tank drives by the rules in drive.js; combat, capture and the result come later.
//
// The start: each side gets RULES.duelStart tanks in a loose block in front of its base
// (side 0 the bay base, side 1 the massif base), START_AHEAD metres towards the centre of
// the island (the midpoint between the two bases), light tanks in front, every tank facing
// that centre. The block uses the group slots below, so its tanks stand apart.
//
// Group orders: one tank goes to the point itself (planRoute's rules). A group gets slots:
//   - the first slot is the point, snapped as for one tank (8 m, in the tanks' region);
//   - the others are the points of a triangular lattice SLOT_SPACING metres apart around it,
//     nearest first, each taken as it is or snapped to the nearest drivable cell centre
//     within SLOT_SNAP metres in the tanks' region, and kept only when it lies in a straight
//     drivable line from the first slot (not across a cliff or the water) and at least
//     SLOT_GAP metres from every slot already kept. The search stops after SLOT_RINGS rings
//     beyond what the group needs; tanks left over share the nearest slot;
//   - the slots farthest along the way the group travels go first, each to the nearest tank
//     not yet given one, so the front tanks drive to the far slots and nobody has to cross
//     the formation to reach theirs.
//
// Avoidance (in drive.js's stepDrive, for each tank against the other live tanks and the
// wrecks, all circles of their body radius). Three layers, all local, with no change to the
// navigation grid and no route search:
//   1. Steering: the way to the route's steering point is checked PROBE metres ahead (never
//      past the destination) against the circles, each widened by the tank's radius plus a
//      clearance. A circle the tank is moving away from does not count, and neither does a
//      tank driving the same way (it is followed, see 2). When something is in the way, the
//      tank tries headings 0.3 rad apart, up to 1.5 rad off, and steers to the first one that
//      is clear of circles and, for 3 m, of blocked ground. The smallest turn wins, at equal
//      turns the side away from the nearest circle in the way first. A circle dead ahead, and
//      a tank with an order coming the other way, are passed on one fixed side (a negative
//      turn), and past an oncoming tank every heading on that side is tried before the other
//      side. So two tanks head on both turn the same way and pass, streams in opposite
//      directions mostly form two lanes, and on a bridge, where no side heading is drivable,
//      a tank stays in line.
//   2. Speed: the speed is capped at sqrt(2 * ACCEL * free), where `free` is how far the
//      tank can drive along its nose before touching a circle (less a small gap). A tank
//      behind another follows it at its pace, and a tank brakes for anything in its way.
//   3. Never overlap: a step that would bring the tank closer to a circle than the sum of the
//      two radii is not taken; the tank stops and only turns that step, as at blocked ground.
//      Tanks are stepped one after another against the others' current positions, so from a
//      start with no overlaps no two tanks ever overlap.
//   A tank held below 0.5 m/s by others gives up its order (stops, path null) after 2.5 s
//   within 15 m of its destination along its route (its place is taken, it stands close by)
//   and after 8 s anywhere, stranded too (it then stays where it is until the next order).
//   Once a tank is held, every step below 0.5 m/s counts, turning on the spot included,
//   until it drives on. So no tank waits with a path for much over 8 s, and a jam dissolves.
//   No event is raised when a tank gives up.
// Why this way: it costs one pass over the others per tank per step for the cap and the
// overlap test, and up to eleven passes while steering past something (16 tanks: a few
// thousand distance tests a step), with no allocation beyond a few points. A shared flow
// field or reciprocal velocity obstacles would be smoother in big crowds but cost more, and
// with at most 16 tanks the local rules keep them apart and moving. Tanks are stepped in the
// order of match.tanks (by id); that order is fixed, so the result is deterministic.
// Known limit: two big groups meeting head on in a choke point can still jam in the middle;
// the tanks squeezed there give up their orders after 8 s (14 of 16 arrive in the test of
// two groups of 8 crossing the fixture's bridge in opposite directions).

import { regionAt, segmentClear, speedAt, nearestDrivable } from '../world/navgrid.js';
import { mulberry32, DEFAULT_SEED } from './rng.js';
import { RULES } from './rules.js';
import { SIM_DT, createTank, createTrackLog, planRoute, planStart, snapOrder, stepDrive } from './drive.js';

const START_AHEAD = 14; // metres from the base towards the centre to the middle of the start block
const SLOT_SPACING = 7; // metres between neighbouring slots of a group
const SLOT_GAP = 6; // metres between two slots at least, after snapping
const SLOT_SNAP = 3; // metres; a lattice point on blocked ground moves at most this far
const SLOT_RINGS = 3; // lattice rings searched beyond the ones the group needs

/**
 * A new match on a level and its navigation grid (buildNavGrid(level)). `mode` is 'sandbox'
 * or 'duel'; both start with RULES.duelStart tanks per side in front of their bases.
 * `seed` seeds match.rng.
 */
export function createMatch(level, nav, { mode = 'sandbox', seed = DEFAULT_SEED } = {}) {
  const match = {
    level, nav, mode, time: 0,
    tanks: [], wrecks: [], shells: [], craters: [],
    capture: { owner: null, progress: 0 },
    result: null,
    tracks: createTrackLog(),
    events: [],
    rng: mulberry32(seed),
    nextId: 1,
  };
  const centre = islandCentre(level);
  for (const side of [0, 1]) {
    const base = baseOf(level, side);
    const facing = Math.atan2(centre.z - base.z, centre.x - base.x);
    const block = { x: base.x + Math.cos(facing) * START_AHEAD, z: base.z + Math.sin(facing) * START_AHEAD };
    const from = planStart(nav, base);
    const region = from ? regionAt(nav, from.x, from.z) : 0;
    const kinds = [...Array(RULES.duelStart.light).fill('light'), ...Array(RULES.duelStart.heavy).fill('heavy')];
    // In front of the base, or around the base itself when there is no room in front.
    let slots = groupSlots(nav, region, block.x, block.z, kinds.length, facing);
    if (!slots.ok || slots.points.length < kinds.length) slots = groupSlots(nav, region, base.x, base.z, kinds.length, facing);
    if (!slots.ok || slots.points.length < kinds.length) throw new Error(`createMatch: no room for the start block at the ${base.kind} base`);
    // The light tanks in front.
    const ahead = (p) => (p.x - base.x) * Math.cos(facing) + (p.z - base.z) * Math.sin(facing);
    const order = slots.points.map((p, i) => i).sort((a, b) => ahead(slots.points[b]) - ahead(slots.points[a]) || a - b);
    kinds.forEach((kind, i) => {
      const p = slots.points[order[i]];
      const heading = Math.atan2(centre.z - p.z, centre.x - p.x);
      match.tanks.push(createTank({ id: match.nextId++, side, kind, x: p.x, z: p.z, heading }));
    });
  }
  return match;
}

/**
 * Orders the side's tanks `ids` to (x, z). Ids that are not live tanks of that side are
 * ignored (as are repeats). One tank goes to the point by planRoute's rules; a group gets
 * slots around it (see the header). Returns {ok: true, dests: {[id]: {x, z}}} with the tanks
 * that got a route, or {ok: false, reason}: 'no tanks' when no id is a live tank of the side,
 * 'blocked' for a point that is not a finite number, else the reason of the first tank
 * refused ('blocked' | 'unreachable').
 */
export function orderMove(match, side, ids, x, z) {
  if (!Array.isArray(ids)) return { ok: false, reason: 'no tanks' };
  const tanks = [];
  for (const id of ids) {
    const t = match.tanks.find((k) => k.id === id);
    if (t && t.side === side && t.hp > 0 && !tanks.includes(t)) tanks.push(t);
  }
  if (!tanks.length) return { ok: false, reason: 'no tanks' };
  if (!Number.isFinite(x) || !Number.isFinite(z)) return { ok: false, reason: 'blocked' };
  const { nav } = match;
  if (tanks.length === 1) {
    const r = planRoute(nav, tanks[0], x, z);
    return r.ok ? { ok: true, dests: { [tanks[0].id]: r.dest } } : { ok: false, reason: r.reason };
  }

  // The tanks' region: that of the first tank with drivable ground near it.
  let region = 0;
  for (const t of tanks) {
    const from = planStart(nav, t);
    if (from && (region = regionAt(nav, from.x, from.z))) break;
  }
  let cx = 0, cz = 0;
  for (const t of tanks) { cx += t.x / tanks.length; cz += t.z / tanks.length; }
  const facing = Math.atan2(z - cz, x - cx);
  const slots = groupSlots(nav, region, x, z, tanks.length, facing);
  if (!slots.ok) return { ok: false, reason: slots.reason };

  // Far slots first, each to the nearest tank without one; tanks left over share the nearest slot.
  const along = (p) => (p.x - x) * Math.cos(facing) + (p.z - z) * Math.sin(facing);
  const far = slots.points.map((p, i) => i).sort((a, b) => along(slots.points[b]) - along(slots.points[a]) || a - b);
  const slotOf = new Map();
  for (const i of far) {
    const p = slots.points[i];
    let best = null, bestD = Infinity;
    for (const t of tanks) {
      if (slotOf.has(t)) continue;
      const d = Math.hypot(t.x - p.x, t.z - p.z);
      if (d < bestD) { best = t; bestD = d; }
    }
    if (best) slotOf.set(best, p);
  }
  for (const t of tanks) {
    if (slotOf.has(t)) continue;
    let best = slots.points[0], bestD = Infinity;
    for (const p of slots.points) {
      const d = Math.hypot(t.x - p.x, t.z - p.z);
      if (d < bestD) { best = p; bestD = d; }
    }
    slotOf.set(t, best);
  }

  const dests = {};
  let refused = null, any = false;
  for (const t of tanks) {
    const p = slotOf.get(t);
    const r = planRoute(nav, t, p.x, p.z);
    if (r.ok) { dests[t.id] = r.dest; any = true; } else refused ??= r.reason;
  }
  return any ? { ok: true, dests } : { ok: false, reason: refused };
}

/** One step of SIM_DT: every live tank drives (drive.js), in the order of match.tanks. */
export function stepMatch(match) {
  const bodies = [];
  for (const t of match.tanks) if (t.hp > 0) bodies.push(t);
  for (const w of match.wrecks) bodies.push(w);
  for (const t of match.tanks) {
    if (t.hp > 0) stepDrive(match.nav, t, RULES[t.kind].speedFactor, bodies, match.tracks);
  }
  match.time += SIM_DT;
}

/** The events since the last call, oldest first; the list is emptied. */
export function drainEvents(match) {
  return match.events.splice(0);
}

/**
 * Up to n slots for a group ordered to (x, z) in `region`, travelling along `facing`
 * (see the header): {ok: true, points} with the snapped point first, or {ok: false, reason}.
 */
export function groupSlots(nav, region, x, z, n, facing) {
  const first = snapOrder(nav, region, x, z);
  if (!first.ok) return first;
  const points = [{ x: first.x, z: first.z }];
  if (n <= 1) return { ok: true, points };
  // Triangular lattice around the first slot, one axis along the travel direction.
  const rings = Math.ceil(Math.sqrt(n)) + SLOT_RINGS;
  const ux = Math.cos(facing) * SLOT_SPACING, uz = Math.sin(facing) * SLOT_SPACING;
  const vx = Math.cos(facing + Math.PI / 3) * SLOT_SPACING, vz = Math.sin(facing + Math.PI / 3) * SLOT_SPACING;
  const lattice = [];
  for (let a = -rings; a <= rings; a++) for (let b = -rings; b <= rings; b++) {
    if (a === 0 && b === 0) continue;
    const dx = a * ux + b * vx, dz = a * uz + b * vz, d = Math.hypot(dx, dz);
    if (d > rings * SLOT_SPACING + 1e-6) continue;
    // Nearest first; at equal distance the ones ahead first, then the left before the right.
    const ahead = (dx * Math.cos(facing) + dz * Math.sin(facing)) / d;
    lattice.push({ x: first.x + dx, z: first.z + dz, d: Math.round(d * 1000), ahead, a, b });
  }
  lattice.sort((p, q) => p.d - q.d || q.ahead - p.ahead || p.a - q.a || p.b - q.b);
  for (const c of lattice) {
    if (points.length >= n) break;
    const p = speedAt(nav, c.x, c.z) > 0 && regionAt(nav, c.x, c.z) === region
      ? { x: c.x, z: c.z } : nearestDrivable(nav, c.x, c.z, SLOT_SNAP, region);
    if (!p || !segmentClear(nav, points[0], p)) continue;
    if (points.every((q) => Math.hypot(q.x - p.x, q.z - p.z) >= SLOT_GAP)) points.push(p);
  }
  return { ok: true, points };
}

/** The base of a side: the bay base for side 0, the massif base for side 1 (else bases[side]). */
export function baseOf(level, side) {
  return level.bases.find((b) => b.kind === (side === 0 ? 'bay' : 'massif')) ?? level.bases[side];
}

/** The centre of the island the tanks face at the start: the midpoint between the two bases. */
export function islandCentre(level) {
  const [a, b] = level.bases;
  return { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
}
