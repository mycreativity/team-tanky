// The players' logos (issue #111): how the two sides tell their units apart. A logo is an emblem shape and a colour,
// painted on every unit like a decal (src/render/tank_view.js: on the models' logo plates, from the emblem atlas, with
// a thin keyline so it reads on any camo and on bare steel), and the logo's colour is the side's colour on screen
// (rings, edge markers, meters, the banner: the palette entry's `mark`). The units' own paint is realistic and the
// same for both sides (src/ui/sides.js).
//
// The logo is the player's own choice, part of their profile (issue #124: a picker in the settings sheet, stored on
// the device and sent to the server and the other player). Until then, and as the fallback, each side has its
// DEFAULT_LOGOS entry: side 0 the anchor in sky blue, side 1 the mountain peak in off-white.
//
// EMBLEMS: the 24 emblem ids in the atlas's order (assets/models/units/_shared/emblems.png: 6 x 4 cells of 64 px, row by row
//   from the top left; R the emblem's ink, G its keyline area; tools/images/emblem_atlas.py makes it from the generated
//   art in art/emblems). Original shapes, no real nation's or army's insignia.
// LOGO_COLOURS: the palette a player picks from. Each entry: `id`,
//   `hex` (the decal and the pennant), `keyline` (KEYLINE_DARK, or KEYLINE_LIGHT round a dark colour) and `mark` (the
//   screen colour: the hex where it reads on the island's ground, else a lighter tint of it). None near the selection
//   yellow, the target orange or the refused red (tests/logos.test.js), and every decal clears its keyline by a
//   contrast of at least 3.5, so it reads on the green camo and on steel.

export const EMBLEMS = [
  'anchor', 'peak', 'bolt', 'wolf', 'swords', 'skull',
  'eagle', 'wingstar', 'dragon', 'scorpion', 'shark', 'kraken',
  'phoenix', 'cobra', 'rhino', 'bull', 'owl', 'raven',
  'wrench', 'grenade', 'ace', 'crown', 'mammoth', 'claw',
];

/** The emblem atlas's grid (columns, rows); EMBLEMS fill it row by row. */
export const EMBLEM_GRID = [6, 4];
/** A cell's size and its empty margin, px (tools/images/emblem_atlas.py CELL, MARGIN): the shader keeps its samples
 * inside the cell and its mip level at most 1, so a far logo never takes a neighbour's ink. */
export const EMBLEM_CELL = 64;
export const EMBLEM_MARGIN = 3;

/** The stickers' atlas of a player's look (#275, tools/images/sticker_atlas.py): the emblem atlas's cell size and margin, STICKER_GRID
 * cells; the upper half holds the 116 insignia in full colour (RGBA), the lower half their one-colour marks (R ink, G keyline area, as EMBLEMS).
 * Loaded only in a battle that sends looks (src/render/battle_looks.js) and by the hangar. */
export const STICKER_GRID = [10, 24];
export const STICKERS_FILE = 'assets/models/units/_shared/stickers.png';
/** The off-white a look's one-colour marks are painted in (the design: render_unit-park.patch --logo). */
export const STICKER_INK = '#f1ece2';

export const KEYLINE_DARK = '#1c2117';
export const KEYLINE_LIGHT = '#ebe7da';

export const LOGO_COLOURS = [
  { id: 'sky', hex: '#4fb8f5', keyline: KEYLINE_DARK, mark: '#38a6ee' },
  { id: 'white', hex: '#ece6d6', keyline: KEYLINE_DARK, mark: '#eef0f3' },
  { id: 'cobalt', hex: '#4a74ec', keyline: KEYLINE_DARK, mark: '#8eaaf7' },
  { id: 'teal', hex: '#22c2a8', keyline: KEYLINE_DARK, mark: '#3fd6bc' },
  { id: 'violet', hex: '#a57ae8', keyline: KEYLINE_DARK, mark: '#c3a6f5' },
  { id: 'magenta', hex: '#cf5fe8', keyline: KEYLINE_DARK, mark: '#d46ef0' },
  { id: 'black', hex: '#1e211d', keyline: KEYLINE_LIGHT, mark: '#c4c8cc' },
];

/** Side 0 and side 1 when no player has picked (and until #124). */
export const DEFAULT_LOGOS = [
  { emblem: 'anchor', colour: 'sky' },
  { emblem: 'peak', colour: 'white' },
];

/** The palette entry of colour id `id`, or null. */
export function logoColour(id) {
  return LOGO_COLOURS.find((c) => c.id === id) ?? null;
}

/**
 * A logo {emblem, colour} (ids) resolved for drawing: {emblem: the atlas cell (0..23), emblemId, colour: the palette
 * entry}. An unknown emblem or colour falls back to side `side`'s default (a profile from a newer or older build).
 */
export function resolveLogo(logo, side = 0) {
  const fallback = DEFAULT_LOGOS[side] ?? DEFAULT_LOGOS[0];
  const emblemId = EMBLEMS.includes(logo?.emblem) ? logo.emblem : fallback.emblem;
  const colour = logoColour(logo?.colour) ?? logoColour(fallback.colour);
  return { emblem: EMBLEMS.indexOf(emblemId), emblemId, colour };
}
