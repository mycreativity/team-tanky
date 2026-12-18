// The Mule's jobs (issue #233): a side orders a building and one of its Mules drives there and builds it. Pure JavaScript,
// part of the match (src/sim/match.js), no randomness: the page and the server agree step for step.
//
// tank.jobs (a Mule's only): the current job first, at most RULES.build.queueMax after it. A job is
//   {type, state, wait, structure, tries, retryAt, checkAt, blockedAt, heldAt, arrived, sent} and what its type needs:
//   'build'     a new building: {kind, ...its footprint (x, z, dir, heading, length, width, height), terms}; `terms` {cost, buildTime}
//               what was paid for it, null until the Mule sets off; `structure` the building's id once its work started
//   'continue'  an own building that is not finished: {structure}
//   'cable'     a cable between two own buildings: {a, b}
//   'mend'      a cut piece of cable: {piece, paid, left (seconds of work)}
// Each type is a row of JOBS below. The cable of a 'build' or 'cable' job (power.js; issue #234) is `cable`, null until it sets off and for a
// building that needs none: {a (the building it starts at), b, points, length, cost, id (the cable's, null before it starts), laid (metres), tries, retryAt,
// blocks (the enemy buildings on its way that it was not planned round), looked (how many of match.structures were looked at for that)}.
//   state  'wait' until the Mule sets off, 'go' on its way, 'lay' along the way of its cable, 'work' at the place
//   wait   why nothing happens now, null when something does: 'money' | 'needs' (its HQ is not finished yet) | 'power' (none to spare, but a source
//          is coming) | 'blocked' (the place)
//
// The life of a job:
//   - Order (orderBuild, orderContinue): checked against the rules and the side's other plans, nothing is paid. Waiting jobs count
//     against a kind's maximum and take their place on the map (plannedOf), but reserve no money.
//   - Setting off: once the Mule is free (out of a door, no wreck in the air) and the job can start: the building is paid, a load is put
//     down where it hangs, a trip for scrap or repair ends. Without the money the Mule waits ('jobWaits').
//   - The cable: worked out when the Mule sets off (power.js cablePlan) and paid with the building. Up to RULES.power.freeCable metres it lies there
//     when the work on the building starts. A longer one: the Mule drives to the building it starts at and from there along its way, and each piece lies
//     once the Mule has passed its end. A 'cable' job always lays it so. Cut on the way, it goes on; the building then has no power until it is mended. When
//     the building the cable comes from falls before the work starts, the job ends ('power').
//     The way is planned on what the side knows (power.js cableWay). When an enemy building turns out to stand on the part still to lay, seen from afar
//     or met by the Mule (then its side has seen it from now on), that part alone is planned again from where the Mule lays (meets); with no way
//     left the job ends ('unreachable'). The price stays what was paid when it set off, however much longer the way gets.
//   - The place: it drives to a point WORK_AT metres beside the building, clear of doors, other plans and bodies (workSpot). Own idle
//     units on the place are sent aside when it comes near. Then canPlace again: the building starts (structures.js orderPlace), or the
//     place is blocked, and after RULES.build.blockedFor seconds of that the job ends. Own units still driving off do not count as that,
//     for MOVING_FOR seconds at most (WORKING_FOR for a Mule on a job): then the job ends as well.
//   - Work: the building rises in every step in which a Mule stands by it (`structure.builder`, its id, set anew each step; structures.js
//     stepStructures). A second Mule on the same building adds nothing.
//   - The end (endJob, the one way out): a building that was paid and has not started is paid back. After the start nothing is.
//     What was paid for a cable comes back but for the price of the metres that lie (never less than nothing); those stay, without current.
// A move, salvage or repair order, and the Mule's death, end all its jobs (endJobs). Automatic mode waits while a Mule has jobs.
//
// Events, told to the own side only: {type: 'jobWaits', id, side, kind, reason} when a job begins to wait for 'money', 'needs' or 'power' (`kind` 'cable' for a cable or a cut);
// {type: 'jobEnded', id, side, job, kind, reason, why, refund, x, z} for a job that ended without its building finished: `reason`
// 'order' | 'dead' | 'blocked' (`why`: canPlace's reason) | 'unreachable' | 'locked' | 'power' | 'gone' (the building fell).

