// Pushing wrecks aside (issue #257): every unit has a strength (RULES[kind].push) and every wreck a weight (RULES[kind].weight,
// RULES.scrapWeight). Pure JavaScript, no randomness, part of the match's step (salvage.js stepSalvage calls plough).
//
//   - Strength under the weight: the wreck stays, blocks the grid and stands in the way as a body.
//   - Enough strength: the unit does not see the wreck as a body (shovesWreck, drive.js `ignores`) and pushes it aside when its hull touches it:
//     at SLOW_PUSH of its speed up to EASY_PUSH times the weight, at QUICK_PUSH from there.
//   - Routes: a kind that pushes everything (rules.js pushesAll: the Rhino's numbers) plans and drives on the grid without wrecks, as the Mule.
//     The others plan round the wrecks (match.nav). Only where that gives no route, or when they are sent onto a wreck they can push, do they
//     go through: over the grid without the wrecks they can push (pushNav); tank.overWrecks is then 'push' until the route ends.
//   - Where a wreck goes: ahead and to the side it lies on, like snow off a plough, until it is out of the lane. A unit on a route through wrecks
//     clears a lane wide enough for the grid to open behind it (LANE_SPARE), so the next units can follow; any other only makes room for its hull.
//     A wreck in the way of a pushed one is pushed along (CHAIN deep) when the unit is strong enough for it too.
//   - Where a wreck never goes (mayLie): blocked ground, a pond, another region, a building or a ruin, the place of a building some side has
//     ordered (it could not start there), and no nearer to another unit.
//   - A wreck that can go nowhere stops the unit (tank.jam: it is a body again for that unit), so the usual rules hold: it steers past or gives up.
//     A kind that pushes everything drives over it, as the Mule does, so it never gets stuck.
// The Mule, and a unit wrecks alone cut off from its base (#147, salvage.js walled), keep their own slower shove (salvage.js push). That is the one
// case in which a wreck heavier than a unit's strength moves.
// The page hears of it as before: 'wreckMoved' events and the side's wreck list (salvage.js, fog_memory.js).

import { baseDistance } from '../world/level.js';
import { TANK_RADIUS, blockCircle, cellIndex, regionAt, relabelRegions, speedAt } from '../world/navgrid.js';
import { SIM_DT, bodyRadius } from './drive.js';
import { plannedOf } from './jobs.js';
import { EASY_PUSH, RULES, bodyRadiusOf, pushOf, pushesAll, weightOf } from './rules.js';
import { salvageNav } from './salvage.js';

export const SLOW_PUSH = 0.5, QUICK_PUSH = 0.95; // shares of its speed a unit keeps while it pushes
const LANE_SPARE = 1.5; // metres a lane is wider than the hull on each side: room for a whole grid cell in any direction
const TOUCH = 0.8; // share of a wreck's radius that a hull touches when no lane is made (a wreck is longer than it is wide)
const SIDEWAYS = 0.9, AHEAD = 0.6; // a pushed wreck's speed to the side and ahead, as shares of the unit's
const LEAST = 1; // m/s: the speed a held unit pushes with
const ACROSS = 2; // metres off the middle within which a wreck may cross the lane when its own side is closed
const ALONG = 0.3; // how much a wreck held at the edge of blocked ground turns back in, so that it slides along it (a bridge)
const CLOSE = 0.8; // share of two wrecks' radii they keep between them where there is room
const CHAIN = 3; // wrecks deep that a push goes through
const OVERLAP = 0.5; // share of two wrecks' radii they keep at least in a crowd

/** Whether unit `t` drives as if wreck `w` were not there: it can push it, and it is not stopped by it. */
export const shovesWreck = (t, w) => t.jam !== w.id && pushOf(t.kind) >= weightOf(w.kind);

/**
 * The grid without the wrecks `t` can push, for a route through them (wreckFree 'push'): the grid without wrecks (salvageNav) itself when there is none
 * too heavy, else with those blocked; made again when one of them moved or the ground changed.
 */
export function pushNav(match, t) {
  const free = salvageNav(match), s = pushOf(t.kind);
  const cache = (match.pushNavs ??= new Map()); // strength -> {free, key, nav}; made from the match's state, not state itself
  const heavy = match.wrecks.filter((w) => weightOf(w.kind) > s);
  const key = heavy.length ? `${heavy.map((w) => `${w.id}@${w.x},${w.z}`)}|${match.structures.length}|${match.nav.felled?.size}` : '';
  const was = cache.get(s);
  if (was && was.free === free && was.key === key) return was.nav;
  const nav = { ...free, wreckFree: 'push' };
  if (heavy.length) {
    nav.speed = Float32Array.from(free.speed); nav.region = new Int32Array(free.region.length);
    for (const w of heavy) blockCircle(nav, w.x, w.z, bodyRadiusOf(w.kind) + TANK_RADIUS);
    relabelRegions(nav);
  }
  cache.set(s, { free, key, nav });
  return nav;
}

/** Whether there is a wreck on the field that `t` can push. */
export const canPushAny = (match, t) => pushOf(t.kind) > 0 && match.wrecks.some((w) => pushOf(t.kind) >= weightOf(w.kind));

