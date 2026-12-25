// The Bear's roof gun (issue #433; wiki Spec-2026-12-23-bear-design): a small gun on the turret's roof that aims and fires by itself. Pure JavaScript, part of combat.js's step.
//
// It is a shooter of its own that rides on the tank, `t.roofGun` (made by drive.js createTank) {id, side, on, kind: 'roofGun', turret, prev, reload, burst, target, x, z, heading, speed, rank}: the tank's id, place, sight
// and rank, its own angle (`turret`, a compass angle as the tank's own; `prev` at the step before, for the page's drawing), reload, burst and target. `on` is the unit's kind. Its numbers
// are RULES.roofGun and its weapon kinds.js MOUNT_WEAPON, so combat.js's fireShell, hit chance, bursts and reload work on it as on any shooter.
//   - It always picks for itself, also while the tank has an attack order and while it drives: light armour first, then medium, then heavy, the nearest of each. It keeps its
//     target; a lighter one takes over only between two bursts. With one enemy in reach both guns fire at it.
//   - Never at buildings, drones or a flying unit. It never makes the tank drive or turn.
//   - Without a target it turns back with the turret.
// It draws from the match's rng after the large gun, in the tank's own turn, so a match without a Bear plays as before. Its shot event has `roof: true`.

import { RULES } from './rules.js';
import { armourOf } from './kinds.js';
import { SIM_DT, turnTurret } from './drive.js';
import { mayAim } from './air.js';
import { sampleHeight } from '../world/level.js';
import { endBurst, fireShell, rangeOver, sees, spotted } from './combat.js';

const AIM_TOLERANCE = 0.05; // rad, as combat.js
const EPS = 1e-6;
const SLACK = 1; // metres on a grid query
const CLASS = { light: 0, medium: 1, heavy: 2 };
const STEP = 1e4; // the weight of one armour class over any distance

/** 0 light, 1 medium, 2 heavy: the armour of unit `o`. */
export const roofClass = (o) => CLASS[armourOf(o.kind)] ?? 2;

/** Whether the roof gun of `t` still changes by itself (combat.js matchBusy): a burst under way, or not back in line with the turret. */
export const roofBusy = (t) => t.roofGun.burst !== null || t.roofGun.turret !== t.turret;

/** One step of the roof gun of live tank `t`, number `i` of `live`; `ground` their heights, `grid` them in a body grid. */
export function stepRoofGun(match, t, live, ground, i, grid) {
  const g = t.roofGun, rule = RULES.roofGun;
  g.x = t.x; g.z = t.z; g.heading = t.heading; g.speed = t.speed; g.rank = t.rank; g.prev = g.turret;
  g.reload = Math.max(0, g.reload - SIM_DT);
  let best = null, bw = Infinity, kept = null, kw = 0;
  const n = grid.query(t.x, t.z, rule.range * (1 + RULES.heightBonusMax) + SLACK), ids = grid.out;
  for (let k = 0; k < n; k++) {
    const j = ids[k], o = live[j];
    if (o.side === t.side || (o.exit && !o.exit.arrived) || !mayAim(t.kind, o)) continue;
    const d = Math.hypot(o.x - t.x, o.z - t.z);
    if (d > rangeOver(rule.range, ground[i] - ground[j]) || !sees(match, t, o) || !spotted(match, t, o)) continue;
    const w = roofClass(o) * STEP;
    if (o.id === g.target) { kept = o; kw = w; }
    if (w + d < bw) { best = o; bw = w + d; }
  }
  const aim = kept && (g.burst || bw >= kw) ? kept : best;
  g.target = aim ? aim.id : null;
  if (g.burst && aim?.id !== g.burst.target) endBurst(match, g, rule);
  const left = turnTurret(g, aim ? Math.atan2(aim.z - t.z, aim.x - t.x) : t.turret, rule.turretRate);
  if (aim && g.reload <= EPS && left <= AIM_TOLERANCE) {
    fireShell(match, g, aim, rule, roofMuzzle(match, t, rule));
    if (g.revealUntil > (t.revealUntil ?? -Infinity)) t.revealUntil = g.revealUntil; // its shot shows the tank (#501), never shorter than the large gun's did
  }
}

/** Where the roof gun's shells leave it: it stands beside the turret's pivot and turns about its own foot. */
function roofMuzzle(match, t, rule) {
  const h = t.heading, p = RULES[t.kind].muzzlePivot ?? 0, a = t.turret, b = t.roofGun.turret;
  return {
    x: t.x + Math.cos(h) * p + Math.cos(a) * rule.mountForward - Math.sin(a) * rule.mountSide + Math.cos(b) * rule.muzzleForward,
    y: sampleHeight(match.level, t.x, t.z) + rule.muzzleHeight,
    z: t.z + Math.sin(h) * p + Math.sin(a) * rule.mountForward + Math.cos(a) * rule.mountSide + Math.sin(b) * rule.muzzleForward,
  };
}
