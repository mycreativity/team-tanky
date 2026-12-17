// The Mule's jobs (issue #233): a side orders a building and one of its Mules drives there and builds it. Pure JavaScript,
// part of the match (src/sim/match.js), no randomness: the page and the server agree step for step.
//
// tank.jobs (a Mule's only): the current job first, at most RULES.build.queueMax after it. A job is
//   {type, state, wait, structure, tries, retryAt, checkAt, blockedAt} and what its type needs:
//   'build'     a new building: {kind, ...its footprint (x, z, dir, heading, length, width, height), terms}; `terms` {cost, buildTime}
//               what was paid for it, null until the Mule sets off; `structure` the building's id once its work started
//   'continue'  an own building that is not finished: {structure}
// Each type is a row of JOBS below; cables and mending (issue #234) become rows of their own.
//   state  'wait' until the Mule sets off, 'go' on its way, 'work' at the place
//   wait   why nothing happens now, null when something does: 'money' | 'needs' (its HQ is not finished yet) | 'blocked' (the place)
//
// The life of a job:
//   - Order (orderBuild, orderContinue): checked against the rules and the side's other plans, nothing is paid. Waiting jobs count
//     against a kind's maximum and take their place on the map (plannedOf), but reserve no money.
//   - Setting off: once the Mule is free (out of a door, no wreck in the air) and the job can start: the building is paid, a load is put
//     down where it hangs, a trip for scrap or repair ends. Without the money the Mule waits ('jobWaits').
//   - The place: it drives to a point WORK_AT metres beside the building, clear of doors, other plans and bodies (workSpot). Own idle
//     units on the place are sent aside when it comes near. Then canPlace again: the building starts (structures.js orderPlace), or the
//     place is blocked, and after RULES.build.blockedFor seconds of that the job ends.
//   - Work: the building rises in every step in which a Mule stands by it (`structure.builder`, its id, set anew each step; structures.js
//     stepStructures). A second Mule on the same building adds nothing.
//   - The end (endJob, the one way out): a building that was paid and has not started is paid back. After the start nothing is.
// A move, salvage or repair order, and the Mule's death, end all its jobs (endJobs). Automatic mode waits while a Mule has jobs.
//
// Events, told to the own side only: {type: 'jobWaits', id, side, kind, reason} when a job begins to wait for 'money' or 'needs';
// {type: 'jobEnded', id, side, job, kind, reason, why, refund, x, z} for a job that ended without its building finished: `reason`
// 'order' | 'dead' | 'blocked' (`why`: canPlace's reason) | 'unreachable' | 'locked' | 'gone' (the building fell).

import { baseDistance } from '../world/level.js';
import { TANK_RADIUS, blockBases, nearestDrivable, regionAt, relabelRegions, speedAt } from '../world/navgrid.js';
import { isSoft } from './combat.js';
import { DOORS_OF, doorPlane } from './doors.js';
import { bodyRadius, leaveBlocked, planRoute, planStart } from './drive.js';
import { homeRegion } from './match.js';
import { askPlan } from './plans.js';
import { RULES } from './rules.js';
import { dropTow, lifted, navOf, salvageNav } from './salvage.js';
import { STRUCTURES, canPlace, capCount, capOf, finishedOf, footprint, liveStructure, orderPlace, placeTerms } from './structures.js';

const WORK_AT = 4; // metres from the building where its Mule stands: clear of the ground it blocks (TANK_RADIUS)
const WORK_MIN = 3.4, WORK_REACH = 6; // metres from the building between which a standing Mule works
const LANE = 10, LANE_HALF = 6; // metres in front of a door, and to its sides, where no Mule stands to work
const ASIDE_AT = 25; // metres from the place at which the Mule has own idle units cleared off it
const ASIDE_RINGS = [1, 4, 8, 12]; // metres beyond the nearest clear distance where a unit sent aside may go
const CHECK_EVERY = 0.25; // seconds between two looks at the place
const RETRY = 1.5; // seconds between two tries to reach the place
const MAX_TRIES = 6; // tries after which the place counts as out of reach
const BAD_LANE = 1000, BAD_PLAN = 500, BAD_BODY = 200; // metres of detour a spot in a lane, on a plan or on a body counts as

