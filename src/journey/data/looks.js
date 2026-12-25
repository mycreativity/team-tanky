// The insignia (still called STICKERS in the code) and camos of the player journey (#268, the 100 insignia #330, 16 more #472, the Fox's #486, the Armadillo's #431): what there is and how each one opens. Pure data and small rules, shared by the
// page and the server; the server alone decides (server/journey/players.js opens them, once and for good).
//   {id, name, file, get}   `file` in assets/ui/journey/; its number is the one of the source in art/brand-v2/img (insignia: patch-<n>.png and stencil-<n>.png in art/insignia/img, listed in art/insignia/insignia.json; camo-<n>.jpg in art/brand-v2/img)
//   get                     how it opens, exactly one of {start: true} | {road: true} | {battles: n} | {won: n} | {destroyed: n} | {wonWith: n, kind} |
//                           {hqs: n} | {price: parts, from: rank}. `road`: a stop of the rank road gives it (road.js, #452). The next five are deeds:
//                           `wonWith` battles won in which the player built that unit, `hqs` enemy HQs that fell (#472). `price`: for sale for that many
//                           parts from that rank on (server/journey/progress.js look.buy), never given by itself.
//                           Two sources (#487): {road: true, <deed>: n}, `road` first: the stop or the deed, whichever comes first gives it, once (deedOf)
//   tones (camos)           the three tones [base, second, third] (sRGB hex) a unit's camo takes (src/render/tank_view.js: the mask's R zones,
//                           and the pattern of the units and buildings without camo bands): the three largest colours of the camo's picture
//                           (k-means by area, #272); the design's own for woodland and desert
// The lists are in the order of before the rank road (#330, #331): that of a player who won half of the battles. The road looks now come
// sooner, in the order of road.js; the deeds are where they were. The comments of the deeds give the battle they open at for a player who wins
// half and destroys 17 units in each: 17 a side is what #270 measured (wiki: Spec-2026-12-17-player-journey, "Rates, measured").
// Units destroyed against the computer by choice do not count. #472 drew the deeds past 300 battles closer together, in the same order: the last one
// asks 1000 battles in place of 2500, and none asks more than it did.

import { STOPS, stopOfLook } from './road.js';

import { STICKER_GRID } from '../../ui/logos.js';

const look = (id, name, file, get, tones, shape) => Object.freeze({ id, name, file, get: Object.freeze(get), ...(tones && { tones: Object.freeze(tones) }), ...(shape && { shape }) });

/** A camo's own shape (#313), drawn by src/render/tank_view.js lookShaped; a camo without one takes the unit's mask bands. Index = the shader's. */
export const CAMO_SHAPES = Object.freeze(['', 'digital', 'splinter', 'tiger', 'dazzle', 'fleck', 'brushstroke', 'hex', 'urban', 'ripple', 'leopard',
  'cracked', 'contour', 'rain', 'flames', 'plates', 'scales', 'chevron', 'veins', 'scorched', 'diamond', 'stars', 'fade']); // from 'cracked' on: #472