import { baseDistance } from '../world/level.js';
import { TANK_RADIUS, blockBases, nearestDrivable, regionAt, relabelRegions, speedAt } from '../world/navgrid.js';
import { isSoft } from './combat.js';
import { DOORS_OF, doorPlane } from './doors.js';
import { SIM_DT, bodyRadius, leaveBlocked, planRoute, planStart } from './drive.js';
import { homeRegion } from './match.js';
import { askPlan } from './plans.js';
import { cableCost, cablePlan, cableWay, isPieceId, isSource, joinCable, laidOf, layTo, makes, mendCost, mendPiece, nearestOnLine, partOf, pieceOf, spareFor, startCable, turnCable, wayLength } from './power.js';
import { RULES } from './rules.js';
import { dropTow, lifted, navOf, salvageNav } from './salvage.js';
import { STRUCTURES, canPlace, capCount, capOf, finishedOf, footprint, isKnown, knownSalvageNav, liveStructure, onWay, orderPlace, placeTerms } from './structures.js';
import { endRepair } from './repair.js'; // repair.js imports from here too: safe, both are only used inside functions

const WORK_AT = 4; // metres from the building where its Mule stands: clear of the ground it blocks (TANK_RADIUS)
const WORK_MIN = 3.4, WORK_REACH = 6; // metres from the building between which a standing Mule works
const LANE = 10, LANE_HALF = 6; // metres in front of a door, and to its sides, where no Mule stands to work
const ASIDE_AT = 25; // metres from the place at which the Mule has own idle units cleared off it
const ASIDE_FREE = 1; // metres kept free round the Mule's way and between two units sent aside
const ASIDE_RINGS = [0, 4, 8, 12, 16, 24]; // metres beyond the Mule's lane round the building where a unit sent aside may go
const HELD_FOR = 0.8, SAME_WAY = 6; // seconds a unit sent aside is held up before it goes elsewhere, and metres from its last goal that count as elsewhere
const MOVING_FOR = 15, WORKING_FOR = 30; // seconds in all the Mule waits at the place for own units that drive off, and for an own Mule on a job
const CHECK_EVERY = 0.25; // seconds between two looks at the place
const RETRY = 1.5; // seconds between two tries to reach the place
const MAX_TRIES = 6; // tries after which the place counts as out of reach
const LAY_REACH = 4; // metres from its way within which a Mule lays cable
const LAY_AHEAD = 12; // metres further along its way at most that it may be in one step (a way that comes back on itself is not skipped)
const MEET_AT = 6; // metres from a building nobody of its side has seen at which the Mule that lays a cable has run into it
const SHORT_REACH = 8; // metres from a cable without a way of its own (two buildings close together) at which the Mule lays it
const BAD_LANE = 1000, BAD_PLAN = 500, BAD_BODY = 200; // metres of detour a spot in a lane, on a plan or on a body counts as

const LOOKING = 'looking'; // a job's way is worked out in a later step (plans.js): not told, it only lasts some steps

/**
 * What each job type does: `at(match, t, job)` the footprint it works on (null: gone), `start` what it needs to set off (null, a wait, or {end}), `pay`,
 * `work` one step at the place, `done` whether its aim is there already, `lays` whether its Mule drives along its cable.
 */
