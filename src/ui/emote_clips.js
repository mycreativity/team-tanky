// How the four emotes move (#503). Data only: emotes.js plays it, tests/emotes.test.js holds it to the rules.
//
// A clip is a box of 100 x 100 units, its middle at 0, 0 (x to the right, y down). {still, groups?: {name: keys}, layers: [{part, keys, in?, flip?, from?: [x, y]}]}
//   part    of emote_parts.js, at its own size; `flip` mirrors it; `from` the point of it that `x`, `y` is about and that it turns and grows from,
//           0..1 of its width and height (the middle when absent); `in` moves it along with a group
//   keys    [ms, {x, y, s (size), sx, sy, r (degrees), o (opacity)}, ease?]: what a key does not say stays as in the key before; `ease` to the next key
//   still   the moment that tells it all: the picture with reduced motion, on the road and in the choice
// Only transform and opacity move, so the phone's compositor does all of it. Every clip hits within HIT_MS and is gone at CLIP_MS.

export const CLIP_MS = 2400;
export const HIT_MS = 300;
const OUT = 2080; // from here it goes

/** The burst of dark smoke behind every emote: it stands on bright sand and on dark ground alike. */
const smoke = (r, flip = false) => ({ part: 'smoke', flip, keys: [[0, { s: 0.35, o: 0, r: r - 10 }, 'out'], [130, { s: 0.92, o: 1, r }], [OUT, { s: 1, o: 1, r: r + 5 }, 'in'], [CLIP_MS, { s: 1.12, o: 0, r: r + 8 }]] });
const gone = (to = {}) => [CLIP_MS - 60, { o: 0, ...to }];

