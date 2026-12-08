// The HQ's rocket turret, "Hornet" (owner, 6 December 2026; 7 December: 20 damage, rockets fly an arc, see RULES.hq.defence.arc and combat.js shellAt).
// Pure JavaScript. Each live HQ fires at the nearest live enemy tank (any kind) whose distance to
// its footprint (hqGap) is at most RULES.hq.defence.range and that the launcher sees: the line of
// sight runs from the footprint's edge towards the target (baseAimPoint, so its own box does not
// block it) at the launcher's height, RULES.hq.defence.muzzleHeight above the floor (the highest ground
// under the footprint, as the base view stands it), to SIGHT_HEIGHT above the target's ground
// (sight.js lineClear; wrecks and placed buildings block). It fires at most every `reload` seconds, through the normal
// shell flow (combat.js fireShell: hit chance by distance, cover and dodge from match.rng, 10 %
// floor), with the shooter id = the HQ's (negative) id, so the stats count its shots, hits and
// kills for its side. Never after the HQ's hp reached 0. The launcher sits MOUNT metres from the
// HQ's centre (u along its heading, v across), on the command block's roof
// (tools/blender/kit/base_hq.py LAUNCHER).

import { baseGroundRange, sampleHeight } from '../world/level.js';
import { fireShell } from './combat.js';
import { SIM_DT } from './drive.js';
import { hqGap } from './hq.js';
import { RULES } from './rules.js';
import { SIGHT_HEIGHT, baseAimPoint, lineClear } from './sight.js';
import { sightBoxes } from './structures.js';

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

/** True when a live HQ has a live enemy tank within its range (a cheap test for matchBusy). */
export function hqEnemyInRange(match) {
  for (const hq of match.hqs ?? []) {
    if (hq.hp <= 0) continue;
    for (const t of match.tanks) if (t.hp > 0 && t.side !== hq.side && !(t.exit && !t.exit.arrived) && hqGap(hq, t.x, t.z) <= RULES.hq.defence.range) return true;
  }
  return false;
}

/** One step: every live HQ reloads and, when loaded, fires at its locked target, else the nearest enemy it sees in range (which it then locks). */
export function stepHqDefence(match) {
  const rule = RULES.hq.defence;
  for (const hq of match.hqs ?? []) {
    if (hq.hp <= 0) continue;
    hq.reload = Math.max(0, (hq.reload ?? 0) - SIM_DT);
    const from = launcherPoint(match, hq);
    const gapOf = (t) => hqGap(hq, t.x, t.z);
    // A valid target: live enemy, out of the bay, in range, line clear.
    const valid = (t) => {
      if (t.hp <= 0 || t.side === hq.side || (t.exit && !t.exit.arrived) || gapOf(t) > rule.range) return false;
      const edge = baseAimPoint(hq, t.x, t.z); // the line starts just outside the HQ's own box, as canSeeBase's ends
      const to = { x: t.x, y: sampleHeight(match.level, t.x, t.z) + SIGHT_HEIGHT, z: t.z };
      return lineClear(match.level, { x: edge.x, y: from.y, z: edge.z }, to, match.wrecks, sightBoxes(match));
    };
    // The lock: checked every step (never stale), kept until the target is gone, out of range or out of sight.
    let best = hq.lock == null ? null : match.tanks.find((t) => t.id === hq.lock) ?? null;
    if (best && !valid(best)) best = null;
    if (!best) hq.lock = null;
    if (hq.reload > 1e-6) continue;
    if (!best) {
      let bestGap = Infinity;
      for (const t of match.tanks) {
        const gap = gapOf(t);
        if (gap < bestGap && valid(t)) { best = t; bestGap = gap; }
      }
      hq.lock = best ? best.id : null;
    }
    if (best) fireShell(match, hq, best, { ...rule, muzzleForward: 0 }, from);
  }
}
