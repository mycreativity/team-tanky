// The earth an Armadillo throws up while it digs itself in or drives out of its hole (#431; the pose is picket_pose.js): dust and a few clods round the hull.
// Only for a unit the page shows moving earth (`deploy` 1 or 3) and only on the screen; from the pools that are there, so it adds no draw call.

import { digs } from '../sim/kinds.js';
import { spawn } from './combat_fx.js';

export const DIG = Object.freeze({ dust: 5, clods: 5, ring: [1.1, 1.9], throwUp: [1.6, 3], out: 1.1, size: 0.55 }); // `dust`, `clods`: a second at the preset's scale 1; ring: metres off the middle; m/s up and out

/** @param {{fx: object, groundAt: (x: number, z: number) => number, rand?: () => number}} opts */
export function createDigFx({ fx, groundAt, rand = Math.random }) {
  const lerp = (r) => r[0] + (r[1] - r[0]) * rand();
  /** One of `kind` beside `u`: in front of the blade as often as at the sides. */
  function throwOne(kind, u, up, size) {
    const a = 2 * Math.PI * rand(), r = lerp(DIG.ring), x = u.x + Math.cos(a) * r * 1.3, z = u.z + Math.sin(a) * r, y = groundAt(x, z);
    spawn(fx, kind, x, y + 0.2, z, Math.cos(a) * DIG.out, up, Math.sin(a) * DIG.out, y, rand, size * fx.thinSize);
  }
  const moves = (u) => digs(u.kind) && u.hp > 0 && !u.ghost && (u.deploy === 1 || u.deploy === 3);
  return {
    /** Whether one of `units` moves earth now. */
    busy(units) {
      if (units) for (const u of units) if (moves(u)) return true;
      return false;
    },
    /** One frame of `dt` s: `units` as the side sees them, `inView(x, y, z)` whether a place is on the screen. */
    update(units, dt, inView = () => true) {
      if (!(dt > 0) || !units) return;
      const k = dt * fx.scale * fx.thin;
      for (const u of units) {
        if (!moves(u) || !inView(u.x, groundAt(u.x, u.z), u.z)) continue;
        if (rand() < DIG.dust * k) throwOne('dust', u, 0.5, DIG.size);
        if (rand() < DIG.clods * k) throwOne('dirt', u, lerp(DIG.throwUp), 0.8);
      }
    },
  };
}
