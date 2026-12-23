// What goes on burning after an explosion (issues #355, #359): the ruin of an HQ, and the spot where a unit or another building stood. Tongues of flame under
// black smoke, pictures of the film like the explosion itself (blast_film.js BURN, SPOT), that grow weaker (combat_fx.js flameStrength) until the place only
// smoulders. No three.js.
//
//   const fires = createFires(pool, (f) => …);              // f, one of `list`: it went out; what smokes there from then on is the caller's
//   fires.light(x, y, z, size, { spot: true, wait: 1.2 });  // `spot`: not a ruin; `wait`: seconds until its flames show
//   fires.step(dt);                                         // every frame
//   fires.keep = true;                                      // behind the result (#454): what burns does not burn down; false: it does, as always
//
// A spot that burns has about ten pictures on screen all the time. So that a long fight does not fill the pool with them, at most FIRE_MAX spots burn at once: when
// the flames of one more show, the one that has burnt longest goes out, for good and at once. What it had on screen fades by itself, its flames in less than a
// second and its smoke in three. One that still waits has no pictures and puts nothing out.

import { FIRE_MAX, flameStrength } from './combat_fx.js';
import { BURN, SPOT, burnFilm } from './blast_film.js';

export const KEEP_AT = 6; // seconds: a fire that is kept stays as strong as it is then

const RUIN_PUFFS = [BURN.flame, BURN.smoke], SPOT_PUFFS = [SPOT.flame, SPOT.smoke];

export function createFires(pool, gone, rand = Math.random) {
  const list = []; // {x, y, z, size, spot, age: seconds it burns (below 0: it still waits), owed: [flames, smoke]}
  const putOut = (k) => gone(list.splice(k, 1)[0]);
  /** The spot that has burnt longest, when more than FIRE_MAX of them burn; else -1. */
  function tooMany() {
    let n = 0, oldest = -1;
    for (let k = 0; k < list.length; k++) if (list[k].spot && list[k].age >= 0) { n++; if (oldest < 0 || list[k].age > list[oldest].age) oldest = k; }
    return n > FIRE_MAX ? oldest : -1;
  }
  return {
    list, keep: false,
    /** Sets fire to the ruin or the ground at (x, y, z); a fire of size 1 is a unit's. */
    light(x, y, z, size, { spot = false, wait = 0 } = {}) { list.push({ x, y, z, size, spot, age: 0 - wait, owed: [1, 0.5] }); },
    step(dt) {
      if (!(dt > 0)) return;
      for (let k = 0; k < list.length; k++) list[k].age = this.keep ? Math.max(list[k].age, Math.min(KEEP_AT, list[k].age + dt)) : list[k].age + dt;
      for (let k = tooMany(); k >= 0; k = tooMany()) putOut(k);
      for (let k = list.length - 1; k >= 0; k--) {
        const f = list[k], puffs = f.spot ? SPOT_PUFFS : RUIN_PUFFS, strength = flameStrength(f.age);
        if (f.age < 0) continue;
        if (strength <= 0) { putOut(k); continue; }
        for (let j = 0; j < puffs.length; j++) for (f.owed[j] += dt / puffs[j].every; f.owed[j] >= 1; f.owed[j]--) burnFilm(pool, puffs[j], f.x, f.y, f.z, f.size, strength, rand);
      }
    },
    clear() { list.length = 0; },
  };
}
