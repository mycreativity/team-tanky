// How a Gecko's beam looks (issue #349; wiki Spec-2026-12-22-gecko-design): pure, no Three.js. combat_view.js draws it with the shells' lines, tank_view.js the
// glow of the wings (its shader, _part 8).
//   beamLook(power)   the line's colour (sRGB 0..1), half width in CSS px and opacity: dark red and faint at 0, nearly white at 1
//   beamsInto(...)    the beams of the units a page shows, from the lens to where they strike

import { RULES } from '../sim/rules.js';
import { baseAimPoint } from '../sim/sight.js';
import { isBeam } from '../sim/kinds.js';

const STOPS = [[0, [0.55, 0.05, 0.03]], [0.45, [1, 0.24, 0.08]], [0.8, [1, 0.62, 0.36]], [1, [1, 0.93, 0.84]]]; // sRGB by power
const HALF_PX = [0.9, 1.9], ALPHA = [0.55, 1]; // the core's, cold and hot
export const HALO = { px: 3.2, alpha: 0.34 }; // the soft line round it: times the core's width, its share of the opacity
const HIT_Y = 1.1, HIT_IN = 0.55; // metres up the hull it strikes; the share of the body radius before its middle

/** The core's look at `power` 0..1, written into `out` {r, g, b, halfPx, alpha}. */
export function beamLook(power, out = {}) {
  const p = Math.min(1, Math.max(0, power));
  let i = 1;
  while (i < STOPS.length - 1 && p > STOPS[i][0]) i++;
  const [a, ca] = STOPS[i - 1], [b, cb] = STOPS[i], k = (p - a) / (b - a);
  out.r = ca[0] + (cb[0] - ca[0]) * k; out.g = ca[1] + (cb[1] - ca[1]) * k; out.b = ca[2] + (cb[2] - ca[2]) * k;
  out.halfPx = HALF_PX[0] + (HALF_PX[1] - HALF_PX[0]) * p;
  out.alpha = ALPHA[0] + (ALPHA[1] - ALPHA[0]) * p;
  return out;
}

const byId = (list, id) => { for (let i = 0; i < list.length; i++) if (list[i].id === id) return list[i]; return null; };

/**
 * The beams to draw into the list `out` (its objects are reused): one per live Gecko of `units` that fires at something the page shows (a unit
 * or a building of `structures`, or one of the `drones` in the air), or that is overheated (`power` -1: only its steam): {id, x, y, z, tx, ty, tz, power, hot}. `groundAt(x, z)`.
 */
export function beamsInto(units, structures, groundAt, out, drones = null) {
  let n = 0;
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (!isBeam(u.kind) || !(u.hp > 0) || u.memory || (!u.beam && !u.hot)) continue;
    const drone = u.beam && drones ? byId(drones, u.beam.target) : null;
    const t = drone ?? (u.beam ? byId(units, u.beam.target) ?? byId(structures ?? [], u.beam.target) : null);
    if (!t && !u.hot) continue;
    const rule = RULES[u.kind], b = out[n] ??= {};
    b.id = u.id; b.hot = u.hot === true; b.power = t ? u.beam.power : -1;
    b.x = u.x + Math.cos(u.turret) * rule.muzzleForward; b.z = u.z + Math.sin(u.turret) * rule.muzzleForward; b.y = groundAt(u.x, u.z) + rule.muzzleHeight;
    b.wx = u.x; b.wz = u.z; // between the wings, where the steam comes from
    if (drone) { b.tx = t.x; b.ty = t.y; b.tz = t.z; } else if (t) {
      const r = RULES[t.kind]?.bodyRadius, p = r ? t : baseAimPoint(t, u.x, u.z), dx = b.x - p.x, dz = b.z - p.z, d = Math.hypot(dx, dz) || 1, back = r ? Math.min(d, r * HIT_IN) : 0;
      b.tx = p.x + dx / d * back; b.tz = p.z + dz / d * back; b.ty = groundAt(p.x, p.z) + HIT_Y;
    }
    n++;
  }
  out.length = n;
  return out;
}
