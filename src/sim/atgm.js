// The Viper (issue #262; wiki Spec-2026-12-17-viper-and-kestrel-design): a cheap car that hunts heavy armour from an ambush with wire-guided
// missiles. Pure JavaScript (no DOM, no Three.js), part of the match's step, no randomness of its own. The numbers are RULES.atgm (rules.js).
//
// Set-up (stepAmbush, before the tanks drive, match.js): fields `deploy` (0 driving, 1 setting up, 2 set up, 3 folding) and `unfold` 0..1 on the
// tank, the same fields as the Scorpion's, so they ride on the tank tuple as they are (no change on the wire). A Viper that stands (no route,
// speed 0, not in a door) sets up by itself over `setupTime` s: the launcher rises (atgm_pose.js). A route folds it first over
// `foldTime` s (a half-done set-up folds back from where it got to) and it drives once folded; while its own missile is in the air the route waits
// (the wire would be cut). It never drives while not folded. There is no deploy button and no 'deploy' event: the launcher rises without a sound.
//
// Firing (combat.js stepCombat): only set up (deploy 2). By itself it aims only at heavy armour, then medium (nearest first within each); light
// units and buildings only on an attack order; it never chases by itself. Its shell is a missile: `wire` true, the low `arc` of its rule, and
// `missile` true for the view (fireShell, also on its 'shot' event). The tank keeps the missile's id in `wire` until it lands.
//
// Hidden (rules.js stealthOfUnit): set up, the enemy sees it within hiddenStealth of its vision only; a shot reveals it for revealTime s.
//
// Wire cut (cutWire, when the Viper is destroyed): its missile in the air misses. It turns down to the ground just ahead of where it is now: the shell
// record is changed in place (from: where it is, t0: now, to: the ground a little ahead, hit false, no arc), so every page draws it falling.

import { RULES } from './rules.js';
import { isAmbush } from './kinds.js';
import { SIM_DT } from './drive.js';
import { sampleHeight } from '../world/level.js';
import { shellAt } from './combat.js'; // combat.js imports from here too: safe, both are only used inside functions

const DROP = { ahead: 4, time: 0.4 }; // a cut missile: metres ahead it hits the ground, seconds it takes
const EPS = 1e-9;
const _p = {};

/** Whether the Viper `t` has a missile of its own in the air (its wire). */
export function wireLive(match, t) {
  if (t.wire === null || t.wire === undefined) return false;
  for (const s of match.shells) if (s.id === t.wire) return true;
  t.wire = null;
  return false;
}

function keepStill(t) {
  t.prevX = t.x; t.prevZ = t.z; t.prevHeading = t.heading; t.prevTurret = t.turret; t.speed = 0;
  return true;
}

/** Whether `t` stands where it may set up: no route, at rest, not in or out of a door. */
const mayStand = (t) => !t.path && t.speed === 0 && !(t.exit && !t.exit.arrived);

/**
 * One step of a Viper's set-up, before the tanks drive (match.js stepMatch). Returns true when it must not drive this step (it is not folded,
 * or its missile is still in the air); its prev pose is then kept current, as stepDrive would.
 */
export function stepAmbush(match, t) {
  const rule = RULES[t.kind];
  if (t.path && wireLive(match, t)) return keepStill(t); // the move waits for the missile (at most its flight)
  if (t.path && (t.deploy === 1 || t.deploy === 2)) t.deploy = 3;
  else if ((t.deploy === 0 || t.deploy === 3) && mayStand(t)) t.deploy = 1; // a fold not yet done sets up again from where it got to
  if (t.deploy === 1) {
    t.unfold = rule.setupTime > 0 ? Math.min(1, t.unfold + SIM_DT / rule.setupTime) : 1;
    if (t.unfold >= 1 - EPS) { t.unfold = 1; t.deploy = 2; }
  } else if (t.deploy === 3) {
    t.unfold = rule.foldTime > 0 ? Math.max(0, t.unfold - SIM_DT / rule.foldTime) : 0;
    if (t.unfold <= EPS) { t.unfold = 0; t.deploy = 0; return keepStill(t); } // folded: it drives from the next step
  }
  return t.deploy === 0 ? false : keepStill(t);
}

/** Whether a Viper still changes by itself (combat.js matchBusy): setting up or folding, about to set up, or a missile in the air. */
export function ambushBusy(match, t) {
  return t.deploy === 1 || t.deploy === 3 || (t.deploy === 0 && mayStand(t)) || wireLive(match, t);
}

/** Whether the Viper `t` may fire now: set up, and no missile of its own in the air. */
export const ambushReady = (match, t) => t.deploy === 2 && !wireLive(match, t);
/** Whether the launcher of the Viper `t` cannot fire yet: it reloads, or its missile is still on the wire. */
export const launcherBusy = (match, t) => t.reload > 1e-6 || wireLive(match, t);

/** The weight of armour class `a` in a Viper's own pick (lower first): heavy, then medium; 0 for any other (it does not pick it). */
export const AUTO_ARMOUR = Object.freeze({ heavy: 1, medium: 2 });

/** A shell just fired by Viper `t` becomes its missile. */
export function arm(t, shell) {
  shell.wire = true;
  t.wire = shell.id;
}

/** The Viper `t` is destroyed: its missile in the air misses (see the header). */
export function cutWire(match, t) {
  if (!isAmbush(t.kind) || !wireLive(match, t)) return;
  const s = match.shells.find((k) => k.id === t.wire), now = match.time + SIM_DT;
  const k = Math.min(1, Math.max(0, (now - s.t0) / s.flight));
  shellAt(s.from, s.to, s.arc ?? 0, k, _p);
  const dx = s.to.x - s.from.x, dz = s.to.z - s.from.z, d = Math.hypot(dx, dz) || 1;
  const x = _p.x + (dx / d) * DROP.ahead, z = _p.z + (dz / d) * DROP.ahead;
  s.from = { x: _p.x, y: _p.y, z: _p.z };
  s.to = { x, y: Math.max(0, sampleHeight(match.level, x, z)), z };
  s.t0 = now; s.flight = DROP.time; s.arc = 0; s.hit = false; s.cut = true;
  t.wire = null;
}
