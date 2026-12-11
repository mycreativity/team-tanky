// The two sides' colours and the units' paint (issue #111: realistic colours; the factions are paused, both
// sides drive the same models). One source for the tanks, the bases, the HUD and the check images. sRGB hex.
//
// A unit's paint belongs to its kind, not to its side: the sides are told apart by recognition markings, as
// real armies do (a panel on the roof with the side's emblem, a band round the turret, the pennant: the
// models' _part 6 in the side's `accent`), and on screen by the `mark` colour (rings, meters, pips, edge markers).
//
// SIDES, per side:
//   team, place  the opening banner's name ("Blue · west bay", src/ui/moments.js)
//   mark         SIDE_COLOR: the rings, point marks, meters, pips and edge markers (written to the screen as
//                it is). West sky blue, east off-white: apart in lightness as well as hue (tests/sides.test.js
//                keeps a luminance ratio for colour-blind players), and off SELECT_COLOR's yellow,
//                TARGET_COLOR's orange and the refused red
//   accent       the recognition colour of the models' _part 6 (the roof panel, the turret band, the pennant,
//                the Hare's bonnet panel, the base's flag): sky blue and a warm off-white. The marks are the same
//                two colours tuned for the screen: a deeper blue and a neutral off-white, because a warm white sits
//                too near the selection yellow for a blue-blind (tritan) player (tests/kit_tokens.test.js)
//   emblem       the cell of the emblem atlas drawn on the roof panel (assets/models/tank_emblems.png,
//                tools/blender/kit/paint_mask.py bake_emblems): 0 an anchor (west), 1 a mountain peak (east).
//                The shape, not only the colour, tells the sides apart
//   camo         the camo scheme of the CAMO_KINDS (the Bison, the Jackal, the Scorpion; tools/blender/kit/tanks.py):
//                [base, second, third] tone, all three "green tank" tones. West a NATO-like three-tone (olive
//                green, dark earth brown, near-black green), east olive with sand stripes and a darker olive.
//                On a level the tones lean a little towards its ground with a contrast floor (src/render/
//                camo_tones.js); these are the tones without one
// KIND_PAINT, per kind outside the camo schemes: [paint, second, third] tone by the mask's R zone (as the camo):
//   salvage  the Mule: an olive cab and hull, a steel-grey load bed, the crane in yellow (its black-yellow hazard
//            stripes are mask lines, paint_mask.py)
//   buggy    the Hare: bare galvanised steel all over (the roll cage is dark metal, the seats canvas: model colours);
//            its one coloured panel, the bonnet, is a _part 6 plate in the side's accent; the third tone is the dark
//            board under its tactical numbers (paint_mask.py PLATE_R), as the off-white would not read on bare steel
// FITTINGS: the stowage boxes, racks, bags and jerrycans of every unit: canvas khaki, not team coloured.
// BUILDING_PAINT: the bases' and structures' walls: a neutral olive concrete (the team shows by the flag).
// STENCIL: the off-white of the two-digit tactical numbers; EMBLEM_INK: the emblem's ink on the recognition panel.
// tools/blender/kit/tanks.py reads this file for its check images.

export const SIDES = [
  { team: 'Blue', place: 'west bay', mark: '#38a6ee', accent: '#4fb8f5', emblem: 0, camo: ['#59632f', '#5c4a33', '#262b20'] },
  { team: 'White', place: 'east massif', mark: '#eef0f3', accent: '#ece6d6', emblem: 1, camo: ['#5f6433', '#ad9a6b', '#3d4327'] },
];

export const SIDE_COLOR = SIDES.map((s) => s.mark);

/** The kinds that wear a side's camo scheme (tanks.py CAMO_KINDS). */
export const CAMO_KINDS = ['heavy', 'light', 'artillery'];

/** The other kinds' paint: [paint (R 0), second tone (R 128), third tone (R 255)]. */
export const KIND_PAINT = {
  salvage: ['#5b6131', '#6e716d', '#d9a227'],
  buggy: ['#9a9d97', '#9a9d97', '#2b2d2b'],
};

export const FITTINGS = '#857a55';
export const BUILDING_PAINT = '#7c7b68';
export const STENCIL = '#ebe7da';
export const EMBLEM_INK = '#1c2117';

/** A unit's (or a building's: kind null) three tones and fittings for side `side`: {paint, tones: [second, third], fittings, accent, camo}. */
export function paintOf(kind, side = 0) {
  const s = SIDES[side] ?? SIDES[0];
  if (CAMO_KINDS.includes(kind)) return { paint: s.camo[0], tones: [s.camo[1], s.camo[2]], fittings: FITTINGS, accent: s.accent, camo: true };
  const k = KIND_PAINT[kind];
  if (k) return { paint: k[0], tones: [k[1], k[2]], fittings: FITTINGS, accent: s.accent, camo: false };
  return { paint: BUILDING_PAINT, tones: [BUILDING_PAINT, BUILDING_PAINT], fittings: FITTINGS, accent: s.accent, camo: false };
}

// Story 19: selection rings, outlines, route lines and the move marker are all this one yellow (the side colours
// stay for side identity: edge markers, bars, flags). A target (an attack tap, a selected tank's target) is the
// deeper orange, so "mine, selected" and "to be shot" stay apart; a refused order stays red.
export const SELECT_COLOR = '#ffd633';
export const TARGET_COLOR = '#ff7a2e';