/** What each job type does: `at(match, t, job)` the footprint it works on (null: gone), `start` what it needs to set off (null, a wait, or {end}), `pay`, `work` one step at the place. */
const JOBS = {
  build: {
    at: (match, t, job) => (job.structure === null ? job : liveStructure(match, job.structure)),
    start(match, t, job) {
      const need = STRUCTURES[job.kind].needs;
      if (need && !finishedOf(match, t.side, need)) return comes(match, t.side, need) ? 'needs' : { end: 'locked' };
      return match.money[t.side] < placeTerms(match, t.side, job.kind).cost ? 'money' : null;
    },
    pay(match, t, job) { job.terms = placeTerms(match, t.side, job.kind); match.money[t.side] -= job.terms.cost; },
    work(match, t, job) { if (job.structure === null) begin(match, t, job); else raise(match, t, job); },
  },
  continue: {
    at: (match, t, job) => liveStructure(match, job.structure),
    start: () => null,
    pay() {},
    work: raise,
  },
};

const newJob = (type, fields) => ({ type, state: 'wait', wait: null, structure: null, tries: 0, retryAt: 0, checkAt: 0, blockedAt: null, ...fields });

/** Whether Mule `t` is on a job it set off for: it gives way to nobody and takes no scrap. */
export const onJob = (t) => !!t.jobs?.length && t.jobs[0].state !== 'wait';

/** The live Mules of `side` among `ids` (null: all), in match order. */
const mulesOf = (match, side, ids) => match.tanks.filter((t) => t.side === side && t.hp > 0 && t.jobs && (ids === null || ids.includes(t.id)));

/** The buildings `side` has ordered and not started, as {kind, ...footprint} (the jobs themselves), in the order of its Mules. */
export function plannedOf(match, side) {
  const out = [];
  for (const t of match.tanks) if (t.side === side && t.hp > 0) for (const j of t.jobs ?? []) if (j.type === 'build' && j.structure === null) out.push(j);
  return out;
}

/** The buildings of `kind`'s cap group `side` has or has ordered (structures.js capOf is the most). */
export function capUsed(match, side, kind) {
  return capCount(match.structures, side, kind) + capCount(plannedOf(match, side).map((j) => ({ side, kind: j.kind })), side, kind);
}

/** Whether a building of `kind` of `side` is rising or ordered. */
const comes = (match, side, kind) => match.structures.some((s) => s.side === side && s.kind === kind && !s.ruin) || plannedOf(match, side).some((j) => j.kind === kind);

/** Whether Mule `t` can drive to the side's home ground; one in a door comes out on it. */
function canReach(match, t, home) {
  if (t.exit && !t.exit.arrived) return true;
  const nav = salvageNav(match), p = planStart(nav, t);
  return !!p && regionAt(nav, p.x, p.z) === home;
}

/** The Mule for a job at footprint `fp`: {t} or {reason}. Fewest jobs first, then the nearest, then the lowest id. */
function pickMule(match, side, mules, fp, full) {
  if (!mules.length) return { reason: 'mule' };
  const open = mules.filter((t) => t.jobs.length < full);
  if (!open.length) return { reason: 'queue' };
  const home = homeRegion(match, salvageNav(match), side), able = open.filter((t) => canReach(match, t, home));
  if (!able.length) return { reason: 'unreachable' };
  const d = new Map(able.map((t) => [t, baseDistance(fp, t.x, t.z)]));
  return { t: able.sort((a, b) => a.jobs.length - b.jobs.length || d.get(a) - d.get(b) || a.id - b.id)[0] };
}

const queueSize = () => 1 + RULES.build.queueMax; // the current job and those after it

/**
 * `side` orders a building of `kind` at (x, z), its front to `dir`, from one of its Mules `ids` (null: any): {ok: true, id} with the id of
 * the Mule that takes the job (the building has none yet), or {ok: false, reason}: 'ended' | 'kind' | 'locked' (the HQ neither stands nor is on
 * its way) | 'cap' (those ordered count) | 'mule' (no such live Mule) | 'queue' (their queues are full) | canPlace's ('planned': against
 * another building ordered) | 'unreachable', checked in that order. Nothing is paid here; nothing changes on a refusal.
 */