const JOBS = {
  build: {
    at: (match, t, job) => (job.structure === null ? job : liveStructure(match, job.structure)),
    start(match, t, job) {
      const need = STRUCTURES[job.kind].needs;
      if (need && !finishedOf(match, t.side, need)) return comes(match, t.side, need) ? 'needs' : { end: 'locked' };
      const wait = planned(match, t, job, () => cablePlan(match, t.side, job.kind, job, { underway: underway(match, t.side, job) }));
      if (wait) return wait;
      return match.money[t.side] < placeTerms(match, t.side, job.kind).cost + job.plan.cost ? 'money' : null;
    },
    pay(match, t, job) {
      job.terms = placeTerms(match, t.side, job.kind);
      takeCable(match, t, job, null);
      match.money[t.side] -= job.terms.cost;
    },
    work(match, t, job) { if (job.structure === null) begin(match, t, job); else raise(match, t, job); },
    done: (match, t, job) => job.structure !== null && liveStructure(match, job.structure).built >= 1,
    lays: (job) => job.structure === null && job.cable !== null && job.cable.length > RULES.power.freeCable && job.cable.laid < job.cable.length,
  },
  continue: {
    at: (match, t, job) => liveStructure(match, job.structure),
    start: () => null,
    pay() {},
    work: raise,
    done: (match, t, job) => liveStructure(match, job.structure).built >= 1,
    lays: () => false,
  },
  cable: {
    at: (match, t, job) => liveStructure(match, job.a) && liveStructure(match, job.b),
    start(match, t, job) {
      const wait = planned(match, t, job, () => joinPlan(match, t, job));
      return wait ?? (match.money[t.side] < job.plan.cost ? 'money' : null);
    },
    pay(match, t, job) { takeCable(match, t, job, job.plan.b); },
    work() {}, // all of it is done on the way
    done: (match, t, job) => job.cable?.laid >= job.cable?.length,
    lays: (job) => job.cable !== null,
  },
  mend: {
    at(match, t, job) { const p = pieceOf(match, job.piece); return p && { x: p.x, z: p.z, heading: 0, length: 0, width: 0 }; },
    start: (match, t, job) => (match.money[t.side] < mendCost(pieceOf(match, job.piece)) ? 'money' : null),
    pay(match, t, job) { job.paid = mendCost(pieceOf(match, job.piece)); match.money[t.side] -= job.paid; },
    work(match, t, job) {
      job.left -= SIM_DT;
      if (job.left > 1e-9) return;
      mendPiece(match, pieceOf(match, job.piece));
      job.paid = 0;
    },
    done(match, t, job) { // also when another Mule was first: what this one paid comes back
      if (!(pieceOf(match, job.piece).hp > 0)) return false;
      match.money[t.side] += job.paid; job.paid = 0;
      return true;
    },
    lays: () => false,
  },
};

/** The cable of `job` is worked out with `plan()`, again when a building or cable changed since: null once `job.plan` is there, else what the job waits for. */
function planned(match, t, job, plan) {
  const known = match.structures.filter((s) => isKnown(s, t.side)); // what it does not know changes nothing it could notice
  const rev = `${match.cableRev}|${known.length}|${known.filter((s) => s.built >= 1).length}|${known.filter((s) => s.ruin).length}|${underway(match, t.side, job)}`;
  if (job.plan && job.planRev === rev) return null;
  if (job.planRev === rev && job.wait === 'power') return powerComes(match, t) ? 'power' : { end: 'power' }; // nothing changed here: still none
  if (!askPlan(match, t)) return LOOKING;
  const p = plan();
  job.planRev = rev; job.plan = p.ok ? p : null;
  if (p.ok) return null;
  return p.reason === 'power' && powerComes(match, t) ? 'power' : { end: p.reason };
}

/** Whether a source of the side of `t` rises, or another of its Mules has one to build. */
const powerComes = (match, t) => match.structures.some((s) => s.side === t.side && !s.ruin && s.built < 1 && makes(s.kind) > 0)
  || match.tanks.some((o) => o !== t && o.side === t.side && o.hp > 0 && o.jobs?.some((j) => j.type === 'build' && j.structure === null && makes(j.kind) > 0));

/** The buildings from which the side's other jobs under way take power for a building that has not started: [id]. */
const underway = (match, side, job) => plannedOf(match, side).filter((j) => j !== job && j.cable && !isSource(j.kind)).map((j) => j.cable.a);

/** The cable between the two buildings of a 'cable' job, from the one nearest to its Mule. */
function joinPlan(match, t, job) {
  const ends = [job.a, job.b].map((id) => liveStructure(match, id));
  if (baseDistance(ends[1], t.x, t.z) < baseDistance(ends[0], t.x, t.z)) ends.reverse();
  const points = cableWay(match, t.side, ends[0], ends[1]);
  if (!points) return { ok: false, reason: 'unreachable' };
  const length = wayLength(points);
  return { ok: true, a: ends[0].id, b: ends[1].id, points, length, cost: cableCost(length) };
}

/** The planned cable becomes the job's, and is paid. */
function takeCable(match, t, job, b) {
  const { a, points, length, cost } = job.plan;
  match.money[t.side] -= cost;
  job.cable = a === null ? null : { a, b, points, length, cost, id: null, laid: 0, tries: 0, retryAt: 0, blocks: [], looked: 0 };
  if (job.cable) lookAhead(match, t, job.cable);
  job.plan = null;
}

/** The enemy buildings on the way of cable `c` still to lay that its side does not know: its Mule will meet them. */
function lookAhead(match, t, c) {
  c.blocks = onWay(match, partOf(c.points, c.laid, c.length), match.structures.filter((b) => !isKnown(b, t.side)));
  c.looked = match.structures.length;
}

