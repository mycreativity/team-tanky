// The HQ's rocket turret, "Hornet" (owner, 6 December 2026; 7 December: 20 damage, rockets fly an arc, see RULES.hq.defence.arc and combat.js shellAt).
// Pure JavaScript. Each live HQ fires at the nearest live enemy tank (any kind) whose distance to
// its footprint (hqGap) is at most RULES.hq.defence.range and that the launcher sees: the line of
// sight runs from the footprint's edge towards the target (baseAimPoint, so its own box does not
// block it) at the launcher's height, RULES.hq.defence.muzzleHeight above the floor (the highest ground
// under the footprint, as the base view stands it), to SIGHT_HEIGHT above the target's ground
// (sight.js lineClear; wrecks and placed buildings block). It fires at most every `reload` seconds, through the normal
// shell flow (combat.js fireShell: hit chance by distance, cover and dodge from match.rng, 10 %
// floor), with the shooter id = the HQ's (negative) id, so the stats count its shots, hits and
// kills for its side. Never after the HQ's hp reached 0.
// Story 05: the same loop (stepDefences) also runs every finished, live turret (STRUCTURES gun: gunTurret "Badger", rocketTurret "Hornet") after the
// HQs, in structure id order: rule RULES.structure[kind] (range with the height bonus as for tanks, minRange, splash), the launcher at the footprint's
// centre, `muzzleHeight` above the floor; the head (`turret`, a world angle) turns at `turretRate` towards the target and the turret fires only within
// AIM_TOLERANCE of it, so a fast unit can outrun it (the HQ's launcher turns only in the view). A turret picks a target also while reloading, so the head follows it. The launcher sits MOUNT metres from the
// HQ's centre (u along its heading, v across), on the command block's roof
// (tools/blender/kit/base_hq.py LAUNCHER).

import { baseGroundRange, sampleHeight } from '../world/level.js';
import { fireShell, rangeOver } from './combat.js';
import { SIM_DT, turnTurret } from './drive.js';
import { hqGap } from './hq.js';
import { RULES } from './rules.js';
import { SIGHT_HEIGHT, baseAimPoint, lineClear } from './sight.js';
import { STRUCTURES, sightBoxes } from './structures.js';

export const MOUNT = { u: -3.4, v: 0.0 };

const floors = new WeakMap(); // hq -> floor height (its footprint never moves)

/** The muzzle point {x, y, z} of `hq`'s launcher. */
export function launcherPoint(match, hq) {
  let y = floors.get(hq);
  if (y === undefined) floors.set(hq, y = baseGroundRange(match.level, hq)[1]);
  const c = Math.cos(hq.heading), s = Math.sin(hq.heading);
  return { x: hq.x + MOUNT.u * c - MOUNT.v * s, y: y + RULES.hq.defence.muzzleHeight, z: hq.z + MOUNT.u * s + MOUNT.v * c };
}

/** The pitch (rad) a rocket leaves at: the slope of its path at the start (a 'shot' event with `arc`, or a straight shell's line). */
export function launchPitch(e) {
  const d = Math.hypot(e.to.x - e.x, e.to.z - e.z) || 1;
  return Math.atan(((e.to.y - e.y) + 4 * (e.arc ?? 0)) / d);
}

/** The pit a live structure's gun stands on: its footprint's highest ground (cached; a structure never moves). */
function floorOf(match, s) {
  let y = floors.get(s);
  if (y === undefined) floors.set(s, y = baseGroundRange(match.level, s)[1]);
  return y;
}

const AIM_TOLERANCE = 0.05; // rad; a turret fires this close to its target's bearing (as combat.js)
const isTurret = (s) => !!STRUCTURES[s.kind]?.gun;

/** The live, finished turrets of `match`, in id order. */
function* turrets(match) {
  for (const s of match.structures ?? []) if (!s.ruin && s.built >= 1 && s.hp > 0 && isTurret(s)) yield s;
}