export const STICKERS = Object.freeze([
  look('anchor', 'Anchor', 'sticker-1.webp', { start: true }),
  look('mountain', 'Mountain', 'sticker-2.webp', { start: true }),
  look('bolt', 'Bolt', 'sticker-3.webp', { start: true }),
  look('star', 'Star', 'sticker-4.webp', { start: true }),
  look('crosshair', 'Crosshair', 'sticker-5.webp', { start: true }),
  look('shield', 'Shield', 'sticker-6.webp', { start: true }),
  look('helmet', 'Helmet', 'sticker-31.webp', { battles: 3 }), // 3
  look('flame', 'Flame', 'sticker-8.webp', { battles: 5 }), // 5
  look('chevrons', 'Chevrons', 'sticker-32.webp', { road: true }),
  look('skull', 'Skull', 'sticker-7.webp', { destroyed: 200 }), // 12
  look('dogtags', 'Dog tags', 'sticker-33.webp', { won: 8 }), // 16
  look('paw', 'Paw', 'sticker-9.webp', { won: 10 }), // 20
  look('binoculars', 'Binoculars', 'sticker-34.webp', { road: true }),
  look('hawk', 'Hawk', 'sticker-35.webp', { destroyed: 500 }), // 29
  look('shell', 'Shell', 'sticker-36.webp', { road: true }),
  look('swords', 'Swords', 'sticker-11.webp', { battles: 40 }), // 40
  look('jerrycan', 'Jerrycan', 'sticker-37.webp', { won: 24 }), // 48
  look('sandbags', 'Sandbags', 'sticker-38.webp', { destroyed: 900 }), // 53
  look('wolf', 'Wolf', 'sticker-10.webp', { road: true }),
  look('gasmask', 'Gas mask', 'sticker-39.webp', { battles: 66 }), // 66
  look('bull', 'Bull', 'sticker-13.webp', { destroyed: 1300 }), // 76
  look('cannons', 'Crossed cannons', 'sticker-40.webp', { road: true }),
  look('jaguar', 'Jaguar', 'sticker-41.webp', { destroyed: 1550 }), // 91
  look('wheel', 'Winged wheel', 'sticker-18.webp', { battles: 100 }), // 100
  look('radio', 'Radio', 'sticker-42.webp', { battles: 110 }), // 110
  look('mine', 'Mine', 'sticker-43.webp', { won: 59 }), // 118
  look('compass', 'Compass', 'sticker-44.webp', { destroyed: 2100 }), // 124
  look('scorpion', 'Scorpion', 'sticker-20.webp', { road: true }),
  look('drone', 'Drone', 'sticker-45.webp', { battles: 140 }), // 140
  look('raven', 'Raven', 'sticker-21.webp', { won: 75 }), // 150
  look('wire', 'Barbed wire', 'sticker-46.webp', { won: 80 }), // 160
  look('mortar', 'Mortar', 'sticker-47.webp', { destroyed: 2900 }), // 171
  look('owl', 'Owl', 'sticker-48.webp', { road: true, battles: 180 }), // or 180
  look('grenade', 'Grenade', 'sticker-23.webp', { road: true }),
  look('boot', 'Boot', 'sticker-49.webp', { won: 100 }), // 200
  look('hornet', 'Hornet', 'sticker-50.webp', { destroyed: 3550 }), // 209
  look('turret', 'Turret', 'sticker-51.webp', { battles: 220 }), // 220
  look('fist', 'Fist', 'sticker-17.webp', { road: true }),
  look('badger', 'Badger', 'sticker-52.webp', { won: 122 }), // 244
  look('wrench', 'Wrench', 'sticker-24.webp', { battles: 260 }), // 260
  look('periscope', 'Periscope', 'sticker-53.webp', { destroyed: 4700 }), // 276
  look('bayonet', 'Bayonet', 'sticker-54.webp', { road: true }),
  look('shark', 'Shark', 'sticker-15.webp', { won: 150 }), // 300
  look('bison', 'Bison', 'sticker-55.webp', { won: 155 }), // 310
  look('rocket', 'Rocket', 'sticker-56.webp', { destroyed: 5300 }), // 312
  look('cobra', 'Cobra', 'sticker-16.webp', { destroyed: 5400 }), // 318
  look('map', 'Battle map', 'sticker-57.webp', { road: true }),
  look('medal', 'Medal', 'sticker-58.webp', { road: true }),
  look('crocodile', 'Crocodile', 'sticker-59.webp', { won: 165 }), // 330
  look('rhino', 'Rhino', 'sticker-19.webp', { won: 166 }), // 332
  look('radar', 'Radar', 'sticker-60.webp', { road: true }),
  look('trident', 'Trident', 'sticker-61.webp', { battles: 340 }), // 340
  look('tank', 'Tank', 'sticker-22.webp', { road: true }),
  look('howitzer', 'Howitzer', 'sticker-62.webp', { won: 175 }), // 350
  look('barracuda', 'Barracuda', 'sticker-63.webp', { destroyed: 6100 }), // 359
  look('parachute', 'Parachute', 'sticker-64.webp', { battles: 370 }), // 370
  look('eagle', 'Eagle', 'sticker-14.webp', { road: true }),
  look('grizzly', 'Grizzly', 'sticker-65.webp', { won: 190 }), // 380
  look('searchlight', 'Searchlight', 'sticker-66.webp', { destroyed: 6600 }), // 388
  look('vulture', 'Vulture', 'sticker-67.webp', { battles: 390 }), // 390
  look('mammoth', 'Mammoth', 'sticker-27.webp', { won: 200 }), // 400
  look('hedgehog', 'Hedgehog', 'sticker-68.webp', { won: 201 }), // 402
  look('ram', 'Ram', 'sticker-69.webp', { destroyed: 6900 }), // 406
  look('moonwolf', 'Night wolf', 'sticker-29.webp', { road: true }),
  look('flaregun', 'Flare gun', 'sticker-70.webp', { battles: 420 }), // 420
  look('bat', 'Bat', 'sticker-71.webp', { road: true }),
  look('ammo', 'Ammo belt', 'sticker-72.webp', { destroyed: 7300 }), // 429
  look('heavytank', 'Heavy tank', 'sticker-73.webp', { battles: 440 }), // 440
  look('kraken', 'Kraken', 'sticker-28.webp', { destroyed: 7500 }), // 441
  look('goggles', 'Goggles', 'sticker-74.webp', { road: true }),
  look('swordshield', 'Sword and shield', 'sticker-75.webp', { destroyed: 7700 }), // 453
  look('lion', 'Lion', 'sticker-30.webp', { road: true }),
  look('dozer', 'Dozer', 'sticker-76.webp', { battles: 470 }), // 470
  look('wolverine', 'Wolverine', 'sticker-77.webp', { won: 236 }), // 472
  look('buggy', 'Buggy', 'sticker-78.webp', { destroyed: 8100 }), // 476
  look('spearhead', 'Spearhead', 'sticker-79.webp', { battles: 480 }), // 480
  look('laurel', 'Laurel', 'sticker-80.webp', { road: true }),
  look('stag', 'Stag', 'sticker-81.webp', { destroyed: 8500 }), // 500
  look('gunship', 'Gunship', 'sticker-82.webp', { road: true }),
  look('lynx', 'Lynx', 'sticker-83.webp', { won: 260 }), // 520
  look('phoenix', 'Phoenix', 'sticker-26.webp', { road: true }),
  look('missile', 'Missile', 'sticker-84.webp', { destroyed: 9000 }), // 529
  look('sabretooth', 'Sabre-tooth', 'sticker-85.webp', { battles: 540 }), // 540
  look('anvil', 'Anvil', 'sticker-86.webp', { won: 275 }), // 550
  look('crown', 'Crown', 'sticker-12.webp', { road: true }),
  look('warhorse', 'Warhorse', 'sticker-87.webp', { destroyed: 9800 }), // 576
  look('blast', 'Blast', 'sticker-88.webp', { battles: 590 }), // 590
  look('axes', 'Battle axes', 'sticker-89.webp', { won: 300 }), // 600
  look('knight', 'Knight', 'sticker-90.webp', { road: true }),
  look('spartan', 'Spartan', 'sticker-91.webp', { battles: 630 }), // 630
  look('samurai', 'Samurai', 'sticker-92.webp', { road: true }),
  look('boar', 'Boar', 'sticker-93.webp', { destroyed: 11300 }), // 665
  look('dragon', 'Dragon', 'sticker-25.webp', { won: 340 }), // 680
  look('griffin', 'Griffin', 'sticker-94.webp', { road: true }),
  look('goldeagle', 'Golden eagle', 'sticker-95.webp', { road: true }),
  look('goldsword', 'Golden sword', 'sticker-96.webp', { destroyed: 13200 }), // 776
  look('warlord', 'Warlord', 'sticker-97.webp', { battles: 810 }), // 810
  look('titan', 'Titan', 'sticker-98.webp', { won: 420 }), // 840
  look('valkyrie', 'Valkyrie', 'sticker-99.webp', { destroyed: 15600 }), // 918
  look('goldtank', 'Golden tank', 'sticker-100.webp', { battles: 1000 }), // 1000
  // #472: of this game itself: one for each unit, and the enemy HQ (Dry River, the valley, stands above at 100 battles)
  look('roadhare', 'Road hare', 'sticker-101.webp', { wonWith: 5, kind: 'buggy' }),
  look('flanker', 'Flanker', 'sticker-102.webp', { wonWith: 5, kind: 'light' }),
  look('tubebeetle', 'Tube beetle', 'sticker-103.webp', { wonWith: 5, kind: 'mortar' }),
  look('longshot', 'Long shot', 'sticker-104.webp', { wonWith: 5, kind: 'lynx' }),
  look('redgaze', 'Red gaze', 'sticker-105.webp', { wonWith: 5, kind: 'laser' }),
  look('ironbison', 'Iron bison', 'sticker-106.webp', { wonWith: 5, kind: 'heavy' }),
  look('ironhorn', 'Ironhorn', 'sticker-107.webp', { wonWith: 5, kind: 'breaker' }),
  look('coil', 'Coil', 'sticker-108.webp', { wonWith: 5, kind: 'atgm' }),
  look('shellcatcher', 'Shell catcher', 'sticker-109.webp', { wonWith: 5, kind: 'airdefence' }),
  look('longbeak', 'Long beak', 'sticker-110.webp', { wonWith: 5, kind: 'howitzer' }),
  look('dronehawk', 'Drone hawk', 'sticker-111.webp', { wonWith: 5, kind: 'uav' }),
  look('nightwatch', 'Night watch', 'sticker-112.webp', { wonWith: 5, kind: 'radar' }),
  look('steelwing', 'Steel wing', 'sticker-113.webp', { wonWith: 5, kind: 'bomber' }),
  look('stingrack', 'Sting rack', 'sticker-114.webp', { wonWith: 5, kind: 'artillery' }),
  look('hqdown', 'HQ down', 'sticker-115.webp', { hqs: 10 }),
  look('dryriver', 'Dry River', 'sticker-116.webp', { battles: 100 }), // 100; at the end, as every new look (KNOWN_BEFORE)
  look('foxfire', 'Foxfire', 'sticker-117.webp', { wonWith: 5, kind: 'raider' }), // #486; the next unit's below it
  look('dugin', 'Dug in', 'sticker-118.webp', { wonWith: 5, kind: 'picket' }), // #431
  look('roar', 'Roar', 'sticker-119.webp', { wonWith: 5, kind: 'superheavy' }), // #433
]);

