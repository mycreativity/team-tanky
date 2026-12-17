// The Scorpion's aim mode on the page (story 01; owner, 9 December 2026: it fires only at ground its side sees right now, from minRange
// out to the whole island). Pure, so the sandbox (main.js) and the online game (online_game.js) say the same and tests can check it.
//   - aimRefusal: what the sim's orderFire would refuse for a tap at (x, z), from what the page itself knows (its own units, HQ and
//     buildings for the vision; the Scorpions' places): 'island' | 'fog' | 'range', or null. The online page checks before sending (the
//     server checks again and may still refuse, e.g. a vision edge a snapshot behind); a refusal tells nothing the player does not see.
//   - AIM_NOTES: the line the options bar shows for AIM_NOTE_S seconds after a refused tap (artilleryStatus's `note`).
//   - aimRings: where the min-range rings go while aiming (tank_view.js setAimRings): one per aimed Scorpion, radius minRange.
//   - createAimHexes: the targetable hexes while aiming (owner, 10 December 2026): the placement honeycomb (grid_overlay.js aim mode)
//     lights only the hexes whose centre its side sees right now and that lie beyond the minimum range of an aimed Scorpion; fogged
//     hexes and those inside the minimum stay unlit. One RGBA byte table over the island (alpha 255: lit), made once and refilled at
//     most every AIM_HEX_S seconds (vision changes while aiming); snap() turns a tap that falls in the fogged rim of a lit hex into
//     the hex centre, so a lit hex is always a target.

import { RULES } from '../sim/rules.js';
import { onIsland } from '../sim/artillery.js';
import { visibleTo } from '../sim/vision.js';
import { HEX_FLAT, hexSize, worldToHex } from '../world/hexgrid.js';

export const AIM_NOTE_S = 2.5; // seconds a refused tap's line stays
export const AIM_HEX_S = 0.25; // seconds between two refills of the targetable hexes while aiming (the fog's own rate is 4 Hz)
export const AIM_NOTES = {
  fog: 'Scout it first: fire only at ground you see',
  range: `Too close: ${RULES.artillery.minRange} m at least`,
  island: 'Outside the valley',
};

/**
 * Why a fire order at (x, z) for the Scorpions `aimed` ({x, z, kind}) would be refused, or null. `source` is match-like for vision.js
 * ({level, tanks, hqs, structures}: what the page knows; only `side`'s own viewers count). `seen`: the point is an enemy unit the server
 * sent (issue #160: it sees it now, also a Scorpion revealed by its volley in the fog), so only the range is checked.
 */
export function aimRefusal(source, side, aimed, x, z, seen = false) {
  if (!seen && !onIsland(source.level, x, z)) return 'island';
  if (!seen && !visibleTo(source, side, x, z)) return 'fog';
  const ok = aimed.some((t) => { const d = Math.hypot(x - t.x, z - t.z), r = RULES[t.kind] ?? RULES.artillery; return d >= r.minRange && d <= r.range; });
  return ok ? null : 'range';
}

/** The min-range rings while aiming: [{x, z, r}] into `out` (reused) for the units `aimed`. */
export function aimRings(aimed, out = []) {
  out.length = 0;
  for (const t of aimed) out.push({ x: t.x, z: t.z, r: (RULES[t.kind] ?? RULES.artillery).minRange });
  return out;
}

const SQRT3 = Math.sqrt(3);

/**
 * The targetable hexes of `level` while aiming (see the top). {q0, r0, nq, nr, bytes} is the table (nq x nr hexes from (q0, r0), row
 * by row in r, 4 bytes each: alpha 255 lit); fill(source, side, aimed, now) refills it (at most every AIM_HEX_S s unless `force`) and
 * returns true when it did; lit(x, z) and snap(x, z, out) read it. No allocation after creation.
 */
export function createAimHexes(level, flat = HEX_FLAT) {
  const x0 = level.minX ?? 0, z0 = level.minZ ?? 0, x1 = x0 + (level.width ?? 0), z1 = z0 + (level.depth ?? 0);
  const a = worldToHex(x0, z0, flat), b = worldToHex(x1, z0, flat), c = worldToHex(x0, z1, flat), d = worldToHex(x1, z1, flat);
  const q0 = Math.min(a.q, b.q, c.q, d.q) - 1, q1 = Math.max(a.q, b.q, c.q, d.q) + 1;
  const r0 = Math.min(a.r, b.r, c.r, d.r) - 1, r1 = Math.max(a.r, b.r, c.r, d.r) + 1;
  const nq = q1 - q0 + 1, nr = r1 - r0 + 1, size = hexSize(flat);
  const bytes = new Uint8Array(nq * nr * 4);
  let at = -Infinity;
  const cx = (q, r) => size * (SQRT3 * q + (SQRT3 / 2) * r), cz = (r) => size * 1.5 * r;
  const index = (x, z) => {
    const h = worldToHex(x, z, flat), i = h.q - q0, j = h.r - r0;
    return i < 0 || j < 0 || i >= nq || j >= nr ? -1 : j * nq + i;
  };
  return {
    q0, r0, nq, nr, bytes,
    fill(source, side, aimed, now, force = false) {
      if (!force && now - at < AIM_HEX_S) return false;
      at = now;
      for (let j = 0; j < nr; j++) {
        const r = r0 + j, z = cz(r);
        for (let i = 0; i < nq; i++) {
          const q = q0 + i, x = cx(q, r);
          let ok = onIsland(source.level, x, z);
          if (ok) {
            ok = false;
            for (let k = 0; k < aimed.length && !ok; k++) {
              const t = aimed[k], rule = RULES[t.kind] ?? RULES.artillery, dd = (x - t.x) ** 2 + (z - t.z) ** 2;
              ok = dd >= rule.minRange * rule.minRange && dd <= rule.range * rule.range;
            }
            ok = ok && visibleTo(source, side, x, z);
          }
          bytes[(j * nq + i) * 4 + 3] = ok ? 255 : 0;
        }
      }
      return true;
    },
    /** Clears the table (aiming ended); the next fill runs at once. */
    clear() { bytes.fill(0); at = -Infinity; },
    /** Whether the hex holding (x, z) is lit. */
    lit(x, z) { const k = index(x, z); return k >= 0 && bytes[k * 4 + 3] === 255; },
    /** The centre of the lit hex holding (x, z) into `out` ({x, z}) and true; false when that hex is not lit. */
    snap(x, z, out) {
      const k = index(x, z);
      if (k < 0 || bytes[k * 4 + 3] !== 255) return false;
      const q = q0 + (k % nq), r = r0 + Math.floor(k / nq);
      out.x = cx(q, r); out.z = cz(r);
      return true;
    },
  };
}