/** True when a live HQ or turret has a live enemy tank within its range (a cheap test for matchBusy). */
export function hqEnemyInRange(match) {
  for (const hq of match.hqs ?? []) {
    if (hq.hp <= 0) continue;
    for (const t of match.tanks) if (t.hp > 0 && t.side !== hq.side && !(t.exit && !t.exit.arrived) && hqGap(hq, t.x, t.z) <= RULES.hq.defence.range) return true;
  }
  for (const s of turrets(match)) {
    const reach = RULES.structure[s.kind].range * (1 + RULES.heightBonusMax);
    for (const t of match.tanks) if (t.hp > 0 && t.side !== s.side && !(t.exit && !t.exit.arrived) && hqGap(s, t.x, t.z) <= reach) return true;
  }
  return false;
}

/**
 * One defence `b` (an HQ launcher or a turret) for one step: reload; keep the lock while the target stays valid (a live enemy, out of the bay, in range,
 * line clear), else pick the nearest valid one (and lock it); turn (turrets) and fire. `rule`, `from` the gun's numbers and muzzle point.
 */
function stepOne(match, b, rule, from, turret) {
  b.reload = Math.max(0, (b.reload ?? 0) - SIM_DT);
  const floor = turret ? floorOf(match, b) : 0;
  const reach = (t) => (turret ? rangeOver(rule.range, floor - sampleHeight(match.level, t.x, t.z)) : rule.range);
  const valid = (t) => {
    if (t.hp <= 0 || t.side === b.side || (t.exit && !t.exit.arrived)) return false;
    const gap = hqGap(b, t.x, t.z);
    if (gap > reach(t) || gap < (rule.minRange ?? 0)) return false;
    const edge = baseAimPoint(b, t.x, t.z); // the line starts just outside the gun's own box, as canSeeBase's ends
    const to = { x: t.x, y: sampleHeight(match.level, t.x, t.z) + SIGHT_HEIGHT, z: t.z };
    return lineClear(match.level, { x: edge.x, y: from.y, z: edge.z }, to, match.wrecks, sightBoxes(match));
  };
  // The lock: checked every step (never stale), kept until the target is gone, out of range or out of sight.
  let best = b.lock == null ? null : match.tanks.find((t) => t.id === b.lock) ?? null;
  if (best && !valid(best)) best = null;
  if (!best) b.lock = null;
  if (b.reload > 1e-6 && !turret) return; // the HQ picks only when loaded (unchanged); a turret picks always, so its head follows
  if (!best) {
    let bestGap = Infinity;
    for (const t of match.tanks) {
      const gap = hqGap(b, t.x, t.z);
      if (gap < bestGap && valid(t)) { best = t; bestGap = gap; }
    }
    b.lock = best ? best.id : null;
  }
  if (!best) return;
  const left = turret ? turnTurret(b, Math.atan2(best.z - b.z, best.x - b.x), rule.turretRate) : 0;
  if (b.reload <= 1e-6 && left <= AIM_TOLERANCE) {
    const a = turret ? b.turret : Math.atan2(best.z - from.z, best.x - from.x); // the HQ's launcher snaps onto its target in the view
    fireShell(match, b, best, rule, { x: from.x + Math.cos(a) * rule.muzzleForward, y: from.y, z: from.z + Math.sin(a) * rule.muzzleForward }); // from the barrel tip, along the head
  }
}

/** One step: every live HQ, then every finished live turret (by id), reloads and fires (see the header). */
export function stepDefences(match) {
  for (const hq of match.hqs ?? []) if (hq.hp > 0) stepOne(match, hq, RULES.hq.defence, launcherPoint(match, hq), false);
  for (const s of turrets(match)) {
    const rule = RULES.structure[s.kind];
    stepOne(match, s, rule, { x: s.x, y: floorOf(match, s) + rule.muzzleHeight, z: s.z }, true);
  }
}