const cableOf = (match, job) => match.cables.find((c) => c.id === job.cable.id);

const newJob = (type, fields) => ({ type, state: 'wait', wait: null, structure: null, tries: 0, retryAt: 0, checkAt: 0, blockedAt: null, heldAt: null, arrived: false, sent: {}, cable: null, plan: null, planRev: null, ...fields });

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

/** Whether Mule `t` can drive to the side's home ground on `nav`, the ground its side knows; one in a door comes out on it. */
function canReach(nav, t, home) {
  if (t.exit && !t.exit.arrived) return true;
  const p = planStart(nav, t);
  return !!p && regionAt(nav, p.x, p.z) === home;
}

/** The Mule for a job at footprint `fp`: {t} or {reason}. Fewest jobs first, then the nearest, then the lowest id. */
function pickMule(match, side, mules, fp, full) {
  if (!mules.length) return { reason: 'mule' };
  const open = mules.filter((t) => t.jobs.length < full);
  if (!open.length) return { reason: 'queue' };
  const nav = knownSalvageNav(match, side), home = homeRegion(match, nav, side), able = open.filter((t) => canReach(nav, t, home));
  if (!able.length) return { reason: 'unreachable' };
  const d = new Map(able.map((t) => [t, baseDistance(fp, t.x, t.z)]));
  return { t: able.sort((a, b) => a.jobs.length - b.jobs.length || d.get(a) - d.get(b) || a.id - b.id)[0] };
}

const queueSize = () => 1 + RULES.build.queueMax; // the current job and those after it

/**
 * `side` orders a building of `kind` at (x, z), its front to `dir`, from one of its Mules `ids` (null: any): {ok: true, id} with the id of
 * the Mule that takes the job (the building has none yet), or {ok: false, reason}: 'ended' | 'kind' | 'locked' (the HQ neither stands nor is on
 * its way) | 'cap' (those ordered count) | 'mule' (no such live Mule) | 'queue' (their queues are full) | canPlace's ('planned': against
 * another building ordered) | 'unreachable' | 'power' (no network has power to spare, powerFor), checked in that order. Nothing is paid here; nothing changes on a refusal.
 */
export function orderBuild(match, side, ids, kind, x, z, dir = 0) {
  if (match.result) return { ok: false, reason: 'ended' };
  if (!Object.hasOwn(STRUCTURES, kind) || !RULES.structure[kind] || (side !== 0 && side !== 1)) return { ok: false, reason: 'kind' };
  if (STRUCTURES[kind].trial && !match.trial) return { ok: false, reason: 'kind' }; // issue #265: the Airbase only in the sandbox
  const need = STRUCTURES[kind].needs;
  if (need && !comes(match, side, need)) return { ok: false, reason: 'locked' };
  if (capUsed(match, side, kind) >= capOf(kind)) return { ok: false, reason: 'cap' };
  let mules = mulesOf(match, side, ids);
  if (!mules.length) return { ok: false, reason: 'mule' };
  if (STRUCTURES[kind].group === 'turret') { // issue #242: only an upgraded Mule starts a turret (repair.js orderUpgradeMule); any Mule goes on with one
    mules = mules.filter((t) => t.upgraded);
    if (!mules.length) return { ok: false, reason: 'upgrade' };
  }
  if (mules.every((t) => t.jobs.length >= queueSize())) return { ok: false, reason: 'queue' };
  const place = canPlace(match, side, kind, x, z, dir, { planned: plannedOf(match, side) });
  if (!place.ok) return { ok: false, reason: place.reason };
  const fp = footprint(match.level, kind, x, z, dir), { t, reason } = pickMule(match, side, mules, fp, queueSize());
  if (!t) return { ok: false, reason };
  if (!powerFor(match, side, kind, fp).ok) return { ok: false, reason: 'power' };
  t.jobs.push(newJob('build', { kind, ...fp, terms: null }));
  return { ok: true, id: t.id };
}

/**
 * Whether there is power for a building of `kind` of `side` on footprint `fp` once all it ordered stands: power.js spareFor ({ok, a, spare}). A Plant and the
 * HQ need none.
 */