/** The ground a place is judged by, for one step: the grid and the ordered buildings of both sides. */
export const pushGround = (match) => ({ match, nav: salvageNav(match), planned: [...plannedOf(match, 0), ...plannedOf(match, 1)] });

/** Whether wreck `w` may be moved to (x, z) (see the header): a place it is in already does not hold it there. `own`: the unit that pushes. */
export function mayLie({ match, nav, planned }, w, x, z, own) {
  if (speedAt(nav, x, z) <= 0 || nav.mud[cellIndex(nav, x, z)] === 255) return false;
  const region = regionAt(nav, w.x, w.z);
  if (region && regionAt(nav, x, z) !== region) return false;
  const r = bodyRadiusOf(w.kind);
  const into = (b, gap) => { const d = baseDistance(b, x, z); return d < gap && d < baseDistance(b, w.x, w.z); };
  for (const b of match.structures) if (into(b, r)) return false;
  if (onPlan(planned, w, x, z)) return false;
  for (const k of match.tanks) {
    if (k === own || k.hp <= 0 || pushesAll(k.kind)) continue; // the others, not those that wrecks do not stop
    const d = Math.hypot(x - k.x, z - k.z);
    if (d < r + bodyRadius(k) && d < Math.hypot(w.x - k.x, w.z - k.z)) return false;
  }
  return true;
}

/** Whether (x, z) brings wreck `w` onto the place of an ordered building or further onto it: its footprint on the grid reaches the ground canPlace wants free. */
export function onPlan(planned, w, x, z) {
  for (const b of planned) {
    const d = baseDistance(b, x, z);
    if (d < bodyRadiusOf(w.kind) + TANK_RADIUS + RULES.build.minGap && d < baseDistance(b, w.x, w.z)) return true;
  }
  return false;
}

let load = 0; // the heaviest wreck the last move took along (scratch, read right after it)

/**
 * Moves wreck `w` by (dx, dz), pushing along the wrecks it would run into: true when it moved. With `crowd` (a share of two radii) it may come that near to a
 * wreck that does not give way; without it, it stays then.
 */
function move(ground, w, dx, dz, own, strength, crowd, depth = 1) {
  const x = w.x + dx, z = w.z + dz, r = bodyRadiusOf(w.kind), { match } = ground;
  if (!mayLie(ground, w, x, z, own)) return false;
  for (const o of match.wrecks) {
    if (o === w) continue;
    const d = Math.hypot(x - o.x, z - o.z), both = r + bodyRadiusOf(o.kind);
    if (d >= both * CLOSE || d >= Math.hypot(w.x - o.x, w.z - o.z)) continue;
    if (depth < CHAIN && strength >= weightOf(o.kind) && o.id !== own.fetch && move(ground, o, dx, dz, own, strength, crowd, depth + 1)) continue;
    if (crowd === null || d < both * crowd) return false;
  }
  w.x = x; w.z = z;
  load = Math.max(load, weightOf(w.kind));
  (match.wreckMoved ??= new Set()).add(w);
  return true;
}

/** One step of `t` (no Mule) pushing the wrecks its hull touches (see the header). Sets t.pushing (its share of speed, false: none) and t.jam. */
export function plough(ground, t) {
  t.pushing = false;
  const strength = pushOf(t.kind), { match } = ground, jam = t.jam;
  t.jam = null;
  if (!(strength > 0) || !t.path || (t.speed <= 0 && jam === null)) return;
  const all = pushesAll(t.kind), lane = all || t.overWrecks === 'push';
  const c = Math.cos(t.heading), s = Math.sin(t.heading), hull = bodyRadius(t);
  for (const w of match.wrecks) {
    if (strength < weightOf(w.kind)) continue;
    const dx = w.x - t.x, dz = w.z - t.z, r = bodyRadiusOf(w.kind);
    const ahead = dx * c + dz * s, side = dz * c - dx * s, off = Math.abs(side);
    const wide = TANK_RADIUS + (lane ? r + LANE_SPARE : r * TOUCH), long = hull + (lane ? r : r * TOUCH);
    if (off >= wide || ahead >= long || ahead <= -hull) continue;
    const v = Math.max(t.speed, LEAST) * SIM_DT, out = side >= 0 ? 1 : -1;
    const clear = off >= 2 * TANK_RADIUS; // beside the hull: only to the side
    const front = ahead > 0 && !clear;
    load = 0;
    const go = (a, b, crowd) => move(ground, w, (a * c - b * s) * v, (a * s + b * c) * v, t, strength, crowd);
    const any = (crowd) => go(front ? AHEAD : 0, out * SIDEWAYS, crowd) || go(0, out * SIDEWAYS, crowd)
      || (front && off < ACROSS && go(1, -out * SIDEWAYS, crowd)) || (front && (go(1, 0, crowd) || go(1, -out * ALONG, crowd)));
    const done = any(null) || any(all ? 0 : OVERLAP);
    if (off >= TANK_RADIUS + r * TOUCH) continue; // it only makes the lane wider
    if (done) t.pushing = Math.min(t.pushing || 1, strength >= EASY_PUSH * load ? QUICK_PUSH : SLOW_PUSH);
    else if (!all) t.jam = w.id;
  }
}
