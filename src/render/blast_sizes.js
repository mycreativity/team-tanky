// How big every explosion is (issue #359): one table, from a shell that hits armour up to an HQ, so that a blast is in proportion to what blows up. Plain data, no
// three.js. blast_film.js plays a size from the film (playBlast), combat_view.js says when; the sound goes by the same armour (audio/mix.js UNIT_BLAST).
//
// A size:
//   fire     metres across its fire at its largest (a disc of the same area)
//   seconds  until the last of its smoke is gone, and `thin`: how many of them the smoke takes to thin away
//   rate     how fast the film runs: a big fire is a slow one, that is what makes it big
//   films    which films it may be (blast_film.js FILMS), by chance, and `beside`: which ones only next to an explosion that shows the first already. The HQ's has the
//            largest pictures in the sheet, so from a heavy unit up it is that one, as sharp as the HQ's own; for the small ones the others are sharp enough
//   smoke    how dense its smoke is, 0..1
//   wave     metres its ring of dust and its light run out over the ground (0: none)
//   rank     what goes first when the pool is full: the lowest
//   throws   the small bits that fly out of it: [combat_fx.js BLASTS, how large], and `pieces`: how large the big ones are (blast_debris.js; 0: none)
//   smoulder how large the fire is that goes on where it stood (combat_view.js setFire; 0: none)

import { RANK } from './blast_film.js';
import { armourOf, weaponOf } from '../sim/kinds.js';
import { STRUCTURES } from '../sim/structures.js';

const VEHICLE = Object.freeze(['fuel', 'cook']), BIG = Object.freeze(['hq']);
const size = (o) => Object.freeze({ beside: [], smoke: 1, wave: 0, throws: null, pieces: 0, smoulder: 0, ...o });

/** Small to big, in this order (tests/blast_sizes.test.js). */
export const BLAST_SIZES = Object.freeze({
  hit: size({ fire: 2.4, seconds: 0.5, thin: 0.3, rate: 2.5, films: VEHICLE, smoke: 0.8, rank: 2, throws: ['hit', 1] }), // a plain shell on armour or on a wall
  burst: size({ fire: 4.2, seconds: 0.85, thin: 0.55, rate: 1.75, films: VEHICLE, smoke: 0.9, wave: 7, rank: 3, throws: ['burst', 1] }), // an explosive one
  light: size({ fire: 6.5, seconds: 1.5, thin: 0.95, rate: 1.4, films: VEHICLE, wave: 13, rank: 4, throws: ['wreck', 0.8], smoulder: 0.8 }),
  medium: size({ fire: 8.5, seconds: 1.9, thin: 1.2, rate: 1.2, films: VEHICLE, wave: 17, rank: 5, throws: ['wreck', 1], smoulder: 1 }),
  heavy: size({ fire: 11, seconds: 2.4, thin: 1.5, rate: 1.04, films: BIG, beside: VEHICLE, wave: 22, rank: 6, throws: ['wreck', 1.25], pieces: 0.8, smoulder: 1.2 }),
  turret: size({ fire: 13, seconds: 2.7, thin: 1.6, rate: 0.95, films: BIG, wave: 26, rank: 7, throws: ['wreck', 1.4], pieces: 1.1, smoulder: 1.2 }),
  building: size({ fire: 18, seconds: 3.4, thin: 1.9, rate: 0.8, films: BIG, wave: 34, rank: 8, throws: ['wreck', 1.8], pieces: 1.6, smoulder: 1.6 }), // an extension, a Plant
  hq: size({ fire: 23.8, seconds: 4.6, thin: 2.4, rate: 0.62, films: BIG, wave: 96, rank: RANK.top }), // its big blast: hq_climax.js has where and when, and how large the small ones are beside it; combat_view.js blast() what they throw
});

/** A shell in the ground: earth and dust, hardly any fire. `fire` stands for the metres across what it throws up, for a crater of CRATER_REF. */
export const GROUND_SIZE = size({ fire: 5, seconds: 1.5, thin: 0.8, rate: 1.5, films: ['earth'], rank: 2, throws: ['soil', 1] });
export const CRATER_REF = 1.6; // metres: the crater of a miss drawn at that size (between a Jackal's and a Bison's)
const EARTH_ROUND = 1.35; // the earth an explosive shell throws up reaches this many times as wide as its fire, or it would not be seen behind it

/** How much larger than `burst` an explosive shell bursts whose splash reaches `blast` metres: a Scorpion's (5 m) half as large again as a Viper's (none). */
export const burstScale = (blast = 0) => 0.75 + 0.08 * blast;
/** How much larger than GROUND_SIZE a shell in the ground throws up earth: by its crater of `crater` metres, and round its fire when it bursts there `burst` times as large (0: a plain shell). */
export const groundScale = (crater, burst = 0) => Math.max((crater / CRATER_REF) ** 0.6, (EARTH_ROUND * BLAST_SIZES.burst.fire * burst) / GROUND_SIZE.fire);

/** The size of the explosion of a unit or a building of `kind`: its name in BLAST_SIZES. */
export function sizeOf(kind) {
  const s = STRUCTURES[kind];
  if (kind === 'hq') return 'hq';
  if (s) return s.group === 'turret' ? 'turret' : 'building';
  const armour = armourOf(kind);
  return armour === 'building' ? 'medium' : armour; // a kind nobody knows: as a medium unit
}

const EXPLOSIVE = new Set(['he', 'howitzer', 'missile', 'drone']), EXPLOSIVE_FROM = 2; // metres of splash (rules.js): a Bison's reaches 1.5
/**
 * The size of a hit by a shell of a unit or building of `kind`, whose splash reaches `blast` metres: 'hit', 'burst', or null for a bullet, which only strikes
 * sparks. A Rhino's shell breaks a wall open, on armour it is a plain one. Of a shooter out of sight the page does not know the kind (any name that has no
 * weapon, ''): its shell bursts when it says that it reaches EXPLOSIVE_FROM metres, else it may be a bullet and strikes sparks too.
 */
export function hitSize(kind, blast = 0, onBuilding = false) {
  const weapon = weaponOf(kind);
  if (weapon === 'mg') return null;
  if (weapon === 'demo') return onBuilding ? 'burst' : 'hit';
  if (EXPLOSIVE.has(weapon) || blast >= EXPLOSIVE_FROM) return 'burst';
  return weapon ? 'hit' : null;
}