export const CLIPS = {
  // The barrel comes up and fires one blank into the air; the smoke drifts off.
  salute: {
    still: 420,
    layers: [
      smoke(0),
      { part: 'plume', from: [0.35, 0.9], keys: [[250, { x: 20, y: -10, s: 0.3, o: 0, r: 20 }, 'out'], [420, { x: 23, y: -14, s: 0.8, o: 1 }], [1300, { x: 27, y: -19, s: 1.05, r: 8 }], [2000, { x: 32, y: -25, s: 1.2, o: 0.7, r: 0 }], gone()] },
      { part: 'barrel', from: [0.05, 0.5], keys: [[0, { x: -5, y: 21, r: 4, o: 0 }], [50, { o: 1 }, 'in'], [190, { r: -56 }], [235, { r: -52 }], [275, { x: -10, y: 27.5 }, 'out'], [620, { x: -5, y: 21 }], [OUT, {}, 'in'], gone({ r: -46 })] },
      { part: 'turret', keys: [[0, { x: -23, y: 23, s: 0.8, o: 0 }], [90, { s: 1, o: 1 }], [240, {}], [280, { x: -26, y: 26 }, 'out'], [620, { x: -23, y: 23 }], [OUT, {}], gone()] },
      { part: 'embers', from: [0.1, 0.9], keys: [[240, { x: 20, y: -10, s: 0.3, o: 0, r: -10 }], [280, { o: 1 }, 'out'], [900, { s: 1, y: -16, o: 0.8 }], [1500, { s: 1.1, y: -20, o: 0 }]] },
      { part: 'ring', keys: [[238, { x: 23, y: -15, s: 0.1, o: 0 }], [250, { o: 1 }, 'out'], [700, { s: 1.15, o: 0 }]] },
      { part: 'flash', from: [0.06, 0.5], keys: [[232, { x: 22, y: -13, r: -52, s: 0.4, o: 0 }], [245, { o: 1 }, 'out'], [300, { s: 1.15 }], [430, { s: 0.95, o: 0.9 }], [540, { s: 0.6, o: 0 }]] },
    ],
  },
  // The tank swings round until it looks at you; the breech slams, the bore comes near and glows, the red dot stands on you.
  locked: {
    still: 1500,
    layers: [
      smoke(90),
      { part: 'side', keys: [[0, { x: -5, y: 8, s: 0.9, o: 0 }], [50, { o: 1 }], [170, { x: -1, sx: 0.88 }], [230, { x: 0, sx: 0.8, o: 0 }]] },
      { part: 'front', keys: [[160, { y: 8, s: 1, sx: 0.86, o: 0 }], [215, { o: 1 }, 'out'], [285, { sx: 1.05, s: 1.05 }], [380, { sx: 1, s: 1 }], [860, {}, 'in'], [900, { y: 10, s: 0.97 }], [960, { y: 8, s: 1.05 }], [1100, { s: 1.4, o: 0 }]] },
      { part: 'streak', keys: [[300, { x: 0, y: -4, sx: 0.1, o: 0 }], [360, { sx: 1, o: 1 }], [560, { sx: 0.5, o: 0 }]] },
      { part: 'muzzle', keys: [[900, { x: 0, y: -4, s: 0.24, o: 0 }], [930, { o: 1 }, 'in'], [1070, { y: 0, s: 1.08 }, 'out'], [1160, { s: 1 }], [OUT, {}, 'in'], gone({ s: 1.12 })] },
      { part: 'glow', keys: [[1060, { s: 0.5, o: 0 }, 'out'], [1240, { s: 0.74, o: 1 }], [1450, { s: 0.7, o: 0.75 }], [1660, { s: 0.76, o: 1 }], [1880, { s: 0.7, o: 0.8 }], [OUT, { s: 0.82, o: 1 }], gone({ s: 1 })] },
      { part: 'laser', keys: [[340, { x: 0, y: -4, s: 0.2, o: 0 }], [420, { s: 1, o: 1 }], [560, { s: 0.7 }], [700, { s: 0.95 }], [900, { s: 0.75, y: -4 }], [1070, { y: 0, s: 0.9 }], [1240, { s: 1.15 }], [1450, { s: 0.85 }], [1660, { s: 1.15 }], [1880, { s: 0.85 }], [OUT, { s: 1.2, o: 1 }], gone({ s: 0.3 })] },
    ],
  },
  // The front of a heavy tank slams down on a burning wreck, grinds over it and is gone; what is left is flat.
  crushed: {
    still: 280,
    layers: [
      smoke(180),
      { part: 'fire', from: [0.5, 1], keys: [[0, { x: 0, y: 26, s: 0.6, o: 0 }], [80, { s: 0.85, o: 1 }], [240, { sy: 1.1 }], [280, { sy: 0.2, o: 0.6 }], [800, { sy: 0.3, o: 0.5 }], [1250, { sy: 0.75, sx: 0.85, o: 1 }], [1600, { sy: 0.65 }], [OUT, { sy: 0.8 }], gone({ sy: 0.4 })] },
      { part: 'wreck', from: [0.5, 1], keys: [[0, { x: 2, y: 32, s: 0.7, o: 0 }], [70, { s: 1, o: 1 }], [235, {}], [275, { sy: 0.35, sx: 1.12 }], [300, { o: 0 }]] },
      { part: 'flat', from: [0.5, 1], keys: [[262, { x: 0, y: 33, sy: 1.5, sx: 0.9, o: 0 }], [285, { o: 1 }], [340, { sy: 0.75, sx: 1.05 }], [1000, { sy: 0.8 }, 'out'], [1180, { sy: 1.06 }], [1300, { sy: 1 }], [OUT, {}], gone()] },
      { part: 'plates', keys: [[250, { x: 6, y: 16, s: 0.3, o: 0, r: 0 }], [280, { o: 1 }, 'out'], [600, { x: 16, y: -30, s: 0.8, r: 50 }, 'in'], [1050, { x: 24, y: 6, r: 100, o: 0 }]] }, // behind the track: they fly out over it
      { part: 'track', from: [0.5, 1], keys: [[60, { x: -26, y: -4, r: -16, o: 0 }], [130, { x: -20, y: -6, r: -12, o: 1 }, 'in'], [250, { x: -7, y: 26, r: 3 }], [310, { y: 23, r: 0 }], [370, { y: 26 }], [560, { x: 0, y: 24.5, r: 1 }], [700, { x: 6, y: 26, r: -1 }], [840, { x: 13, y: 24.5, r: 1 }], [960, { x: 20, y: 27, r: 3, o: 1 }], [1120, { x: 30, y: 31, r: 6, o: 0 }]] },
      { part: 'dust', from: [0.5, 1], keys: [[245, { x: 0, y: 37, s: 0.5, o: 0 }], [275, { o: 1 }, 'out'], [560, { s: 1.05, o: 0.95 }], [1100, { s: 1.12, y: 38, o: 0.5 }], [1500, { s: 1.16, o: 0 }]] },
      { part: 'impact', from: [0.5, 1], keys: [[240, { x: 6, y: 31, s: 0.4, o: 0 }], [255, { o: 1 }, 'out'], [360, { s: 1.15 }], [520, { s: 1.2, o: 0 }], [600, { x: 20, s: 0.5, o: 0 }], [630, { o: 1 }], [760, { s: 0.8, o: 0 }]] },
    ],
  },
  // The skull drops in, its eyes catch fire, and it laughs: low, four times.
  skull: {
    still: 980,
    groups: { head: [[0, { s: 1.45, y: -12, o: 0 }, 'in'], [150, { s: 0.96, y: 1, o: 1 }], [230, { s: 1, y: 0 }], [640, {}], [720, { y: -2, r: -3 }], [880, { y: 0, r: 1 }], [960, { y: -2, r: 3 }], [1120, { y: 0, r: -1 }], [1200, { y: -1.5, r: -2.5 }], [1360, { y: 0, r: 0 }], [1440, { y: -1, r: 1.5 }], [1600, { r: 0, y: 0 }], [OUT, { s: 1.03 }, 'in'], [CLIP_MS - 40, { s: 1.12, o: 0 }]] },
    layers: [
      smoke(0, true),
      { part: 'fire', from: [0.5, 1], keys: [[150, { x: 0, y: 47, s: 0.5, o: 0 }, 'out'], [320, { s: 1, o: 0.9 }], [700, { sy: 0.85 }], [1050, { sy: 1.1 }], [1400, { sy: 0.9 }], [1800, { sy: 1.1 }], [OUT, { sy: 0.95 }], gone({ sy: 0.5 })] },
      { part: 'jaw', in: 'head', from: [0.5, 0.1], keys: [[0, { x: 0, y: 11 }], [640, {}, 'out'], [740, { y: 21 }], [870, { y: 11 }, 'out'], [980, { y: 23 }], [1110, { y: 11 }, 'out'], [1220, { y: 21 }], [1350, { y: 11 }, 'out'], [1450, { y: 18 }], [1590, { y: 11 }], [CLIP_MS, {}]] },
      { part: 'skull', in: 'head', keys: [[0, { x: 0, y: -7 }], [CLIP_MS, {}]] },
      { part: 'eye', in: 'head', from: [0.34, 0.78], keys: [[190, { x: 12, y: -3, s: 0.1, o: 0 }, 'out'], [290, { s: 0.95, o: 1 }], [420, { s: 0.7, r: 4 }], [600, { s: 0.8, r: -4 }], [740, { s: 1 }], [900, { s: 0.75, r: 5 }], [1000, { s: 1, r: -3 }], [1200, { s: 0.75 }], [1500, { s: 0.85, r: 4 }], [1750, { s: 0.7, r: -2 }], [1950, { s: 1.1 }], [CLIP_MS, { s: 0.9 }]] },
      { part: 'eye', flip: true, in: 'head', from: [0.34, 0.78], keys: [[190, { x: -12, y: -3, s: 0.1, o: 0 }, 'out'], [290, { s: 0.95, o: 1 }], [440, { s: 0.75, r: -5 }], [580, { s: 0.7, r: 3 }], [740, { s: 1 }], [880, { s: 0.7, r: -4 }], [1000, { s: 1, r: 4 }], [1230, { s: 0.8 }], [1480, { s: 0.75, r: -4 }], [1750, { s: 0.75, r: 3 }], [1950, { s: 1.1 }], [CLIP_MS, { s: 0.9 }]] },
      { part: 'sparks', from: [0.25, 0.8], keys: [[700, { x: 2, y: 26, s: 0.3, o: 0, r: 10 }], [730, { o: 1 }, 'out'], [880, { s: 0.8, o: 0 }], [940, { x: -2, s: 0.3, r: -110 }], [970, { o: 1 }, 'out'], [1130, { s: 0.8, o: 0 }], [1180, { x: 3, s: 0.3, r: 40 }], [1210, { o: 1 }, 'out'], [1370, { s: 0.7, o: 0 }]] },
    ],
  },
};