export const CAMOS = Object.freeze([
  look('woodland', 'Woodland', 'camo-1.webp', { start: true }, ['#4a5a3e', '#3f4c51', '#21282a']),
  look('desert', 'Desert', 'camo-2.webp', { road: true }, ['#b09a6e', '#8d7148', '#5f4c36']),
  look('ocean', 'Ocean', 'camo-16.webp', { battles: 15 }, ['#0f6e8c', '#3fb0c9', '#0a2f3d'], 'digital'), // 15 (#313)
  look('fleck', 'Fleck', 'camo-26.webp', { road: true }, ['#7e9046', '#4a3a26', '#14160f'], 'fleck'), // #331
  look('snow', 'Snow', 'camo-3.webp', { road: true }, ['#d4dadc', '#97a0a6', '#555e64']),
  look('jungle', 'Jungle', 'camo-13.webp', { battles: 30 }, ['#4f8a2a', '#a8c84e', '#1a2e12'], 'digital'), // 30 (#311)
  look('brush', 'Brushstroke', 'camo-27.webp', { won: 20 }, ['#c8b080', '#2a2a22', '#8a4a2a'], 'brushstroke'), // 40 (#331)
  look('city', 'City', 'camo-4.webp', { road: true }, ['#777c7b', '#54595b', '#2e3235']),
  look('swamp', 'Swamp', 'camo-5.webp', { road: true }, ['#616d3b', '#887848', '#333b1d']),
  look('urban', 'Urban', 'camo-28.webp', { destroyed: 1200 }, ['#b4b8bb', '#4a5058', '#1a1c1e'], 'urban'), // 70 (#331)
  look('ice', 'Ice', 'camo-17.webp', { won: 45 }, ['#7fd0e8', '#2f8fbf', '#163a55'], 'digital'), // 90 (#313)
  look('dune', 'Dune', 'camo-29.webp', { road: true }, ['#e3c48e', '#c2965a', '#8a6236'], 'ripple'), // #331
  look('night', 'Night', 'camo-6.webp', { won: 60 }, ['#3a465b', '#242d3f', '#647389']), // 120
  look('arctic', 'Arctic', 'camo-30.webp', { road: true }, ['#f0f4f6', '#c9d6de', '#5a6e7c'], 'fleck'), // #331
  look('zebra', 'Zebra', 'camo-18.webp', { destroyed: 2700 }, ['#ecebe6', '#151515', '#151515'], 'tiger'), // 160 (#313)
  look('storm', 'Storm', 'camo-31.webp', { destroyed: 3050 }, ['#6a5a7e', '#2a2238', '#d8d0e8'], 'brushstroke'), // 180 (#331)
  look('rust', 'Rust', 'camo-7.webp', { road: true }, ['#925c3b', '#623a27', '#372721']),
  look('splinter', 'Splinter', 'camo-32.webp', { road: true }, ['#4a5a3a', '#8a6a3a', '#e8d8a8'], 'splinter'), // #331
  look('toxic', 'Toxic', 'camo-19.webp', { road: true, won: 125 }, ['#c8e01e', '#2b2f12', '#7a8a10'], 'tiger'), // 250 (#313)
  look('hive', 'Hive', 'camo-33.webp', { road: true }, ['#c08418', '#3a2a10', '#f0d060'], 'hex'), // #331
  look('crimson', 'Crimson', 'camo-14.webp', { battles: 300 }, ['#7a2e28', '#4a2522', '#1d1515'], 'splinter'), // 300 (#311)
  look('brick', 'Brick', 'camo-34.webp', { destroyed: 5300 }, ['#8a2e22', '#d8c8b0', '#3a1a14'], 'urban'), // 312 (#331)
  look('shadow', 'Shadow', 'camo-8.webp', { road: true }, ['#2c3033', '#3f4346', '#1a1d1e']),
  look('leopard', 'Leopard', 'camo-35.webp', { road: true, battles: 330 }, ['#d2a860', '#7a5230', '#141010'], 'leopard'), // 330 (#331)
  look('navy', 'Navy', 'camo-36.webp', { road: true }, ['#1d2b45', '#d8dde2', '#5a6f8f'], 'dazzle'), // #331
  look('panther', 'Pink panther', 'camo-20.webp', { destroyed: 5900 }, ['#e05a9b', '#9e2f69', '#2a1420'], 'splinter'), // 347 (#313)
  look('meadow', 'Meadow', 'camo-9.webp', { destroyed: 6200 }, ['#aeb097', '#6f7c61', '#43503e']), // 365
  look('carbon', 'Carbon', 'camo-37.webp', { road: true }, ['#1e1f21', '#3c3e40', '#b0b4b8'], 'hex'), // #331
  look('dazzle', 'Dazzle', 'camo-21.webp', { road: true, battles: 400 }, ['#e8e2d0', '#2b2b2b', '#b5452f'], 'dazzle'), // 400 (#313)
  look('reef', 'Reef', 'camo-38.webp', { battles: 410 }, ['#1f9aa0', '#0c3c4c', '#f0b060'], 'ripple'), // 410 (#331)
  look('savanna', 'Savanna', 'camo-10.webp', { won: 215 }, ['#b9a17b', '#7c816a', '#514638']), // 430
  look('snowleopard', 'Snow leopard', 'camo-39.webp', { won: 220 }, ['#e0d8c4', '#8a7a60', '#1a1612'], 'leopard'), // 440 (#331)
  look('neon', 'Neon', 'camo-22.webp', { won: 230 }, ['#1b1b22', '#39ff14', '#0e7a0a'], 'digital'), // 460 (#313)
  look('mars', 'Mars', 'camo-40.webp', { destroyed: 8100 }, ['#c25a28', '#6a1e10', '#f0a050'], 'digital'), // 476 (#331)
  look('forest', 'Forest', 'camo-11.webp', { battles: 490 }, ['#57614d', '#aca88f', '#282f27']), // 490
  look('lava', 'Lava', 'camo-23.webp', { road: true }, ['#1c1412', '#ff5a1f', '#ffb347'], 'tiger'), // #313
  look('glacier', 'Glacier', 'camo-41.webp', { road: true }, ['#6ab0d8', '#d8eef8', '#1e4a68'], 'splinter'), // #331
  look('harbour', 'Harbour', 'camo-12.webp', { destroyed: 9500 }, ['#7a8595', '#465465', '#c5ccd5']), // 559
  look('wasp', 'Wasp', 'camo-42.webp', { won: 295 }, ['#f0c818', '#141414', '#5a4a10'], 'tiger'), // 590 (#331)
  look('tiger', 'Tiger', 'camo-15.webp', { road: true }, ['#c27a2c', '#d9c08a', '#231c17'], 'tiger'), // #311
  look('violet', 'Violet', 'camo-43.webp', { destroyed: 11000 }, ['#4b2a6b', '#8a5ac8', '#1a0f26'], 'digital'), // 647 (#331)
  look('royal', 'Royal', 'camo-24.webp', { road: true }, ['#2a2f7a', '#d9b44a', '#12153a'], 'dazzle'), // #313
  look('blood', 'Blood', 'camo-44.webp', { road: true }, ['#5a0f14', '#1a0a0c', '#a0202a'], 'tiger'), // #331
  look('gold', 'Gold', 'camo-25.webp', { road: true }, ['#c9a23a', '#8a6a1e', '#f0d77a'], 'splinter'), // #313
  look('sunset', 'Sunset', 'camo-45.webp', { won: 485 }, ['#5a2a6a', '#f07a2a', '#f2d26a'], 'dazzle'), // 970 (#331)
  // #472: 25 more, from sober to special; ten on the rank road, fifteen for sale
  look('drybed', 'Dry bed', 'camo-46.webp', { price: 150, from: 3 }, ['#cd9b6f', '#d59e6a', '#4e250d'], 'cracked'),
  look('drizzle', 'Drizzle', 'camo-47.webp', { road: true }, ['#4e554a', '#9e978f', '#b5b4a5'], 'rain'), // at 1250
  look('patchwork', 'Patchwork', 'camo-48.webp', { price: 300, from: 4 }, ['#834325', '#7da2a9', '#141616'], 'plates'),
  look('burnt', 'Burnt out', 'camo-49.webp', { price: 450, from: 5 }, ['#6b7058', '#2b211b', '#a8532a'], 'scorched'),
  look('arrowhead', 'Arrowhead', 'camo-50.webp', { road: true }, ['#5a5f45', '#34382a', '#d0c090'], 'chevron'), // at 3070
  look('rattler', 'Rattler', 'camo-51.webp', { price: 650, from: 6 }, ['#c8b48c', '#6a4428', '#ece2c4'], 'diamond'),
  look('chart', 'Chart', 'camo-52.webp', { road: true }, ['#b9cc8a', '#ded6ae', '#8a5228'], 'contour'), // at 3950
  look('patina', 'Patina', 'camo-53.webp', { price: 900, from: 7 }, ['#58b096', '#7a4a2a', '#2c2018'], 'scorched'),
  look('fjord', 'Fjord', 'camo-54.webp', { road: true }, ['#31505c', '#5f8a90', '#e6eee8'], 'contour'), // at 4960
  look('giraffe', 'Giraffe', 'camo-55.webp', { price: 1100, from: 8 }, ['#b06a2a', '#8e4f1e', '#f0e0b8'], 'cracked'),
  look('regatta', 'Regatta', 'camo-56.webp', { price: 1300, from: 9 }, ['#e8e4d8', '#1f6f78', '#e0602c'], 'chevron'),
  look('reptile', 'Reptile', 'camo-57.webp', { road: true }, ['#2f5a24', '#6f8f2a', '#0c140a'], 'scales'), // at 6350
  look('nightfall', 'Nightfall', 'camo-58.webp', { price: 1500, from: 10 }, ['#e07a3a', '#8a3a6a', '#14162c'], 'fade'),
  look('jade', 'Jade', 'camo-59.webp', { price: 1800, from: 11 }, ['#2f9a6a', '#1c6a4a', '#e0f4d8'], 'veins'),
  look('frostbite', 'Frostbite', 'camo-60.webp', { road: true }, ['#0d172c', '#295f7c', '#8de4ff'], 'cracked'), // at 8750
  look('harlequin', 'Harlequin', 'camo-61.webp', { price: 2100, from: 11 }, ['#7a1f6a', '#e8dcc0', '#1a1418'], 'diamond'),
  look('peacock', 'Peacock', 'camo-62.webp', { price: 2400, from: 12 }, ['#0b6a6e', '#1a3f9a', '#e0b83a'], 'scales'),
  look('thunder', 'Thunder', 'camo-63.webp', { road: true }, ['#2a3f9a', '#16204e', '#f0f6ff'], 'veins'), // at 10800
  look('koi', 'Koi', 'camo-64.webp', { price: 2800, from: 13 }, ['#f0ece0', '#e2572b', '#2a2a30'], 'scales'),
  look('galaxy', 'Galaxy', 'camo-65.webp', { price: 3300, from: 13 }, ['#130f2e', '#3c2375', '#f3eeff'], 'stars'),
  look('magma', 'Magma', 'camo-66.webp', { road: true }, ['#3a1c16', '#54281c', '#ff6a1a'], 'cracked'), // at 13200
  look('hotrod', 'Hot rod', 'camo-67.webp', { price: 4000, from: 14 }, ['#1565b0', '#f0501c', '#ffe070'], 'flames'),
  look('ghostfire', 'Ghost fire', 'camo-68.webp', { road: true }, ['#14181c', '#2aa8a0', '#c8fff0'], 'flames'), // at 15300
  look('onyx', 'Onyx', 'camo-69.webp', { road: true }, ['#0c0c0f', '#1f1f27', '#e0b448'], 'veins'), // at 16100
  look('wyvern', 'Wyvern', 'camo-70.webp', { price: 6000, from: 15 }, ['#8a1420', '#c8302c', '#e0b040'], 'scales'),
]);