export const powerFor = (match, side, kind, fp) => spareFor(match, side, kind, fp, orderedOf(match, side));
/** What `side` ordered and not started, as spareFor and cablePreview want it: with `from`, the building a job under way lays its cable from. */
export const orderedOf = (match, side) => plannedOf(match, side).map((j) => ({ ...j, from: j.cable?.a ?? null }));

/** Puts `job` before the first job of `t` when that one only waits, else behind all. */
function putFirst(t, job) {
  if (t.jobs[0]?.state === 'wait') t.jobs.unshift(job); else t.jobs.push(job);
}

/** Whether a cable joins buildings `a` and `b` (a cut one too), or a Mule has the job to lay one. */
const joined = (match, side, a, b) => match.cables.some((c) => (c.a === a && c.b === b) || (c.a === b && c.b === a))
  || match.tanks.some((t) => t.side === side && t.hp > 0 && t.jobs?.some((j) => j.type === 'cable' && ((j.a === a && j.b === b) || (j.a === b && j.b === a))));

/**
 * One of the side's Mules `ids` (null: any) lays a cable between its buildings `a` and `b`: {ok: true, id} (the Mule's), or {ok: false, reason}: 'ended' |
 * 'invalid' (not two different own buildings that are no ruins) | 'joined' (a cable lies between them already, or is ordered; a cut one can be mended) |
 * 'mule' | 'queue' | 'unreachable'. It is paid when the Mule sets off (power.js cableCost), and goes before a job that only waits.
 */
export function orderJoin(match, side, ids, a, b) {
  if (match.result) return { ok: false, reason: 'ended' };
  const ends = [a, b].map((id) => liveStructure(match, id));
  if (a === b || ends.some((s) => !s || s.side !== side)) return { ok: false, reason: 'invalid' };
  if (joined(match, side, a, b)) return { ok: false, reason: 'joined' };
  const { t, reason } = pickMule(match, side, mulesOf(match, side, ids), ends[0], queueSize());
  if (!t) return { ok: false, reason };
  putFirst(t, newJob('cable', { kind: 'cable', a, b }));
  return { ok: true, id: t.id };
}

/**
 * One of the side's Mules `ids` (null: any) mends the cut piece of cable `pieceId`: {ok: true, id} (the Mule's), or {ok: false, reason}: 'ended' | 'invalid'
 * (no own piece, or not cut) | 'mule' | 'queue' | 'unreachable'. It costs what the piece costs (power.js mendCost), paid when the Mule sets off, and goes
 * before a job that only waits. A Mule that has it among its jobs already: ok, nothing changes.
 */
export function orderMend(match, side, ids, pieceId) {
  if (match.result) return { ok: false, reason: 'ended' };
  const p = isPieceId(pieceId) ? pieceOf(match, pieceId) : null;
  if (!p || p.side !== side || p.hp > 0) return { ok: false, reason: 'invalid' };
  const mules = mulesOf(match, side, ids), has = mules.find((t) => t.jobs.some((j) => j.type === 'mend' && j.piece === pieceId));
  if (has) return { ok: true, id: has.id };
  const { t, reason } = pickMule(match, side, mules, { x: p.x, z: p.z, heading: 0, length: 0, width: 0 }, queueSize());
  if (!t) return { ok: false, reason };
  putFirst(t, newJob('mend', { kind: 'cable', piece: pieceId, paid: 0, left: RULES.power.mendTime }));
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
  putFirst(t, newJob('continue', { structure: s.id, kind: s.kind }));
  return { ok: true, id: t.id };
}

/** The job is over without its end reached (see the header): the money of a building that has not started comes back, and of a cable or a cut what is not done. */
function endJob(match, t, job, reason, why = null) {
  t.jobs.splice(t.jobs.indexOf(job), 1);
  const at = JOBS[job.type].at(match, t, job) ?? t, cable = job.cable && job.structure === null ? Math.max(0, job.cable.cost - cableCost(job.cable.id === null ? 0 : laidOf(cableOf(match, job)))) : 0;
  const refund = (job.structure === null ? job.terms?.cost ?? 0 : 0) + (job.paid ?? 0) + cable;
  match.money[t.side] += refund;
  match.events.push({ type: 'jobEnded', id: t.id, side: t.side, job: job.type, kind: job.kind, reason, why, refund, x: at.x, z: at.z });
}

/** All jobs of `t` end: 'order' (another order for the Mule) or 'dead'. Any other unit has none. */
export function endJobs(match, t, reason = 'order') {
  while (t.jobs?.length) endJob(match, t, t.jobs[0], reason);
}

