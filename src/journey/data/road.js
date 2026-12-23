// The rank road (#452, #453): the ranks and the small stops between them, and what each gives, once and for good. Data only, shared by the
// page and the server; /admin changes the numbers (progress.js TUNING), the server pays (server/journey/players.js). Why each thing stands
// where it does: wiki, Spec-2026-12-23-rank-road.
//
//   {id, points, rank?, units?, camos?, stickers?, parts?}
//     id        fixed for ever: the server remembers by it which stops a player was paid (players.stops) and /admin keeps its numbers by it. Never
//               reuse the id of a stop that was live. Who is past a new one already gets its units and looks, not its parts.
//     points    rank points; two stops may share them. The order in this list does not matter
//     rank      the rank's name for one of the big stops: the ranks' ids are 1, 2, ... in the order of their points here (ranks.js)
//     units     kinds of src/sim/kinds.js: given free, or for sale from here on when progress.js gives the kind a price. A kind that does
//               not exist yet waits until it does
//     camos, stickers   ids of looks.js, whose own rule there is `get: {road: true}`
//     parts     paid once
// To add something to the road: a line here (and the look in looks.js). Nothing else.

const stop = (s) => Object.freeze(s);

export const STOPS = Object.freeze([
  { id: 'rookie', points: 0, rank: 'Rookie', units: ['buggy', 'light', 'mortar'], camos: ['woodland'], stickers: ['anchor', 'mountain', 'bolt', 'star', 'crosshair', 'shield'] },
  { id: 'parts-20', points: 20, parts: 100 },
  { id: 'gunner', points: 40, rank: 'Gunner', units: ['lynx'], camos: ['desert'] },
  { id: 'chevrons', points: 70, stickers: ['chevrons'] },
  { id: 'corporal', points: 100, rank: 'Corporal', units: ['laser'], camos: ['snow'] },
  { id: 'parts-150', points: 150, parts: 150 },
  { id: 'shell', points: 200, stickers: ['shell'] },
  { id: 'swamp', points: 260, camos: ['swamp'] },
  { id: 'binoculars', points: 310, stickers: ['binoculars'] },
  { id: 'sergeant', points: 350, rank: 'Sergeant', units: ['heavy'], camos: ['city'] },
  { id: 'parts-410', points: 410, parts: 150 },
  { id: 'cannons', points: 470, stickers: ['cannons'] },
  { id: 'parts-530', points: 530, parts: 200 },
  { id: 'demolisher', points: 600, rank: 'Demolisher', units: ['breaker'], camos: ['rust'] },
  { id: 'grenade', points: 660, stickers: ['grenade'] },
  { id: 'shadow', points: 740, camos: ['shadow'] },
  { id: 'wolf', points: 820, stickers: ['wolf'] },
  { id: 'marine', points: 900, rank: 'Marine', units: ['atgm'], camos: ['fleck'] },
  { id: 'bayonet', points: 1050, stickers: ['bayonet'] },
  { id: 'parts-1250', points: 1250, parts: 200 },
  { id: 'dune', points: 1450, camos: ['dune'] },
  { id: 'parts-1650', points: 1650, parts: 200 },
  { id: 'scorpion', points: 1850, stickers: ['scorpion'] },
  { id: 'commander', points: 2000, rank: 'Commander', units: ['airdefence'], camos: ['splinter'] },
  { id: 'parts-2250', points: 2250, parts: 250 },
  { id: 'tank', points: 2550, stickers: ['tank'] },
  { id: 'parts-2850', points: 2850, parts: 250 },
  { id: 'fist', points: 3150, stickers: ['fist'] },
  { id: 'lieutenant', points: 3500, rank: 'Lieutenant', units: ['howitzer'], camos: ['arctic'] },
  { id: 'map', points: 3700, stickers: ['map'] },
  { id: 'parts-3950', points: 3950, parts: 250 },
  { id: 'gunship', points: 4220, stickers: ['gunship'] },
  { id: 'ace', points: 4500, rank: 'Ace', units: ['uav'], camos: ['glacier'] },
  { id: 'goggles', points: 4700, stickers: ['goggles'] },
  { id: 'parts-4960', points: 4960, parts: 300 },
  { id: 'medal', points: 5230, stickers: ['medal'] },
  { id: 'captain', points: 5500, rank: 'Captain', units: ['radar'], camos: ['navy'] },
  { id: 'radar', points: 5900, stickers: ['radar'] },
  { id: 'parts-6350', points: 6350, parts: 500 },
  { id: 'hive', points: 6800, camos: ['hive'] },
  { id: 'parts-7200', points: 7200, parts: 500 },
  { id: 'eagle', points: 7600, stickers: ['eagle'] },
  { id: 'spy', points: 8000, rank: 'Spy', units: ['bomber'], camos: ['carbon'] },
  { id: 'bat', points: 8350, stickers: ['bat'] },
  { id: 'parts-8750', points: 8750, parts: 400 },
  { id: 'moonwolf', points: 9150, stickers: ['moonwolf'] },
  { id: 'parts-9550', points: 9550, parts: 400 },
  { id: 'major', points: 10000, rank: 'Major', camos: ['tiger'], parts: 1000 },
  { id: 'laurel', points: 10400, stickers: ['laurel'] },
  { id: 'parts-10800', points: 10800, parts: 400 },
  { id: 'lava', points: 11200, camos: ['lava'] },
  { id: 'lion', points: 11600, stickers: ['lion'] },
  { id: 'colonel', points: 12000, rank: 'Colonel', units: ['artillery'], camos: ['blood'] },
  { id: 'parts-12400', points: 12400, parts: 500 },
  { id: 'knight', points: 12800, stickers: ['knight'] },
  { id: 'parts-13200', points: 13200, parts: 500 },
  { id: 'phoenix', points: 13650, stickers: ['phoenix'] },
  { id: 'parts-14050', points: 14050, parts: 500 },
  { id: 'brigadier', points: 14500, rank: 'Brigadier', camos: ['royal'], parts: 1500 },
  { id: 'griffin', points: 14900, stickers: ['griffin'] },
  { id: 'parts-15300', points: 15300, parts: 500 },
  { id: 'samurai', points: 15700, stickers: ['samurai'] },
  { id: 'parts-16100', points: 16100, parts: 500 },
  { id: 'crown', points: 16550, stickers: ['crown'] },
  { id: 'general', points: 17000, rank: 'General', camos: ['gold'], stickers: ['goldeagle'], parts: 2000 },
].map(stop));

/** After the highest rank: `parts` every `step` rank points, without end. */
export const LOOP = Object.freeze({ step: 300, parts: 200 });

/** What a stop can give besides parts: the lists of a stop, which are those of a Player too. */
export const GIVES = Object.freeze(['units', 'stickers', 'camos']);

const at = new Map(STOPS.flatMap((s) => ['stickers', 'camos'].flatMap((list) => (s[list] ?? []).map((id) => [`${list} ${id}`, s]))));
/** The stop that gives look `id` ('stickers' | 'camos'), or null. */
export const stopOfLook = (list, id) => at.get(`${list} ${id}`) ?? null;
