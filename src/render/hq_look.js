// What moves on the HQ besides its launcher and doors (#241), pure: base_view.js draws it. Apart from the view so tests run without three.js,
// as workshop_look.js and power_look.js. The model's nodes (tools/blender/kit/power_buildings.py): `gantry`, the crane over the open yard, rolls
// along the building while a unit is built; `new_mule`, the bare frame of a Mule under it, stands there only while a Mule is built;
// `radar` turns on the tower all the time; `flag` sways (power_look.js flagSwing). A ruin shows none of the moving ones turning.

/** Where the gantry may go from its rest, metres along u (its legs stay between the yard's back wall and the gate), its speed and how long it waits at each end. */
export const GANTRY = { from: -1.4, to: 1.3, speed: 0.6, pause: 2.5 };
/** Radians a second the radar turns. */
export const RADAR_RATE = 0.9;

const ease = (x) => x * x * (3 - 2 * x);

/**
 * The gantry's offset along u after `seconds` of work: from its rest to the gate, to the back wall, and to its rest again, waiting at every stop.
 * Count the seconds only while the HQ builds: it stops where it is and goes on from there.
 */
export function gantryAt(seconds) {
  const stops = [0, GANTRY.to, GANTRY.from, 0];
  let round = 0;
  for (let i = 0; i < 3; i++) round += Math.abs(stops[i + 1] - stops[i]) / GANTRY.speed + GANTRY.pause;
  let t = ((seconds % round) + round) % round;
  for (let i = 0; i < 3; i++) {
    const go = Math.abs(stops[i + 1] - stops[i]) / GANTRY.speed;
    if (t < go) return stops[i] + (stops[i + 1] - stops[i]) * ease(t / go);
    t -= go;
    if (t < GANTRY.pause) return stops[i + 1];
    t -= GANTRY.pause;
  }
  return 0;
}

/** What the HQ shows for its build record `b` (match.build[side] or what the server sends of the own side's: {queue: [kind, ...]}; null: not known, as
 * the enemy's): `works`, the gantry rolls; `mule`, a Mule is on the stocks. */
export function hqLook(b, ruin = false) {
  const first = ruin ? null : b?.queue?.[0] ?? null;
  return { works: first !== null, mule: first === 'salvage' };
}
