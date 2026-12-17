// Which units the hangar shows (#272; provisional until #274 decides it on J03): the one on the turntable and the four bays. Pure.
//   table    the unit that was last on the turntable when it is in the loadout, else the loadout's first
//   parked   bays 1 to 4, back to front: the Mule always comes along (it builds the base), bay 1 is behind the turntable
// The design's own arrangements (J03a, J03b) come from debug/states.js.

import { isKind } from '../../sim/kinds.js';

const LAST = 'tanky.hangar.unit';
const MULE = 'salvage';

export function hangarUnits(loadout, last = null) {
  const own = (loadout ?? []).filter(isKind);
  const table = own.includes(last) ? last : own[0] ?? 'light';
  const rest = own.filter((k) => k !== table && k !== MULE);
  const parked = rest.length >= 3 ? [rest[0], MULE, rest[1], rest[2]] : [MULE, ...rest].slice(0, 4);
  return { table, parked };
}

export function readLast() { try { return localStorage.getItem(LAST); } catch { return null; } }
export function writeLast(kind) { try { localStorage.setItem(LAST, kind); } catch { /* no storage */ } }

/**
 * A made-up state's stage (debug/states.js `stage`): {show, by, frame, angle, turret, parked, look: {sticker, camo}, at}. `at`: the
 * clock of the drive-in or the lift stands still that many ms after it started. Resolves when the unit is there.
 */
// a picture's unit in its finest model: wait (at most 3 s) for a lod0 that is on its way
async function finest(stage) {
  for (let t = 0; t < 60 && stage.debug?.current && stage.debug.current.lod !== 0; t++) await new Promise((r) => setTimeout(r, 50));
}

export async function applyMadeStage(stage, s) {
  if (s.frame) stage.frame(s.frame, { now: true });
  if (s.look) stage.setLook(s.look);
  if (s.parked) await stage.setParked(s.parked);
  if (s.from) { await stage.show(s.from, { by: 'stand' }); await finest(stage); }
  const shown = stage.show(s.show, { by: s.by ?? 'stand' });
  if (s.at !== undefined) { await new Promise((r) => setTimeout(r, 30)); stage.hold?.(s.at); await new Promise((r) => setTimeout(r, 400)); return 'held'; }
  const how = await shown;
  if (s.angle !== undefined) stage.setAngle(s.angle);
  return how;
}
