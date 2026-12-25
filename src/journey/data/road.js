// The rank road (#452, #453): the ranks and the small stops between them; players read "Tour of Duty" (#487), and what each gives, once and for good. Data only, shared by the
// page and the server; /admin changes the numbers (progress.js TUNING), the server pays (server/journey/players.js). Why each thing stands
// where it does: wiki, Spec-2026-12-23-rank-road.
//
//   {id, points, rank?, units?, camos?, stickers?, emotes?, parts?}
//     id        fixed for ever: the server remembers by it which stops a player was paid (players.stops) and /admin keeps its numbers by it. Never
//               reuse the id of a stop that was live. Who is past a new one already gets its units and looks, not its parts.
//               The number in an id is where the stop once stood: #472 moved parts-1650 to make room for a camo.
//               Gone, and never to be used again: parts-7200, parts-9550, parts-12400, parts-14050 (#487: looks in their place)
//     points    rank points; two stops may share them. The order in this list does not matter
//     rank      the rank's name for one of the big stops: the ranks' ids are 1, 2, ... in the order of their points here (ranks.js)
//     units     kinds of src/sim/kinds.js: given to who passes it (#487: no unit is for sale). A kind that does
//               not exist yet waits until it does
//     camos, stickers   ids of looks.js, whose own rule there is `get: {road: true}`, with a deed beside it when that gives the look too
//     emotes    ids of emotes.js (#503); who passed the stop has them, nothing else is kept
//     parts     paid once
// To add something to the road: a line here (and the look in looks.js). Nothing else.

const stop = (s) => Object.freeze(s);

export const STOPS = Object.freeze([
  { id: 'rookie', points: 0, rank: 'Rookie', units: ['buggy', 'light', 'mortar'], camos: ['woodland'], stickers: ['anchor', 'mountain', 'bolt', 'star', 'crosshair', 'shield'] },
  { id: 'parts-20', points: 20, parts: 100 },
  { id: 'gunner', points: 40, rank: 'Gunner', units: ['lynx'], camos: ['desert'] },
  { id: 'chevrons', points: 70, stickers: ['chevrons'] },
  { id: 'corporal', points: 100, rank: 'Corporal', units: ['laser'], camos: ['snow'] },
  { id: 'locked-on', points: 130, emotes: ['locked'] },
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
  { id: 'crushed', points: 1150, emotes: ['crushed'] },
  { id: 'drizzle', points: 1250, camos: ['drizzle'] },
  { id: 'armadillo', points: 1350, units: ['picket'] },
  { id: 'parts-1650', points: 1450, parts: 200 },
  { id: 'dune', points: 1650, camos: ['dune'] },
  { id: 'scorpion', points: 1850, stickers: ['scorpion'] },
  { id: 'commander', points: 2000, rank: 'Commander', units: ['airdefence'], camos: ['splinter'] },
  { id: 'parts-2250', points: 2250, parts: 250 },
  { id: 'tank', points: 2550, stickers: ['tank'] },
  { id: 'fox', points: 2850, units: ['raider'] },
  { id: 'arrowhead', points: 3070, camos: ['arrowhead'] },
  { id: 'fist', points: 3290, stickers: ['fist'] },
  { id: 'lieutenant', points: 3500, rank: 'Lieutenant', units: ['howitzer'], camos: ['arctic'] },
  { id: 'map', points: 3700, stickers: ['map'] },
  { id: 'chart', points: 3950, camos: ['chart'] },
  { id: 'iron-skull', points: 4100, emotes: ['skull'] },
  { id: 'gunship', points: 4220, stickers: ['gunship'] },
  { id: 'ace', points: 4500, rank: 'Ace', units: ['uav'], camos: ['glacier'] },
  { id: 'goggles', points: 4700, stickers: ['goggles'] },
  { id: 'fjord', points: 4960, camos: ['fjord'] },
  { id: 'medal', points: 5230, stickers: ['medal'] },
  { id: 'captain', points: 5500, rank: 'Captain', units: ['radar'], camos: ['navy'] },
  { id: 'radar', points: 5900, stickers: ['radar'] },
  { id: 'reptile', points: 6350, camos: ['reptile'] },
  { id: 'owl', points: 6800, stickers: ['owl'] },
  { id: 'hive', points: 7200, camos: ['hive'] },
  { id: 'eagle', points: 7600, stickers: ['eagle'] },
  { id: 'spy', points: 8000, rank: 'Spy', units: ['bomber'], camos: ['carbon'] },
  { id: 'bat', points: 8350, stickers: ['bat'] },
  { id: 'frostbite', points: 8750, camos: ['frostbite'] },
  { id: 'moonwolf', points: 9150, stickers: ['moonwolf'] },
  { id: 'toxic', points: 9550, camos: ['toxic'] },
  { id: 'major', points: 10000, rank: 'Major', units: ['airstrike'], camos: ['tiger'] },
  { id: 'laurel', points: 10400, stickers: ['laurel'] },
  { id: 'thunder', points: 10800, camos: ['thunder'] },
  { id: 'lion', points: 11200, stickers: ['lion'] },
  { id: 'lava', points: 11600, camos: ['lava'] },
  { id: 'colonel', points: 12000, rank: 'Colonel', units: ['artillery'], camos: ['blood'] },
  { id: 'leopard', points: 12400, camos: ['leopard'] },
  { id: 'knight', points: 12800, stickers: ['knight'] },
  { id: 'magma', points: 13200, camos: ['magma'] },
  { id: 'phoenix', points: 13650, stickers: ['phoenix'] },
  { id: 'dazzle', points: 14050, camos: ['dazzle'] },
  { id: 'brigadier', points: 14500, rank: 'Brigadier', units: ['superheavy'], camos: ['royal'], parts: 750 },
  { id: 'griffin', points: 14900, stickers: ['griffin'] },
  { id: 'ghostfire', points: 15300, camos: ['ghostfire'] },
  { id: 'samurai', points: 15700, stickers: ['samurai'] },
  { id: 'onyx', points: 16100, camos: ['onyx'] },
  { id: 'crown', points: 16550, stickers: ['crown'] },
  { id: 'general', points: 17000, rank: 'General', camos: ['gold'], stickers: ['goldeagle'], parts: 1000 },
].map(stop));

/** After the highest rank: `parts` every `step` rank points, without end. */
export const LOOP = Object.freeze({ step: 300, parts: 100 });

/** What a stop can give besides parts: the lists of a stop, which are those of a Player too. */
export const GIVES = Object.freeze(['units', 'stickers', 'camos', 'emotes']);

const at = new Map(STOPS.flatMap((s) => ['stickers', 'camos'].flatMap((list) => (s[list] ?? []).map((id) => [`${list} ${id}`, s]))));
/** The stop that gives look `id` ('stickers' | 'camos'), or null. */
export const stopOfLook = (list, id) => at.get(`${list} ${id}`) ?? null;