export function orderBuild(match, side, ids, kind, x, z, dir = 0) {
  if (match.result) return { ok: false, reason: 'ended' };
  if (!Object.hasOwn(STRUCTURES, kind) || !RULES.structure[kind] || (side !== 0 && side !== 1)) return { ok: false, reason: 'kind' };
  const need = STRUCTURES[kind].needs;
  if (need && !comes(match, side, need)) return { ok: false, reason: 'locked' };
  if (capUsed(match, side, kind) >= capOf(kind)) return { ok: false, reason: 'cap' };
  const mules = mulesOf(match, side, ids);
  if (!mules.length) return { ok: false, reason: 'mule' };
  if (mules.every((t) => t.jobs.length >= queueSize())) return { ok: false, reason: 'queue' };
  const place = canPlace(match, side, kind, x, z, dir, { planned: plannedOf(match, side) });
  if (!place.ok) return { ok: false, reason: place.reason };
  const fp = footprint(match.level, kind, x, z, dir), { t, reason } = pickMule(match, side, mules, fp, queueSize());
  if (!t) return { ok: false, reason };
  t.jobs.push(newJob('build', { kind, ...fp, terms: null }));
  return { ok: true, id: t.id };
}

/**
 * One of the side's Mules `ids` (null: any) goes on with its unfinished building `structureId`: {ok: true, id} (the Mule's), or
 * {ok: false, reason}: 'ended' | 'invalid' (no such own building, or finished, or a ruin) | 'mule' | 'queue' | 'unreachable'. It goes before
 * a job that only waits. A Mule that has the building among its jobs already: ok, nothing changes.
 */
export function orderContinue(match, side, ids, structureId) {
  if (match.result) return { ok: false, reason: 'ended' };
  const s = liveStructure(match, structureId);
  if (!s || s.side !== side || s.built >= 1) return { ok: false, reason: 'invalid' };
  const mules = mulesOf(match, side, ids), has = mules.find((t) => t.jobs.some((j) => j.structure === s.id));
  if (has) return { ok: true, id: has.id };
  const { t, reason } = pickMule(match, side, mules, s, queueSize());
  if (!t) return { ok: false, reason };
  const job = newJob('continue', { structure: s.id, kind: s.kind });
  if (t.jobs[0]?.state === 'wait') t.jobs.unshift(job); else t.jobs.push(job);
  return { ok: true, id: t.id };
}

/** The job is over without its building finished (see the header): the money of one that has not started comes back. */
function endJob(match, t, job, reason, why = null) {
  t.jobs.splice(t.jobs.indexOf(job), 1);
  const refund = job.structure === null ? job.terms?.cost ?? 0 : 0, at = JOBS[job.type].at(match, t, job) ?? t;
  match.money[t.side] += refund;
  match.events.push({ type: 'jobEnded', id: t.id, side: t.side, job: job.type, kind: job.kind, reason, why, refund, x: at.x, z: at.z });
}

/** All jobs of `t` end: 'order' (another order for the Mule) or 'dead'. Any other unit has none. */
export function endJobs(match, t, reason = 'order') {
  while (t.jobs?.length) endJob(match, t, t.jobs[0], reason);
}

/** True while a Mule is on its way to a job or at work (the page keeps stepping for it; one that waits for money changes nothing). */
export const jobsBusy = (match) => match.tanks.some((t) => t.hp > 0 && onJob(t));

/** One step of every Mule's current job (by id), before the buildings rise (structures.js stepStructures). */
export function stepJobs(match) {
  for (const s of match.structures) s.builder = null;
  for (const t of match.tanks) if (t.hp > 0 && t.jobs?.length) stepJob(match, t);
}

function stepJob(match, t) {
  if ((t.exit && !t.exit.arrived) || lifted(t)) return; // in a door, or a wreck in the air: after that
  const job = t.jobs[0], type = JOBS[job.type];
  if (!type.at(match, t, job)) { endJob(match, t, job, 'gone'); return; }
  if (job.state === 'wait' && !setOff(match, t, job, type)) return;
  const at = type.at(match, t, job);
  if (job.structure !== null && at.built >= 1) { t.jobs.shift(); return; } // finished
  if (t.path) { // under way
    job.state = 'go';
    if (job.structure === null && baseDistance(at, t.x, t.z) <= ASIDE_AT && due(match, job)) clearPlace(match, t, job);
    return;
  }
  if (!standsBy(match, t, at, job)) { approach(match, t, at, job); return; }
  if (job.state !== 'work') { job.state = 'work'; job.checkAt = 0; }
  type.work(match, t, job);
}