/** True while a Mule is on its way to a job or at work or about to set off (the page keeps stepping for it; one that waits for money changes nothing). */
export const jobsBusy = (match) => match.tanks.some((t) => t.hp > 0 && (onJob(t) || (t.jobs?.length > 0 && t.jobs[0].wait === null)));

/** One step of every Mule's current job (by id), before the buildings rise (structures.js stepStructures). */
export function stepJobs(match) {
  for (const s of match.structures) s.builder = null;
  for (const t of match.tanks) if (t.hp > 0 && t.jobs?.length) stepJob(match, t);
}

function stepJob(match, t) {
  if ((t.exit && !t.exit.arrived) || lifted(t)) return; // in a door, or a wreck in the air: after that
  const job = t.jobs[0], type = JOBS[job.type];
  if (!type.at(match, t, job)) { endJob(match, t, job, 'gone'); return; }
  if (type.done(match, t, job)) { t.jobs.shift(); return; } // finished; also by another Mule while this one waits
  if (job.state === 'wait' && !setOff(match, t, job, type)) return;
  const at = type.at(match, t, job);
  if (job.cable && job.structure === null && !liveStructure(match, job.cable.a)) { endJob(match, t, job, 'power'); return; } // where its power comes from is gone
  const laying = type.lays(job);
  if (laying) lay(match, t, job);
  if (laying || t.path) { // under way
    if (!laying) job.state = 'go';
    if (t.path && t.jobs[0] === job && startsNew(job) && baseDistance(at, t.x, t.z) <= ASIDE_AT && due(match, job)) clearPlace(match, t, job);
    return;
  }
  if (!standsBy(match, t, at, job)) { approach(match, t, at, job); return; }
  if (job.state !== 'work') { job.state = 'work'; job.checkAt = 0; job.arrived = true; job.tries = 0; } // pushed off later, it has all its tries again
  type.work(match, t, job);
}

/** The Mule leaves for its job when it can start (see the header); false while it waits, or when the job ended. */
function setOff(match, t, job, type) {
  const wait = type.start(match, t, job);
  if (wait?.end) { endJob(match, t, job, wait.end); return false; }
  if (wait === LOOKING) return false;
  if (wait !== job.wait) {
    job.wait = wait;
    if (wait) match.events.push({ type: 'jobWaits', id: t.id, side: t.side, kind: job.kind, reason: wait });
  }
  if (wait) return false;
  type.pay(match, t, job);
  job.state = 'go';
  t.fetch = null; t.back = null; endRepair(match, t); t.path = null; t.dest = null; t.groupSlot = null;
  if (t.tow) putDown(match, t);
  return true;
}

/** Whether `job` is for a building that does not stand yet: its place is still free ground. */
const startsNew = (job) => job.type === 'build' && job.structure === null;

/**
 * One step of laying: to the building the cable starts at, then along its way; what the Mule has passed lies. Pushed off the way it goes on to the end by
 * itself (drive.js). At the end of a 'cable' job the cable joins its buildings; that of a new building does once the work there starts.
 */
function lay(match, t, job) {
  const c = job.cable, way = c.points.slice(1, -1), short = !way.length, from = way[0] ?? c.points[0], to = way[way.length - 1] ?? c.points[1];
  const near = (p) => Math.hypot(p.x - t.x, p.z - t.z) <= (short ? SHORT_REACH : LAY_REACH);
  if (meets(match, t, job, job.state === 'lay' && !t.path && near(to))) return;
  if (job.state === 'lay') {
    const p = nearestOnLine(c.points, t.x, t.z, c.laid, c.laid + LAY_AHEAD);
    if (p.d <= LAY_REACH) c.laid = Math.max(c.laid, p.s);
    if (!t.path && near(to)) c.laid = c.length;
    layTo(match, cableOf(match, job), c.laid);
    if (c.laid >= c.length) {
      if (job.type === 'cable') joinCable(match, cableOf(match, job), c.b);
      return;
    }
    if (!t.path) driveTo(match, t, job, to);
    return;
  }
  if (t.path) { job.state = 'go'; return; }
  if (!near(from)) { driveTo(match, t, job, from); return; }
  job.state = 'lay';
  c.id = startCable(match, t.side, c.a, c.points).id;
  c.tries = 0; c.retryAt = 0;
  follow(t, way.slice(1));
}

