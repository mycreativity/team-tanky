// The two sides' colours and the units' paint (issue #111: realistic colours; the factions are paused, both
// sides drive the same models). One source for the tanks, the bases, the HUD and the check images. sRGB hex.
//
// A unit's paint belongs to its kind, with a subtle tint per side (issue #174: the owner could not tell the sides
// apart by the logos alone): the west's paint is cooler (green, blue-grey), the east's warmer (red-brown, sand), still
// realistic paint, and the west darker than the east, so the sides also differ in lightness (colour-blind players).
// The sides are further told apart by their emblems (src/ui/logos.js: painted on every unit as a decal). There are no
// team-coloured panels or bands on the models; only the pennant, the base's flag and its stripes (the models' _part 6)
// take the player's colour.
//
// Whose colour (issue #481): on a player's own screen everything of theirs is blue and everything of the opponent's off-white, whichever side of the
// map they play. isOwn(side) is the one place that says which of the two a side is; colourOf(side) gives its colour (a palette entry of logos.js):
//   mark         the screen colour, written as it is: the bar, the symbols, the edge markers, the small map, the radar's marks, a building's outline
//   hex, keyline the painted one: the flags, the stripes and the emblems on the units
// The online page says whose screen it is (setViewer) as soon as its seat is known. Nobody's screen (a visitor who watches, the sandbox, the tools
// that take pictures) shows side 0 as own. Read the colour where it is used, every time: the seat comes after the views are made, and a rematch can
// change it. What keeps a colour asks onViewer. The simulation, the server and the camo know nothing of this.
//
// SIDES, per side:
//   emblem       the side's emblem, its cell in the atlas (logos.js DEFAULT_LOGOS)
//   camo         the camo scheme of the CAMO_KINDS (the Bison, the Jackal, the Scorpion, the Beetle, the Lynx; tools/blender/kit/tanks.py):
//                [base, second, third] tone. West cool and dark: a green, a blue-grey and a near-black; east warm and
//                lighter: a red-brown khaki, sand stripes and a dark red-brown (#174).
//                On a level the tones lean a little towards its ground with a contrast floor (src/render/
//                camo_tones.js); these are the tones without one
// KIND_PAINT, per kind outside the camo schemes, per side [west, east]: [paint, second, third] tone by the mask's R
// zone (as the camo):
//   none now: the Hare's bare steel went with the buggy (#376)
// FITTINGS: the stowage boxes, racks, bags and jerrycans of every unit: canvas khaki, not team coloured.
// BUILDING_PAINT: the bases' and structures' walls: a neutral olive concrete (the team shows by the flag).
// STENCIL: the off-white of the two-digit tactical numbers.
// tools/blender/kit/tanks.py reads this file (and logos.js) for its check images.

import { DEFAULT_LOGOS, logoColour, resolveLogo } from './logos.js';

const CAMO = [['#44533a', '#38434a', '#1e2527'], ['#7a5c3e', '#b0946a', '#5a3424']];

export const SIDES = [0, 1].map((side) => ({ emblem: resolveLogo(DEFAULT_LOGOS[side], side).emblem, camo: CAMO[side] }));

/** The two colours there are (palette entries: {hex, keyline, mark}); apart in lightness as well as hue, for colour-blind players (tests/sides.test.js, tests/kit_tokens.test.js). */
export const OWN = logoColour(DEFAULT_LOGOS[0].colour), OPPONENT = logoColour(DEFAULT_LOGOS[1].colour);

let viewer = null; // the side of the player at this screen, null for nobody's
const listeners = new Set();
export const viewerSide = () => viewer;
/** Whether `side` is the one of the player at this screen; on nobody's screen side 0 is. */
export const isOwn = (side) => side === (viewer ?? 0);
export const colourOf = (side) => (isOwn(side) ? OWN : OPPONENT);
/** The player at this screen has `side` (0 | 1), or none (anything else). */
export function setViewer(side) {
  const next = side === 0 || side === 1 ? side : null;
  if (next === viewer) return;
  viewer = next;
  for (const fn of listeners) fn();
}
/** `fn()` after every change of the viewer. */
export function onViewer(fn) { listeners.add(fn); }

/** The kinds that wear a side's camo scheme (tanks.py CAMO_KINDS). */
export const CAMO_KINDS = ['heavy', 'light', 'artillery', 'mortar', 'lynx', 'howitzer', 'breaker', 'airdefence', 'atgm',
  'uav', // the Kestrel (#263)
  'laser', // the Gecko (#349)
  'buggy', // the Hare, a small MRAP since #376
  'bomber', // the Condor (#375)
  'radar', // the Owl (#404)
  'raider', // the Fox (#429)
  'superheavy', // the Bear (#433)
  'picket', // the Armadillo (#431)
  'airstrike', // the Vulture (#437)
];

/** The other kinds' paint per side [west, east]: [paint (R 0), second tone (R 128), third tone (R 255)]. */
export const KIND_PAINT = {
};

export const FITTINGS = '#857a55';
export const BUILDING_PAINT = '#7c7b68';
export const STENCIL = '#ebe7da';

/** A unit's (or a building's: kind null) three tones and fittings for side `side`: {paint, tones: [second, third], fittings, camo}
 * (the pennant and the flag take its player's colour (colourOf) from tank_view.js's shared uFlag, not from here). */
export function paintOf(kind, side = 0) {
  const s = SIDES[side] ?? SIDES[0];
  if (CAMO_KINDS.includes(kind)) return { paint: s.camo[0], tones: [s.camo[1], s.camo[2]], fittings: FITTINGS, camo: true };
  const k = KIND_PAINT[kind]?.[side] ?? KIND_PAINT[kind]?.[0];
  if (k) return { paint: k[0], tones: [k[1], k[2]], fittings: FITTINGS, camo: false };
  return { paint: BUILDING_PAINT, tones: [BUILDING_PAINT, BUILDING_PAINT], fittings: FITTINGS, camo: false };
}

// Story 19: selection rings, outlines, route lines and the move marker are all this one yellow (the side colours
// stay for side identity: edge markers, bars, flags). A target (an attack tap, a selected tank's target) is the
// deeper orange, so "mine, selected" and "to be shot" stay apart; a refused order stays red.
export const SELECT_COLOR = '#ffd633';
export const TARGET_COLOR = '#ff7a2e';
