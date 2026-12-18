// The sound board's pure part (the old ?sounds board, retired in t42 for the admin Sounds section; Node tests in
// tests/audio_board.test.js):
// - volley(seed): ten seconds of a firefight as match events (src/sim/combat.js shapes), in
//   steps by time, for a camera on (0, 0) showing VOLLEY_VIEW metres. Two sides of light and
//   heavy tanks trade fire in view, one more tank fires from just off the right edge and a
//   second fight runs far off to the right, so placement and distance are heard too. Each shot
//   lands after its flight time as a hit or a miss (on land with its crater, or in the water);
//   one tank is destroyed at KILL.t and a shell already on its way lands where it died (a hit without damage, as the sim's).
// - manifestLines(board, picks): the manifest lines of the picked candidates (candidates.json
//   `board`), to paste into the manifest.

import { hash2 } from '../sim/rng.js';
import { RULES } from '../sim/rules.js';

export const VOLLEY_VIEW = 60; // metres: a close-up, so sounds in view play at full level (mix.js place)
const SECONDS = 10;
const shellSpeed = () => RULES.light.shellSpeed; // m/s, both guns
const MUZZLE_Y = 2, HIT_Y = 1.5;
const HIT_CHANCE = 0.4, WATER_CHANCE = 0.25;
const TANKS = [
  { id: 1, side: 0, kind: 'light', x: -24, z: -8 },
  { id: 2, side: 0, kind: 'light', x: -20, z: 10 },
  { id: 3, side: 0, kind: 'heavy', x: -27, z: 2 },
  { id: 4, side: 1, kind: 'light', x: 22, z: -6 },
  { id: 5, side: 1, kind: 'heavy', x: 26, z: 8 },
  { id: 6, side: 1, kind: 'light', x: 48, z: 16 }, // just off the right edge
  { id: 7, side: 0, kind: 'heavy', x: 210, z: -30 }, // a fight far off
  { id: 8, side: 1, kind: 'light', x: 250, z: -10 },
];
const FOES = { 1: [4, 5, 6], 2: [4, 5, 6], 3: [4, 5, 6], 4: [1, 2, 3], 5: [1, 2, 3], 6: [1, 2, 3], 7: [8], 8: [7] };
const KILL = { t: 5.4, by: 3, target: 4 }; // a heavy shell lands on tank 4 at t ...
const LATE_HIT = { t: 5.9, by: 1 }; // ... and a light one already on its way lands where it died
const WATER_MISS = { t: 2.2, by: 2, target: 5 }; // one miss in the water at least
const tank = (id) => TANKS.find((t) => t.id === id);

/** {steps: [{t, events}], kindOf(id)} for `seed`. */
export function volley(seed) {
  const steps = [];
  let n = 0; // hash index
  const rnd = () => hash2(seed, n++, 7);
  const fire = (t, from, to, outcome) => {
    const flight = Math.hypot(to.x - from.x, to.z - from.z) / shellSpeed();
    steps.push({ t: t - flight, events: [{ type: 'shot', id: from.id, target: to.id, x: from.x, y: MUZZLE_Y, z: from.z, to: { x: to.x, y: HIT_Y, z: to.z }, flight }] });
    steps.push({ t, events: outcome(to) });
  };
  const hit = (to, damage) => ({ type: 'hit', id: to.id, x: to.x, y: HIT_Y, z: to.z, damage, hp: damage > 0 ? 50 : 0 });
  const miss = (from, to, water) => {
    const a = rnd() * 2 * Math.PI, d = 3 + 5 * rnd();
    const x = to.x + d * Math.cos(a), z = to.z + d * Math.sin(a);
    if (water) return [{ type: 'miss', x, y: 0, z, water: true }];
    return [{ type: 'miss', x, y: 0, z, water: false }, { type: 'crater', x, z, r: RULES[from.kind].crater }];
  };

  // the scripted moments
  const killer = tank(KILL.by), victim = tank(KILL.target);
  fire(KILL.t, killer, victim, (to) => [hit(to, RULES[killer.kind].damage), { type: 'destroyed', id: to.id, side: to.side, kind: to.kind, x: to.x, z: to.z, heading: 0, by: killer.id }]);
  fire(LATE_HIT.t, tank(LATE_HIT.by), victim, (to) => [hit(to, 0)]);
  fire(WATER_MISS.t, tank(WATER_MISS.by), tank(WATER_MISS.target), (to) => miss(tank(WATER_MISS.by), to, true));

  // every tank fires on its reload, from a random first moment, at a random foe
  for (const from of TANKS) {
    const reload = RULES[from.kind].reload;
    for (let t = rnd() * reload; t < SECONDS - 0.6; t += reload * (0.9 + 0.3 * rnd())) {
      if (from.id === KILL.target && t >= KILL.t) break; // a dead tank does not shoot
      const foes = FOES[from.id];
      const to = tank(foes[Math.floor(rnd() * foes.length)]);
      const flight = Math.hypot(to.x - from.x, to.z - from.z) / shellSpeed();
      if (to.id === KILL.target && t + flight >= KILL.t - 0.3) continue; // after the kill only the scripted late hit
      const r = rnd();
      fire(t + flight, from, to, (target) => (r < HIT_CHANCE ? [hit(target, RULES[from.kind].damage)] : miss(from, target, rnd() < WATER_CHANCE)));
    }
  }
  const kept = steps.filter((s) => s.t >= 0 && s.t <= SECONDS);
  kept.sort((a, b) => a.t - b.t);
  return { steps: kept, kindOf: (id) => tank(id)?.kind ?? 'light' };
}

/** The manifest line of each sound's picked candidate (`picks[sound]`, else the board's pick), one per line. */
export function manifestLines(board, picks) {
  return board.map((b) => {
    const key = picks[b.sound] ?? b.pick;
    const c = b.candidates.find((x) => x.key === key) ?? b.candidates.find((x) => x.key === b.pick);
    return JSON.stringify(c.line);
  }).join(',\n');
}