/** The Mule drives along its cable, corner by corner (found on a grid without wrecks, as a Mule drives). */
function follow(t, corners) {
  if (!corners.length) return;
  const to = corners[corners.length - 1];
  t.path = corners.map((p) => ({ x: p.x, z: p.z })); t.dest = { x: to.x, z: to.z };
  t.pathFells = false; t.overWrecks = true; t.held = 0;
}

/**
 * Whether an enemy building stands on the part of the job's cable still to lay, now that its side knows of it or the Mule has run into it (`there`: the
 * Mule is where it must be found): then that part is planned again (see the header), and nothing else happens in this step.
 */
function meets(match, t, job, there = false) {
  const c = job.cable, left = () => partOf(c.points, c.laid, c.length);
  if (c.looked < match.structures.length) { // built since
    c.blocks.push(...onWay(match, left(), match.structures.slice(c.looked).filter((b) => b.side !== t.side)));
    c.looked = match.structures.length;
  }
  const met = c.blocks.filter((b) => there || isKnown(b, t.side) || baseDistance(b, t.x, t.z) <= MEET_AT);
  if (!met.length) return false;
  if (!onWay(match, left(), met).length) { c.blocks = c.blocks.filter((b) => !met.includes(b)); return false; } // the Mule is past it
  for (const b of met) b.seen[t.side] = true;
  if (askPlan(match, t)) turn(match, t, job);
  return true;
}

/** The rest of the job's cable gets another way, from where the Mule lays; all of it when nothing is laid yet. */
function turn(match, t, job) {
  const c = job.cable, begun = c.id !== null, there = begun ? partOf(c.points, 0, c.laid) : [], end = there[there.length - 1];
  const way = cableWay(match, t.side, begun ? { ...end, heading: 0, length: 0, width: 0 } : liveStructure(match, c.a), c.b === null ? job : liveStructure(match, c.b), c.b === null ? [job] : []);
  if (!way) { endJob(match, t, job, 'unreachable'); return; }
  c.points = begun ? [...there, ...way.slice(1)].filter((p, i, all) => !i || p.x !== all[i - 1].x || p.z !== all[i - 1].z) : way;
  c.length = wayLength(c.points); c.tries = 0; c.retryAt = 0;
  lookAhead(match, t, c);
  t.path = null; t.dest = null;
  if (!begun) return;
  turnCable(match, cableOf(match, job), c.points);
  follow(t, way.slice(1, -1));
}