const index = (list) => new Map(list.map((l) => [l.id, l]));
const stickers = index(STICKERS), camos = index(CAMOS);
/** The sticker or camo with this id, or null. */
export const stickerOf = (id) => stickers.get(id) ?? null;
export const camoOf = (id) => camos.get(id) ?? null;
/** The shader's index of the camo's shape (CAMO_SHAPES): 0 for none or an unknown id. */
export const camoShape = (id) => Math.max(0, CAMO_SHAPES.indexOf(camoOf(id)?.shape ?? ''));

/** The rank points at which look `look` opens on the road of `stops` (the catalog's; without it the defaults), or null when it is not on it. */
export function roadPoints(look, stops = STOPS) {
  const list = stickers.get(look.id) === look ? 'stickers' : 'camos', stop = stopOfLook(list, look.id);
  return stop ? (stops.find((s) => s.id === stop.id) ?? stop).points : null;
}

/** The deed that also gives a look of the road (#487), as a rule of its own: {battles: 180}; null for every other look. */
export function deedOf(look) {
  const { road, ...deed } = look.get;
  return road && Object.keys(deed).length ? deed : null;
}

/**
 * {what, have, need} of a look's rule for a player's rank points `rp`, `stats` {battles, won, destroyed} and `counts` {hqs, wonWith: {kind: n}}
 * ("6 of 10"); a start look needs nothing, one that is for sale is never met by playing. A look with two sources: the road's, with the deed's {what, have, need} in `or`.
 */
