// The Armadillo (issue #431; wiki Spec-2026-12-23-armadillo-design): a light tracked unit that digs itself in where it stands. Pure JavaScript (no DOM, no
// Three.js), part of the match's step, no randomness. The numbers are RULES.picket (rules.js).
//
// Digging (stepDig, before the tanks drive, match.js): fields `deploy` (0 driving, 1 digging in, 2 dug in, 3 coming out) and `unfold` 0..1 on the tank, the same
// fields as the Viper's (atgm.js), so they ride on the tank tuple as they are. An Armadillo that stands (no route, speed 0, not in a door) digs in by itself over
// `digTime` s. A route brings it out first over `outTime` s (half a hole: from where it got to) and then it drives. There is no button and no order for it.
//
// Firing (combat.js stepCombat): only dug in (deploy 2). By itself it never drives after an enemy (kinds.js `holds`); an order on a target out of reach brings it out.
//
// The hole (dugShare): completely dug in, what flies straight does `dugShare` of its damage: cannons, machine guns, the Badger, the Fox's rockets, a Viper's missile, a
// Gecko's beam, and their splash. What comes from above does all of it: every shell with an arc (Beetle, Heron, Scorpion, Hornet, the HQ's launcher), a
// Kestrel's drone, the bombs of the Condor and the Vulture. Its protection ends the moment it starts to come out.

import { RULES } from './rules.js';
import { digs } from './kinds.js';
import { SIM_DT } from './drive.js';

const EPS = 1e-9;

/** Whether shell `s` comes down from above: an arc (a Viper's missile keeps its low one and counts as straight) or a drone's dive. */
export const fromAbove = (s) => s.weapon === 'drone' || (s.weapon !== 'missile' && s.arc > 0);

/** The share of a hit or a splash that unit `t` takes: RULES dugShare when it is dug in and the hit came straight (`above` false), else 1. */
export const dugShare = (t, above) => (!above && t.deploy === 2 && digs(t.kind) ? RULES[t.kind].dugShare : 1);

function keepStill(t) {
  t.prevX = t.x; t.prevZ = t.z; t.prevHeading = t.heading; t.prevTurret = t.turret; t.speed = 0;
  return true;
}

/** Whether `t` stands where it may dig: no route, at rest, not in or out of a door. */
const mayStand = (t) => !t.path && t.speed === 0 && !(t.exit && !t.exit.arrived);

/** One step of the digging, before the tanks drive (match.js stepMatch). Returns true when it must not drive this step; its prev pose is then kept current, as stepDrive would. */
export function stepDig(t) {
  const rule = RULES[t.kind];
  if (t.path && (t.deploy === 1 || t.deploy === 2)) t.deploy = 3;
  else if ((t.deploy === 0 || t.deploy === 3) && mayStand(t)) t.deploy = 1; // half out of its hole and stopped: it digs on from where it got to
  if (t.deploy === 1) {
    t.unfold = rule.digTime > 0 ? Math.min(1, t.unfold + SIM_DT / rule.digTime) : 1;
    if (t.unfold >= 1 - EPS) { t.unfold = 1; t.deploy = 2; }
  } else if (t.deploy === 3) {
    t.unfold = rule.outTime > 0 ? Math.max(0, t.unfold - SIM_DT / rule.outTime) : 0;
    if (t.unfold <= EPS) { t.unfold = 0; t.deploy = 0; return keepStill(t); } // out: it drives from the next step
  }
  return t.deploy === 0 ? false : keepStill(t);
}

/** Whether an Armadillo still changes by itself (combat.js matchBusy): digging in, coming out, or about to dig. */
export const digBusy = (t) => t.deploy === 1 || t.deploy === 3 || (t.deploy === 0 && mayStand(t));
