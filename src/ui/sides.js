// The two sides' colours, one source for the tanks, the base and the HUD (polish task 16; the
// factions are paused: both sides drive the same models). sRGB hex.
//   paint     the hull, turret and gun paint (src/render/tank_view.js multiplies the models'
//             neutral paint by it; the base's walls too)
//   fittings  the stowage boxes, racks and jerrycans
//   camo      the fallback second and third camo tone (the first is the paint; the third sits inside
//             the second); in a level the tones lean towards its ground instead (src/render/camo_tones.js,
//             Task 12b), and these are used only without one: a darker and a muted/lighter tone within
//             25 degrees of the paint's hue, so the
//             sides stay apart by colour; averaged by area (50 / 30 / 20 %) side 1 stays at least 1.6
//             in luminance ratio above side 0 (tests/sides.test.js). Side 0: dark blue-green, grey-
//             green; side 1: red-brown, sandy ochre
//   mark      SIDE_COLOR: the rings, point marks, meters, pips and edge markers, a lighter
//             version of the paint that still reads as a thin ring on grass (written to the
//             screen as it is)
//   accent    the bright tint of the models' flag part (_PART 6): the band round a tank's turret,
//             its roof plate, the base's flag (task 23: more contrast on the tanks). Sky blue
//             against a cream yellow: apart in lightness as well as hue, and the cream well off the
//             rust paint
// Side 0 (the bay base) is green / dark blue with olive fittings, side 1 (the massif base) red /
// brown with dark brown fittings. Besides the hue, the two differ in lightness (for colour-blind
// players): side 0's paint is the darker, side 1's mark the darker (tests/sides.test.js keeps a
// luminance ratio between them). tools/blender/kit/tanks.py reads this table for its check images.

export const SIDES = [
  { paint: '#375a66', fittings: '#5f6638', mark: '#7fb3bd', accent: '#5cc8ff', camo: ['#223a43', '#5f7c7c'] },
  { paint: '#b85c3c', fittings: '#56392a', mark: '#c0612f', accent: '#ffeb99', camo: ['#7c4130', '#d0a564'] },
];

export const SIDE_COLOR = SIDES.map((s) => s.mark);

// Story 19: selection rings, outlines, route lines and the move marker are all this one yellow (the side colours
// stay for side identity: edge markers, bars, flags). A target (an attack tap, a selected tank's target) is the
// deeper orange, so "mine, selected" and "to be shot" stay apart; a refused order stays red.
export const SELECT_COLOR = '#ffd633';
export const TARGET_COLOR = '#ff7a2e';