export function lookProgress(look, { rp = 0, stats = {}, counts = {} }, stops = STOPS) {
  const [what] = Object.keys(look.get), deed = deedOf(look);
  if (what === 'start') return { what, have: 0, need: 0 };
  if (what === 'road') return { what, have: rp, need: roadPoints(look, stops) ?? Infinity, ...(deed && { or: lookProgress({ ...look, get: deed }, { stats, counts }) }) };
  if (what === 'price') return { what, have: 0, need: Infinity };
  if (what === 'wonWith') return { what, have: counts?.wonWith?.[look.get.kind] ?? 0, need: look.get.wonWith };
  return { what, have: (what === 'hqs' ? counts?.hqs : stats[what]) ?? 0, need: look.get[what] };
}

/** Whether the rule of `look` is met. (What a player has is `player.stickers` and `player.camos`: those never close again.) */
export function lookMet(look, player, stops = STOPS) {
  const { have, need, or } = lookProgress(look, player, stops);
  return have >= need || (!!or && or.have >= or.need);
}

/** The number of a look's picture (sticker-<n>.webp, camo-<n>.webp: the source's number in art/brand-v2/img). */
export const fileNumber = (look) => Number(/-(\d+)\./.exec(look.file)[1]);
/** The picture of a look for a tile of a list (40 px): an insignia has a small one for it (#486), a camo is small as it is. */
export const tilePicture = (look) => `assets/ui/journey/${look.tones ? '' : 'small/'}${look.file}`;
/** The cells of sticker `id` in the stickers' atlas (tools/images/sticker_atlas.py): {colour, mono}, or null for an unknown id. The marks are its lower half. */
export function stickerCells(id) {
  const s = stickerOf(id);
  if (!s) return null;
  const n = fileNumber(s);
  return { colour: n - 1, mono: STICKER_GRID[0] * STICKER_GRID[1] / 2 + n - 1 };
}