/** The Mule leaves for its job when it can start (see the header); false while it waits, or when the job ended. */
function setOff(match, t, job, type) {
  const wait = type.start(match, t, job);
  if (wait?.end) { endJob(match, t, job, wait.end); return false; }
  if (wait !== job.wait) {
    job.wait = wait;
    if (wait) match.events.push({ type: 'jobWaits', id: t.id, side: t.side, kind: job.kind, reason: wait });
  }
  if (wait) return false;
  type.pay(match, t, job);
  job.state = 'go';
  t.fetch = null; t.back = null; t.repair = null; t.path = null; t.dest = null; t.groupSlot = null;
  if (t.tow) putDown(match, t);
  return true;
}

/** The load goes to the ground where it hangs. */
function putDown(match, t) {
  dropTow(match, t);
  relabelRegions(match.nav);
  for (const k of match.tanks) if (k.hp > 0) leaveBlocked(navOf(match, k), k);
}

/** Every CHECK_EVERY seconds of the job: true. */
function due(match, job) {
  if (match.time + 1e-9 < job.checkAt) return false;
  job.checkAt = match.time + CHECK_EVERY;
  return true;
}

/** Whether the Mule stands where it can work on `at`; on its first try it also keeps out of lanes and plans. */
function standsBy(match, t, at, job) {
  const d = baseDistance(at, t.x, t.z);
  return d >= WORK_MIN && d <= WORK_REACH && (job.tries > 0 || spotCost(match, t, at, job, t) === 0);
}

/** Sends the Mule to its working place, or ends the job when it cannot get there. */
function approach(match, t, at, job) {
  job.state = 'go';
  if (match.time < job.retryAt) return;
  if (job.tries >= MAX_TRIES) { endJob(match, t, job, 'unreachable'); return; }
  if (!askPlan(match, t)) return;
  job.tries++; job.retryAt = match.time + RETRY;
  const p = workSpot(match, t, at, job);
  if (p) planRoute(salvageNav(match), t, p.x, p.z);
}

/** The grid without wrecks as it is once `at` stands. */
function gridWith(match, at, job) {
  const nav = salvageNav(match);
  if (job.structure !== null) return nav;
  const grid = { ...nav, speed: Float32Array.from(nav.speed), region: new Int32Array(nav.region.length) };
  blockBases(grid, [at]);
  relabelRegions(grid);
  return grid;
}

/** The point beside `at` where its Mule works: the cheapest (spotCost, then distance) that stays joined to the home ground. */
function workSpot(match, t, at, job) {
  const nav = salvageNav(match), grid = gridWith(match, at, job), home = homeRegion(match, grid, t.side);
  let best = null, least = Infinity;
  for (const p of around(at, WORK_AT)) {
    if (!(speedAt(nav, p.x, p.z) > 0) || regionAt(grid, p.x, p.z) !== home) continue;
    const cost = spotCost(match, t, at, job, p) + Math.hypot(p.x - t.x, p.z - t.z);
    if (cost < least) { best = p; least = cost; }
  }
  return best;
}

/** Points every 2 m round footprint `f`, `gap` metres from it. */
function around(f, gap) {
  const out = [], hu = f.length / 2 + gap, hv = f.width / 2 + gap, c = Math.cos(f.heading), s = Math.sin(f.heading);
  const add = (u, v) => out.push({ x: f.x + u * c - v * s, z: f.z + u * s + v * c });
  const cut = gap * (1 - Math.SQRT1_2); // a corner point lies on the round of the corner
  for (let u = -f.length / 2; u <= f.length / 2; u += 2) { add(u, hv); add(u, -hv); }
  for (let v = -f.width / 2; v <= f.width / 2; v += 2) { add(hu, v); add(-hu, v); }
  for (const a of [1, -1]) for (const b of [1, -1]) add(a * (hu - cut), b * (hv - cut));
  return out;
}

