// The two sides' colours, one source for the tanks, the base and the HUD (polish task 16; the
// factions are paused: both sides drive the same models). sRGB hex.
//   paint     the hull, turret and gun paint (src/render/tank_view.js multiplies the models'
//             neutral paint by it; the base's walls too)
//   fittings  the stowage boxes, racks and jerrycans
//   mark      SIDE_COLOR: the rings, point marks, meters, pips and edge markers, a lighter
//             version of the paint that still reads as a thin ring on grass (written to the
//             screen as it is)
//   accent    the bright tint of the models' flag part (_PART 6): the band round a tank's turret,
//             its roof plate, the base's flag (task 23: more contrast on the tanks). Light sky
//             blue against a deeper orange: apart in lightness as well as hue
// Side 0 (the bay base) is green / dark blue with olive fittings, side 1 (the massif base) red /
// brown with dark brown fittings. Besides the hue, the two differ in lightness (for colour-blind
// players): side 0's paint is the darker, side 1's mark the darker (tests/sides.test.js keeps a
// luminance ratio between them). tools/blender/kit/tanks.py reads this table for its check images.

export const SIDES = [
  { paint: '#375a66', fittings: '#5f6638', mark: '#7fb3bd', accent: '#8fdcff' },
  { paint: '#b85c3c', fittings: '#56392a', mark: '#c0612f', accent: '#f0861a' },
];

export const SIDE_COLOR = SIDES.map((s) => s.mark);