// ---- the battle's looks (#275) ----
// Both players see both looks; when the two camos are too alike to tell the sides apart, the server changes one: the clash rule of #124,
// decided once by the server so that both screens show the same. Too alike: tone by tone, the OKLab distance (lightness and colour) of the
// two camos' tones weighted by the share of the unit each covers (CAMO_AREA, as src/render/camo_tones.js paints it) is below CLASH: the same camo or a near
// twin (the three sand ones; Woodland and Shadow; Swamp and Forest), a handful of the pairs (16 of the 2,415 since #472, with the pairs
// just over the old limit of 0.09). Then one side shows another camo, clearly different from the other side's (at
// least CLEAR) and, where it can be, one of its own (#456): side 1 one of its own; has it none, side 0 one of its own; have neither (two new
// players), side 1 is lent a plain one (LENT), never a camo that is a prize. Of several the nearest to the one it picked. What it shows in one
// battle is not what it has; J07 tells the player whose camo changed, and nobody else. A changed side also gets a second cue (`mark`): its side
// plates show the side's own one-colour emblem (DEFAULT_LOGOS, battle_looks.js) in place of its sticker's. The stickers stay: the same sticker
// is allowed when the camos differ (#124: the same emblem when the colours differ). A look the game does not know (an older or newer page) is
// the first sticker or camo.

