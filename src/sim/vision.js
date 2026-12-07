// Fog of war (t37): what a side can see. Pure JavaScript, no DOM.
//
// A side sees the union of circles round its own live tanks (RULES.vision[kind] metres) and its
// HQ (RULES.vision.base). shortcut: radius only, no terrain or prop occlusion (cliffs do not hide
// anything), upgrade to sight.js lines per tank when the fog should respect the island's shape.
//
// visibleTo(match, side, x, z)       is the point in the side's vision? side null: always (spectator)
// seesTank(match, side, tank)        an own tank always, an enemy only when visibleTo
// eventVisibleTo / maskEvent         which events a side is told of, and what a told event still hides
// buildVisionGrid(match, side, out)  fills `out` ({cell, nx, nz, minX, minZ, data: Uint8Array})
//                                    with 255 inside the union and 0 outside, one value per cell
//                                    centre (VISION_CELL metres): the view turns it into a texture.
//                                    `edge` > 0 (metres) softens each circle's rim into a ramp
//                                    centred on its radius (127 at the radius itself).
//                                    Allocation-free when `out` is reused (createVisionGrid).
//
// Design decision (owner's default): being shot at reveals the shooter. A 'shot' is sent when either end
// is in vision, so a hidden enemy that fires on a tank we see shows its muzzle flash and the shell's
// origin (position only). maskEvent drops the hidden shooter's tank id from that 'shot' (an HQ launcher
// is public), and the killer's `by` from a 'destroyed' when the killer is hidden. A 'towed' event always
// passes (the wreck position is public); 'salvaged' stays hidden; 'wreckMoved' follows the wreck's own spot.

import { RULES } from './rules.js';

export const VISION_CELL = 4; // metres per grid cell

const radiusOf = (t) => RULES.vision[t.kind] ?? RULES.vision.light;

/** The circles {x, z, r} of `side`: its live tanks, then its HQ. Calls `f(x, z, r)` for each. */
function eachSource(match, side, f) {
  for (const t of match.tanks) if (t.side === side && t.hp > 0) f(t.x, t.z, radiusOf(t));
  const hq = match.hqs?.[side];
  if (hq && hq.hp > 0) f(hq.x, hq.z, RULES.vision.base);
}

export function visibleTo(match, side, x, z) {
  if (side !== 0 && side !== 1) return true;
  for (const t of match.tanks) {
    if (t.side !== side || t.hp <= 0) continue;
    const r = radiusOf(t);
    if ((t.x - x) ** 2 + (t.z - z) ** 2 <= r * r) return true;
  }
  const hq = match.hqs?.[side];
  if (hq && hq.hp > 0) {
    const r = RULES.vision.base;
    if ((hq.x - x) ** 2 + (hq.z - z) ** 2 <= r * r) return true;
  }
  return false;
}

export function seesTank(match, side, tank) {
  return side !== 0 && side !== 1 || tank.side === side || visibleTo(match, side, tank.x, tank.z);
}

/** A grid for the level of `match`, ready for buildVisionGrid. */
export function createVisionGrid(level) {
  const nx = Math.ceil(level.width / VISION_CELL), nz = Math.ceil(level.depth / VISION_CELL);
  return { cell: VISION_CELL, nx, nz, minX: level.minX, minZ: level.minZ, data: new Uint8Array(nx * nz) };
}

export function buildVisionGrid(match, side, out, edge = 0) {
  const { cell, nx, nz, minX, minZ, data } = out;
  if (side !== 0 && side !== 1) { data.fill(255); return out; }
  data.fill(0);
  eachSource(match, side, (sx, sz, r) => {
    const reach = r + edge / 2;
    const i0 = Math.max(0, Math.floor((sx - reach - minX) / cell)), i1 = Math.min(nx - 1, Math.floor((sx + reach - minX) / cell));
    const j0 = Math.max(0, Math.floor((sz - reach - minZ) / cell)), j1 = Math.min(nz - 1, Math.floor((sz + reach - minZ) / cell));
    for (let j = j0; j <= j1; j++) {
      const dz = minZ + (j + 0.5) * cell - sz;
      for (let i = i0; i <= i1; i++) {
        const dx = minX + (i + 0.5) * cell - sx;
        const d2 = dx * dx + dz * dz;
        const v = edge > 0 ? Math.max(0, Math.min(1, (r - Math.sqrt(d2)) / edge + 0.5)) * 255 : d2 <= r * r ? 255 : 0;
        if (v > data[j * nx + i]) data[j * nx + i] = v;
      }
    }
  });
  return out;
}

/**
 * Whether `side` may be told of event `e` (match.events, see protocol.js): events that show where
 * an enemy tank is (shots, hits, misses, tank-bound events) only when that spot is in vision, either
 * end of a shot counting (the muzzle flash, or the shell that lands on something the side sees).
 * Static things (craters, soot, wrecks, the end) always pass. Side null: everything.
 */
export function eventVisibleTo(match, side, e) {
  if (side !== 0 && side !== 1) return true;
  switch (e.type) {
    case 'shot': return visibleTo(match, side, e.x, e.z) || (e.to ? visibleTo(match, side, e.to.x, e.to.z) : false);
    case 'hit': case 'miss': case 'wreckMoved': return visibleTo(match, side, e.x, e.z);
    case 'halted': case 'salvaged': case 'built': {
      if (e.side === side) return true;
      const t = match.tanks.find((k) => k.id === e.id);
      return t ? visibleTo(match, side, t.x, t.z) : e.side === undefined; // a tank gone since: unknown, hide it unless sideless
    }
    default: return true; // destroyed (leaves a wreck, static), dropped, crater, soot, queued, ended
  }
}

/** Is the tank `id` (not an HQ) one `side` cannot see? Unknown ids count as hidden. */
function hiddenTank(match, side, id) {
  const t = match.tanks.find((k) => k.id === id);
  return !t || !seesTank(match, side, t);
}

/** `e` as `side` may read it: the same event, or a copy without a hidden shooter's or killer's tank id. */
export function maskEvent(match, side, e) {
  if (side !== 0 && side !== 1) return e;
  if (e.type === 'shot' && e.id >= 0 && !visibleTo(match, side, e.x, e.z) && hiddenTank(match, side, e.id)) { const { id, ...rest } = e; return rest; }
  if (e.type === 'destroyed' && e.by >= 0 && hiddenTank(match, side, e.by)) { const { by, ...rest } = e; return rest; }
  return e;
}
