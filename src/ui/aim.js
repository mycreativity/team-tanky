// The Scorpion's aim mode on the page (story 01; owner, 9 December 2026: it fires only at ground its side sees right now, from minRange
// out to the whole island). Pure, so the sandbox (main.js) and the online game (online_game.js) say the same and tests can check it.
//   - aimRefusal: what the sim's orderFire would refuse for a tap at (x, z), from what the page itself knows (its own units, HQ and
//     buildings for the vision; the Scorpions' places): 'island' | 'fog' | 'range', or null. The online page checks before sending (the
//     server checks again and may still refuse, e.g. a vision edge a snapshot behind); a refusal tells nothing the player does not see.
//   - AIM_NOTES: the line the options bar shows for AIM_NOTE_S seconds after a refused tap (artilleryStatus's `note`).
//   - aimRings: where the min-range rings go while aiming (tank_view.js setAimRings): one per aimed Scorpion, radius minRange.
// While aiming, the fogged ground is hatched (stage.js uFogAim, set by the page): not a target.

import { RULES } from '../sim/rules.js';
import { onIsland } from '../sim/artillery.js';
import { visibleTo } from '../sim/vision.js';

export const AIM_NOTE_S = 2.5; // seconds a refused tap's line stays
export const AIM_NOTES = {
  fog: 'Scout it first: fire only at ground you see',
  range: `Too close: ${RULES.artillery.minRange} m at least`,
  island: 'Off the island',
};

/**
 * Why a fire order at (x, z) for the Scorpions `aimed` ({x, z, kind}) would be refused, or null. `source` is match-like for vision.js
 * ({level, tanks, hqs, structures}: what the page knows; only `side`'s own viewers count).
 */
export function aimRefusal(source, side, aimed, x, z) {
  if (!onIsland(source.level, x, z)) return 'island';
  if (!visibleTo(source, side, x, z)) return 'fog';
  const ok = aimed.some((t) => { const d = Math.hypot(x - t.x, z - t.z), r = RULES[t.kind] ?? RULES.artillery; return d >= r.minRange && d <= r.range; });
  return ok ? null : 'range';
}

/** The min-range rings while aiming: [{x, z, r}] into `out` (reused) for the units `aimed`. */
export function aimRings(aimed, out = []) {
  out.length = 0;
  for (const t of aimed) out.push({ x: t.x, z: t.z, r: (RULES[t.kind] ?? RULES.artillery).minRange });
  return out;
}
