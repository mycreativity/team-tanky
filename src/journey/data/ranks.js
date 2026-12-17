// The ten ranks' names and pictures (#267). Fixed; the points and what a rank gives come from the server's catalog.
// The figure and the portrait follow the rank: a player does not choose a face.

const NAMES = ['Rookie', 'Corporal', 'Sergeant', 'Marine', 'Commander', 'Lieutenant', 'Captain', 'Spy', 'Colonel', 'General'];

export const RANKS = Object.freeze(NAMES.map((name, i) => Object.freeze({
  id: i + 1, name,
  figure: `assets/ui/journey/figure-${name.toLowerCase()}.webp`, // about 610 x 1310
  portrait: `assets/ui/journey/portrait-${name.toLowerCase()}.webp`, // 168 x 168
})));

/** The rank with this id; an id there is not gives the nearest one, so a newer server never leaves a hole on the screen. */
export const rankInfo = (id) => RANKS[Math.min(RANKS.length, Math.max(1, Math.round(id) || 1)) - 1];
