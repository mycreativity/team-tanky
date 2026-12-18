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

/** One 24 x 24 mark per rank (#307), drawn with fill-rule evenodd: chevrons, bars, an eye, stars. Index = rank id - 1. */
export const RANK_MARKS = Object.freeze([
  'M12 7.5L22 13.5L22 16.5L12 10.5L2 16.5L2 13.5Z',
  'M12 4.5L22 10.5L22 13.5L12 7.5L2 13.5L2 10.5ZM12 10L22 16L22 19L12 13L2 19L2 16Z',
  'M12 2L22 8L22 11L12 5L2 11L2 8ZM12 7.5L22 13.5L22 16.5L12 10.5L2 16.5L2 13.5ZM12 13L22 19L22 22L12 16L2 22L2 19Z',
  'M12 0.5L22 6.5L22 9.5L12 3.5L2 9.5L2 6.5ZM12 5.5L22 11.5L22 14.5L12 8.5L2 14.5L2 11.5ZM12 10.5L22 16.5L22 19.5L12 13.5L2 19.5L2 16.5ZM2 20.5L22 20.5L22 23.5L2 23.5Z',
  'M3 10L21 10L21 14L3 14Z',
  'M3 6.5L21 6.5L21 10.5L3 10.5ZM3 13.5L21 13.5L21 17.5L3 17.5Z',
  'M3 3L21 3L21 7L3 7ZM3 10L21 10L21 14L3 14ZM3 17L21 17L21 21L3 21Z',
  'M1.5 12Q12 2.5 22.5 12Q12 21.5 1.5 12ZM7.4 12A4.6 4.6 0 1 0 16.6 12A4.6 4.6 0 1 0 7.4 12ZM10 12A2 2 0 1 0 14 12A2 2 0 1 0 10 12Z',
  'M12 1.8L14.72 9.06L22.46 9.4L16.39 14.23L18.47 21.7L12 17.42L5.53 21.7L7.61 14.23L1.54 9.4L9.28 9.06Z',
  'M6.2 6.7L7.63 10.53L11.72 10.71L8.52 13.25L9.61 17.19L6.2 14.94L2.79 17.19L3.88 13.25L0.68 10.71L4.77 10.53ZM17.8 6.7L19.23 10.53L23.32 10.71L20.12 13.25L21.21 17.19L17.8 14.94L14.39 17.19L15.48 13.25L12.28 10.71L16.37 10.53Z',
]);
