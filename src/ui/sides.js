// The two sides' colours and the units' paint (issue #111: realistic colours; the factions are paused, both
// sides drive the same models). One source for the tanks, the bases, the HUD and the check images. sRGB hex.
//
// A unit's paint belongs to its kind, with a subtle tint per side (issue #174: the owner could not tell the sides
// apart by the logos alone): the west's paint is cooler (green, blue-grey), the east's warmer (red-brown, sand), still
// realistic paint, and the west darker than the east, so the sides also differ in lightness (colour-blind players).
// The sides are further told apart by their players' logos (src/ui/logos.js: an emblem and a colour, painted on every
// unit as a decal), and on screen by the logo colour's `mark` (rings, meters, pips, edge markers, the banner). There
// are no team-coloured panels or bands on the models; only the pennant and the base's flag (the models' _part 6) take
// the logo colour.
//
// SIDES, per side (from logos.js DEFAULT_LOGOS until a player's own logo comes with their profile, issue #124):
//   team, place  the opening banner's name ("Blue · west bay", src/ui/moments.js): the logo colour's name
//   mark         SIDE_COLOR: the rings, point marks, meters, pips and edge markers (written to the screen as
//                it is): the logo colour's `mark`. The defaults, sky blue and off-white, are apart in lightness as
//                well as hue (tests/sides.test.js, tests/kit_tokens.test.js keep it for colour-blind players)
//   accent       the logo colour itself: the pennant and the base's flag (_part 6)
//   logo         the resolved logo (logos.js resolveLogo): {emblem: the atlas cell, emblemId, colour: the palette entry}
//   camo         the camo scheme of the CAMO_KINDS (the Bison, the Jackal, the Scorpion, the Beetle, the Lynx; tools/blender/kit/tanks.py):
//                [base, second, third] tone. West cool and dark: a green, a blue-grey and a near-black; east warm and
//                lighter: a red-brown khaki, sand stripes and a dark red-brown (#174).
//                On a level the tones lean a little towards its ground with a contrast floor (src/render/
//                camo_tones.js); these are the tones without one
// KIND_PAINT, per kind outside the camo schemes, per side [west, east]: [paint, second, third] tone by the mask's R
// zone (as the camo):
//   salvage  the Mule: a cab and hull in green (west) or brown olive (east), a steel-grey load bed a touch cooler or
//            warmer, the crane in the same yellow (its black-yellow hazard stripes are mask lines, paint_mask.py)
//   buggy    the Hare: bare galvanised steel all over, a little blue-grey (west) or warm grey (east) (the roll cage is dark metal, the seats canvas: model colours);
//            the third tone is the dark board under its tactical numbers (paint_mask.py PLATE_R), as the off-white
//            would not read on bare steel
// FITTINGS: the stowage boxes, racks, bags and jerrycans of every unit: canvas khaki, not team coloured.
// BUILDING_PAINT: the bases' and structures' walls: a neutral olive concrete (the team shows by the flag).
// STENCIL: the off-white of the two-digit tactical numbers.
// tools/blender/kit/tanks.py reads this file (and logos.js) for its check images.

import { DEFAULT_LOGOS, resolveLogo } from './logos.js';

const PLACES = ['west bay', 'east massif'];
const CAMO = [['#44533a', '#38434a', '#1e2527'], ['#7a5c3e', '#b0946a', '#5a3424']];

/** One side's entry for logo {emblem, colour} (ids). */
export function sideOf(side, logo = DEFAULT_LOGOS[side]) {
  const l = resolveLogo(logo, side);
  return { team: l.colour.name, place: PLACES[side], mark: l.colour.mark, accent: l.colour.hex, logo: l, camo: CAMO[side] };
}

export const SIDES = [sideOf(0), sideOf(1)];

export const SIDE_COLOR = SIDES.map((s) => s.mark);

/** The kinds that wear a side's camo scheme (tanks.py CAMO_KINDS). */
export const CAMO_KINDS = ['heavy', 'light', 'artillery', 'mortar', 'lynx'];

/** The other kinds' paint per side [west, east]: [paint (R 0), second tone (R 128), third tone (R 255)]. */
export const KIND_PAINT = {
  salvage: [['#46533a', '#6a7072', '#d9a227'], ['#74603f', '#74716b', '#d9a227']],
  buggy: [['#8a979e', '#8a979e', '#2b2d2b'], ['#a89e8b', '#a89e8b', '#2b2d2b']],
};

export const FITTINGS = '#857a55';
export const BUILDING_PAINT = '#7c7b68';
export const STENCIL = '#ebe7da';

/** A unit's (or a building's: kind null) three tones and fittings for side `side`: {paint, tones: [second, third], fittings, camo}
 * (the pennant and the flag take the side's logo colour from tank_view.js's shared uFlag, not from here). */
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