/** Sends the Mule of a cable to `p`, or ends the job when it cannot get there. */
function driveTo(match, t, job, p) {
  const c = job.cable;
  if (match.time < c.retryAt) return;
  if (c.tries >= MAX_TRIES) { endJob(match, t, job, 'unreachable'); return; }
  if (!askPlan(match, t)) return;
  c.tries++; c.retryAt = match.time + RETRY;
  planRoute(salvageNav(match), t, p.x, p.z);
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

/** Whether the Mule stands where it can work on `at`; before it set out for a spot of its own choice it also keeps out of lanes and plans. */
function standsBy(match, t, at, job) {
  const d = baseDistance(at, t.x, t.z);
  return d >= WORK_MIN && d <= WORK_REACH && (job.arrived || job.tries > 0 || spotCost(match, t, at, job, t) === 0);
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
  if (!startsNew(job)) return nav;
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

/** Metres from `o` to the nearest side of footprint `f` it stands on. */
function edge(f, o) {
  const c = Math.cos(f.heading), s = Math.sin(f.heading), dx = o.x - f.x, dz = o.z - f.z;
  return Math.min(f.length / 2 - Math.abs(dx * c + dz * s), f.width / 2 - Math.abs(dz * c - dx * s));
}

/** Sends the own idle units on the place aside, the outer ones first and no two across each other; returns the own units still there. */
function clearPlace(match, t, job) {
  const there = ownInWay(match, t, job);
  const stuck = (o) => !!job.sent[o.id] && o.path && o.held > HELD_FOR && o.target === null; // held up by another: it tries another way
  let grid = null;
  for (const o of there.filter((o) => idle(o) || stuck(o)).sort((a, b) => baseDistance(job, b.x, b.z) - baseDistance(job, a.x, a.z) || edge(job, a) - edge(job, b) || a.id - b.id)) {
    grid ??= gridWith(match, job, job);
    const p = asidePoint(match, o, t, job, grid);
    if (!p) continue; // it goes once the others are out of its way
    o.held = 0;
    if (planRoute(navOf(match, o), o, p.x, p.z).ok) job.sent[o.id] = { x: p.x, z: p.z };
  }
  return there;
}

/**
 * Where `o` goes to leave the place of `job` free: the nearest point off the Mule's lane round it and off its way there, clear of the
 * other units and of where they are going, with as few bodies as can be on the straight way to it; else any drivable one.
 */
function asidePoint(match, o, t, job, grid) {
  const r = bodyRadius(o), home = homeRegion(match, grid, t.side), nav = navOf(match, o);
  const lane = WORK_AT + bodyRadius(t) + r + ASIDE_FREE, to = t.dest ?? t;
  const taken = (p) => match.tanks.some((k) => k !== o && k !== t && k.hp > 0 && k.path && k.dest && Math.hypot(k.dest.x - p.x, k.dest.z - p.z) < bodyRadius(k) + r + ASIDE_FREE);
  const others = match.tanks.filter((k) => k !== o && k !== t && k.hp > 0);
  const last = job.sent[o.id]; // where it did not get to
  const near = (c, k, p) => (c.x - o.x) * (p.x - o.x) + (c.z - o.z) * (p.z - o.z) > 0 && segmentDistance(c, o, p) < bodyRadius(k) + r; // one it only touches and leaves behind is not in its way
  const inTheWay = (p) => +near(to, t, p) + +(to !== t && near(t, t, p)) + others.filter((k) => near(k, k, p)).length; // bodies on the straight way there
  let best = null, least = Infinity;
  for (const more of ASIDE_RINGS) {
    for (const p of around(job, lane + more)) {
      const far = Math.hypot(p.x - o.x, p.z - o.z) + BAD_BODY * (inTheWay(p) + (last && Math.hypot(p.x - last.x, p.z - last.z) < SAME_WAY ? 2 : 0));
      if (far >= least || !(speedAt(nav, p.x, p.z) > 0) || regionAt(grid, p.x, p.z) !== home) continue;
      if (segmentDistance(p, t, to) < bodyRadius(t) + r + ASIDE_FREE || taken(p) || spotCost(match, o, job, job, p) > 0) continue;
      best = p; least = far;
    }
  }
  return best ?? nearestDrivable(grid, o.x, o.z, Math.hypot(job.length, job.width) + r, home);
}

/** Metres from `p` to the segment `a`-`b`. */
function segmentDistance(p, a, b) {
  const dx = b.x - a.x, dz = b.z - a.z, len = dx * dx + dz * dz;
  const k = len > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / len)) : 0;
  return Math.hypot(p.x - a.x - k * dx, p.z - a.z - k * dz);
}

/** At the place, the building not started: it starts, or the place is blocked (see the header). */
function begin(match, t, job) {
  if (!due(match, job)) return;
  const own = clearPlace(match, t, job);
  if (own.length) { // own units that will leave do not count as a blocked place, up to a limit
    job.heldAt ??= match.time;
    const limit = own.some(onJob) ? WORKING_FOR : own.some((o) => o.path) ? MOVING_FOR : 0;
    if (match.time - job.heldAt < limit - 1e-6) { job.blockedAt = null; return; }
    if (limit) { endJob(match, t, job, 'blocked', 'unit'); return; }
  }
  if (!own.length && job.cable?.id === null && meets(match, t, job, true)) return; // a short cable, laid at once: the Mule finds what stands on its way
  const r = own.length ? { ok: false, reason: 'unit' } : orderPlace(match, t.side, job.kind, job.x, job.z, job.dir, job.terms);
  if (r.ok) {
    if (job.cable) joinCable(match, job.cable.id === null ? startCable(match, t.side, job.cable.a, job.cable.points) : cableOf(match, job), r.id);
    job.structure = r.id; job.wait = null; job.blockedAt = null;
    raise(match, t, job);
    return;
  }
  job.wait = 'blocked';
  job.blockedAt ??= match.time;
  if (match.time - job.blockedAt >= RULES.build.blockedFor - 1e-6) endJob(match, t, job, 'blocked', r.reason);
}

/** The Mule works on its building this step: the first one there is the builder. */
function raise(match, t, job) {
  const s = liveStructure(match, job.structure);
  s.builder ??= t.id;
}