/** The share of a unit's painted area each tone covers (src/render/camo_tones.js AREA, paint_mask.py). */
export const CAMO_AREA = [0.45, 0.35, 0.2];
/** Below this OKLab distance two camos are too alike (the same one, or a near twin). */
export const CLASH = 0.093; // 0.09 until #472: Dry bed and Tiger (0.0922) and Drizzle and Splinter (0.0925) are hard to tell apart in a battle
/** A camo shown in place of a clashing one is at least this far from the other side's: clearly different, not just over the line. */
export const CLEAR = 0.18;

/** What a side without a clear camo of its own is lent for one battle: the plain camos of the first three ranks. One of them is clear of every camo there is (tests/journey_looks.test.js). */
export const LENT = Object.freeze(['woodland', 'desert', 'snow']);

const toLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const linear = (hex) => { const n = parseInt(hex.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => toLinear(v / 255)); };
function oklab([r, g, b]) {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
const lab = (hex) => oklab(linear(hex));
const TONES = new Map([...camos.values()].map((c) => [c.id, c.tones.map(lab)]));

/**
 * How far apart camos `a` and `b` (ids) look on a unit: tone by tone (the large one with the large one: each covers the same share of
 * the unit, CAMO_AREA), the OKLab distance of the two tones (lightness and colour), weighted by that share.
 */
export function camoDistance(a, b) {
  const p = TONES.get(camoOf(a)?.id ?? CAMOS[0].id), q = TONES.get(camoOf(b)?.id ?? CAMOS[0].id);
  return p.reduce((sum, t, k) => sum + CAMO_AREA[k] * Math.hypot(t[0] - q[k][0], t[1] - q[k][1], t[2] - q[k][2]), 0);
}

/** What an app from before #472 knows: the first so many of CAMOS and STICKERS. New ones go at the end, so the numbers say which ones a page has. */
export const KNOWN_BEFORE = Object.freeze({ camos: 45, insignia: 100 });
/** What a page of now knows; it says so in its hello. */
export const KNOWN = Object.freeze({ camos: CAMOS.length, insignia: STICKERS.length });
/** What all of `list` [{camos, insignia}] know: the least of each. */
export const leastKnown = (list) => ({ camos: Math.min(KNOWN.camos, ...list.map((k) => k.camos)), insignia: Math.min(KNOWN.insignia, ...list.map((k) => k.insignia)) });
/**
 * The look {sticker, camo, camos} for a battle in which a page knows no more than `known` (an app that has not renewed itself yet): a newer camo is
 * the nearest one it knows and a newer insignia the plain first one (the Anchor), on the units and before the battle, so both screens show the
 * same and the clash rule below holds. The same object when nothing changes.
 */
export function knownTo(l, known = KNOWN) {
  if (known.camos >= KNOWN.camos && known.insignia >= KNOWN.insignia) return l;
  const ids = CAMOS.slice(0, known.camos).map((c) => c.id), out = { ...l, ...(l.camos && { camos: l.camos.filter((id) => ids.includes(id)) }) };
  if (camoOf(l.camo) && !ids.includes(l.camo)) out.camo = ids.toSorted((x, y) => camoDistance(x, l.camo) - camoDistance(y, l.camo))[0];
  if (STICKERS.findIndex((x) => x.id === l.sticker) >= known.insignia) out.sticker = STICKERS[0].id;
  return out;
}

/** A look as a battle shows it: known ids only. */
export const knownLook = (l) => ({ sticker: stickerOf(l?.sticker)?.id ?? STICKERS[0].id, camo: camoOf(l?.camo)?.id ?? CAMOS[0].id });

/** The camo of `ids` that is clearly different from the other side's `other` and nearest to the worn one, or null. */
const clearOf = (ids, worn, other) => CAMOS.map((c) => c.id).filter((id) => ids?.includes(id) && camoDistance(id, other) >= CLEAR)
  .sort((x, y) => camoDistance(x, worn) - camoDistance(y, worn))[0] ?? null;

/**
 * The looks a battle shows, by side, after the clash rule: [{sticker, camo, mark?}, {sticker, camo, mark?}] from each side's own `[a, b]`
 * ({sticker, camo, camos?}: camos, the ones that side has). At most one side changes, and `mark` goes with it.
 */
export function battleLooks([a, b]) {
  const one = knownLook(a), two = knownLook(b);
  if (camoDistance(one.camo, two.camo) >= CLASH) return [one, two];
  const own1 = clearOf(b?.camos, two.camo, one.camo), own0 = own1 ? null : clearOf(a?.camos, one.camo, two.camo);
  if (own0) return [{ ...one, camo: own0, mark: true }, two];
  return [one, { ...two, camo: own1 ?? clearOf(LENT, two.camo, one.camo), mark: true }];
}
