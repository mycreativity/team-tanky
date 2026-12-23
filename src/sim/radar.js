// The Owl (issue #390; wiki Spec-2026-12-22-radar-design): a turning radar beam. Pure functions of the match's time, so the server, the
// drawing of the panel (src/render/radar_pose.js) and the small map all have the same beam and nothing about it goes over the wire.
//
// An angle is a heading as everywhere in the sim: 0 along +x, growing towards +z, so (cos a, sin a) in (x, z).

import { RULES } from './rules.js';
import { SIM_DT } from './drive.js';

const TAU = Math.PI * 2;
const EPS = 1e-9;

/** The direction the beam points in at match time `time` (s), one turn every `turn` seconds: radians in [0, 2 pi). */
export function beamAngle(time, turn) {
  const k = time / turn, a = (k - Math.floor(k)) * TAU;
  return a < TAU ? a : 0; // a hair below a whole turn may round up to one
}

/** The angle from the beam to a place `dx`, `dz` from the radar, in (-pi, pi]: above 0 the beam has still to reach it. */
function ahead(dx, dz, time, turn) {
  let d = Math.atan2(dz, dx) - beamAngle(time, turn);
  while (d > Math.PI) d -= TAU;
  while (d <= -Math.PI) d += TAU;
  return d;
}

/**
 * True when the beam passed `unit` {x, z, prevX, prevZ} in the step from `time - dt` to `time`, as seen from `radar` {x, z}. The end of one step
 * and the start of the next are the same moment and place, to the last bit (so the times are taken as whole steps), and the place itself counts
 * with the step that reaches it: no unit is counted twice or missed between two steps. The other half of the circle, where the angle wraps, is no pass.
 */
export function beamPassed(radar, unit, time, dt, turn) {
  const n = Math.round(time / dt);
  const before = ahead(unit.prevX - radar.x, unit.prevZ - radar.z, (n - 1) * dt, turn);
  const after = ahead(unit.x - radar.x, unit.z - radar.z, n * dt, turn);
  return before > 0 && after <= 0 && before < Math.PI / 2 && after > -Math.PI / 2;
}

// ---- The mast

/** Whether `t` stands: no route, at rest, not in or out of a door. */
const stands = (t) => !t.path && t.speed === 0 && !(t.exit && !t.exit.arrived);

function keepStill(t) {
  t.prevX = t.x; t.prevZ = t.z; t.prevHeading = t.heading; t.prevTurret = t.turret; t.speed = 0;
  return true;
}

/**
 * One step of an Owl's mast, before the tanks drive (match.js): `deploy` (0 down, 1 coming up, 2 up, 3 going down) and `unfold` 0..1, as a Condor's rail
 * (bomber.js stepRail), so they ride on the tank tuple as they are. Up by itself in openTime s where it stands, down in foldTime s before a route; true when it must not drive this step.
 */
export function stepMast(match, t) {
  const rule = RULES[t.kind];
  if (t.path && (t.deploy === 1 || t.deploy === 2)) t.deploy = 3;
  else if ((t.deploy === 0 || t.deploy === 3) && stands(t)) t.deploy = 1;
  if (t.deploy === 1) {
    t.unfold = rule.openTime > 0 ? Math.min(1, t.unfold + SIM_DT / rule.openTime) : 1;
    if (t.unfold >= 1 - EPS) { t.unfold = 1; t.deploy = 2; }
  } else if (t.deploy === 3) {
    t.unfold = rule.foldTime > 0 ? Math.max(0, t.unfold - SIM_DT / rule.foldTime) : 0;
    if (t.unfold <= EPS) { t.unfold = 0; t.deploy = 0; return keepStill(t); } // down: it drives from the next step
  }
  return t.deploy === 0 ? false : keepStill(t);
}

/** Whether an Owl still changes something by itself (combat.js matchBusy): its mast moves or is about to, or its beam turns with the match's time. */
export const radarBusy = (match, t) => t.deploy !== 0 || stands(t);