/** How bad point `p` is for Mule `t` to stand and work on `at` (0: good): in front of a door, on another plan, on another unit. */
function spotCost(match, t, at, job, p) {
  let cost = 0;
  if (inLane({ ...at, kind: job.kind }, p) || match.structures.some((s) => s.side === t.side && !s.ruin && s !== at && inLane(s, p))) cost += BAD_LANE;
  if (plannedOf(match, t.side).some((j) => j !== job && baseDistance(j, p.x, p.z) < bodyRadius(t) + TANK_RADIUS)) cost += BAD_PLAN;
  if (match.tanks.some((o) => o !== t && o.hp > 0 && Math.hypot(o.x - p.x, o.z - p.z) < bodyRadius(o) + bodyRadius(t))) cost += BAD_BODY;
  return cost;
}

/** Whether `p` lies in the way in front of a door of building `b` ({kind, x, z, heading}). */
function inLane(b, p) {
  return (DOORS_OF[b.kind] ?? []).some((_, i) => {
    const d = doorPlane(b, i), out = (p.x - d.x) * d.nx + (p.z - d.z) * d.nz, across = (p.x - d.x) * d.tx + (p.z - d.z) * d.tz;
    const deep = LANE + (DOORS_OF[b.kind][i].face === 0 ? STRUCTURES[b.kind].length / 2 - DOORS_OF[b.kind][i].u : 0); // a bay door lies behind the front
    return out > 0 && out < deep && Math.abs(across) < LANE_HALF;
  });
}

/** The own live units on or against footprint `at` (as canPlace measures an enemy's), the Mule `t` aside. */
const ownInWay = (match, t, at) => match.tanks.filter((o) => o !== t && o.side === t.side && o.hp > 0 && baseDistance(at, o.x, o.z) < bodyRadius(o) + TANK_RADIUS);

/** Whether unit `o` has nothing to do: no order, no target, no job; a Scorpion that stands deployed is on duty. */
const idle = (o) => (!o.path || isSoft(o)) && o.target === null && !o.exit && !o.repair && !onJob(o) && !lifted(o) && !o.fetch && !o.back && !o.deploy && !o.volley;

/** Sends the own idle units on the place aside; returns the own units still there. */
function clearPlace(match, t, job) {
  const there = ownInWay(match, t, job);
  let grid = null;
  for (const o of there) {
    if (!idle(o)) continue;
    grid ??= gridWith(match, job, job);
    const p = asidePoint(match, o, t, job, grid);
    if (p) planRoute(navOf(match, o), o, p.x, p.z);
  }
  return there;
}

/** Where `o` goes to leave the place of `job` free: the nearest clear point round it, else any drivable one. */
function asidePoint(match, o, t, job, grid) {
  const r = bodyRadius(o), home = homeRegion(match, grid, t.side), nav = navOf(match, o);
  for (const more of ASIDE_RINGS) {
    let best = null, least = Infinity;
    for (const p of around(job, r + TANK_RADIUS + more)) {
      if (!(speedAt(nav, p.x, p.z) > 0) || regionAt(grid, p.x, p.z) !== home) continue;
      const far = Math.hypot(p.x - o.x, p.z - o.z);
      if (far >= least || spotCost(match, o, job, job, p) > 0) continue;
      best = p; least = far;
    }
    if (best) return best;
  }
  return nearestDrivable(grid, o.x, o.z, Math.hypot(job.length, job.width) + r, home);
}

/** At the place, the building not started: it starts, or the place is blocked (see the header). */
function begin(match, t, job) {
  if (!due(match, job)) return;
  const own = clearPlace(match, t, job);
  if (own.some(onJob)) { job.blockedAt = null; return; } // an own Mule builds beside it, or passes: it will leave
  const r = own.length ? { ok: false, reason: 'unit' } : orderPlace(match, t.side, job.kind, job.x, job.z, job.dir, job.terms);
  if (r.ok) { job.structure = r.id; job.wait = null; job.blockedAt = null; raise(match, t, job); return; }
  job.wait = 'blocked';
  job.blockedAt ??= match.time;
  if (match.time - job.blockedAt >= RULES.build.blockedFor - 1e-6) endJob(match, t, job, 'blocked', r.reason);
}

/** The Mule works on its building this step: the first one there is the builder. */
function raise(match, t, job) {
  const s = liveStructure(match, job.structure);
  s.builder ??= t.id;
}
