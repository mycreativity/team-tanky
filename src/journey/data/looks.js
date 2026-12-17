// The stickers and camos of the player journey (#268): what there is and how each one opens. Pure data and small rules, shared by the
// page and the server; the server alone decides (server/journey/players.js opens them, once and for good).
//   {id, name, file, get}   `file` in assets/ui/journey/; its number is the one of the source in art/brand-v2/img (sticker-cut-<n>.png, camo-<n>.jpg)
//   get                     how it opens, exactly one of {start: true} | {rank: n} | {battles: n} | {won: n} | {destroyed: n}
// The lists are in the order in which a player earns them (J05a: yours first, then the locked ones in this order).
// Fixed by the design: the six start stickers and the first camo, Desert at rank 2, Wolf and Swamp at rank 4, Eagle at rank 8. The rest
// is spread so that something opens every 5 to 15 battles at first and every 50 to 100 later, and the last ones take over a thousand
// battles. The comments give the battle it opens at for a player who wins half of them, earns 15 rank points and destroys 8 units in
// each. The 8 was a guess: #270 measured about 19 per side in a 15-minute battle of the computer against itself (people may end sooner);
// the `destroyed` numbers were left as they are, for the owner to decide (wiki: Spec-2026-12-17-player-journey).

const look = (id, name, file, get) => Object.freeze({ id, name, file, get: Object.freeze(get) });

export const STICKERS = Object.freeze([
  look('anchor', 'Anchor', 'sticker-1.webp', { start: true }),
  look('mountain', 'Mountain', 'sticker-2.webp', { start: true }),
  look('bolt', 'Bolt', 'sticker-3.webp', { start: true }),
  look('star', 'Star', 'sticker-4.webp', { start: true }),
  look('crosshair', 'Crosshair', 'sticker-5.webp', { start: true }),
  look('shield', 'Shield', 'sticker-6.webp', { start: true }),
  look('flame', 'Flame', 'sticker-8.webp', { battles: 5 }), // 5
  look('skull', 'Skull', 'sticker-7.webp', { destroyed: 100 }), // 12
  look('paw', 'Paw', 'sticker-9.webp', { won: 10 }), // 20
  look('swords', 'Swords', 'sticker-11.webp', { battles: 40 }), // 40
  look('wolf', 'Wolf', 'sticker-10.webp', { rank: 4 }), // 60
  look('bull', 'Bull', 'sticker-13.webp', { destroyed: 600 }), // 75
  look('wheel', 'Winged wheel', 'sticker-18.webp', { battles: 100 }), // 100
  look('scorpion', 'Scorpion', 'sticker-20.webp', { rank: 5 }), // 133, with the unit of that name
  look('raven', 'Raven', 'sticker-21.webp', { won: 75 }), // 150
  look('grenade', 'Grenade', 'sticker-23.webp', { destroyed: 1500 }), // 190
  look('fist', 'Fist', 'sticker-17.webp', { rank: 6 }), // 233
  look('wrench', 'Wrench', 'sticker-24.webp', { battles: 260 }), // 260
  look('shark', 'Shark', 'sticker-15.webp', { won: 150 }), // 300
  look('cobra', 'Cobra', 'sticker-16.webp', { destroyed: 2700 }), // 340
  look('rhino', 'Rhino', 'sticker-19.webp', { won: 200 }), // 400
  look('tank', 'Tank', 'sticker-22.webp', { battles: 450 }), // 450
  look('eagle', 'Eagle', 'sticker-14.webp', { rank: 8 }), // 533
  look('mammoth', 'Mammoth', 'sticker-27.webp', { won: 300 }), // 600
  look('moonwolf', 'Night wolf', 'sticker-29.webp', { battles: 650 }), // 650
  look('kraken', 'Kraken', 'sticker-28.webp', { destroyed: 6000 }), // 750
  look('lion', 'Lion', 'sticker-30.webp', { rank: 9 }), // 800
  look('phoenix', 'Phoenix', 'sticker-26.webp', { won: 500 }), // 1000
  look('crown', 'Crown', 'sticker-12.webp', { rank: 10 }), // 1133
  look('dragon', 'Dragon', 'sticker-25.webp', { won: 750 }), // 1500
]);

export const CAMOS = Object.freeze([
  look('woodland', 'Woodland', 'camo-1.webp', { start: true }),
  look('desert', 'Desert', 'camo-2.webp', { rank: 2 }), // 7
  look('snow', 'Snow', 'camo-3.webp', { rank: 3 }), // 23
  look('city', 'City', 'camo-4.webp', { won: 25 }), // 50
  look('swamp', 'Swamp', 'camo-5.webp', { rank: 4 }), // 60
  look('night', 'Night', 'camo-6.webp', { won: 60 }), // 120
  look('rust', 'Rust', 'camo-7.webp', { battles: 210 }), // 210
  look('shadow', 'Shadow', 'camo-8.webp', { rank: 7 }), // 367
  look('meadow', 'Meadow', 'camo-9.webp', { destroyed: 4000 }), // 500
  look('savanna', 'Savanna', 'camo-10.webp', { won: 350 }), // 700
  look('forest', 'Forest', 'camo-11.webp', { battles: 900 }), // 900
  look('harbour', 'Harbour', 'camo-12.webp', { destroyed: 9000 }), // 1125
]);

const index = (list) => new Map(list.map((l) => [l.id, l]));
const stickers = index(STICKERS), camos = index(CAMOS);
/** The sticker or camo with this id, or null. */
export const stickerOf = (id) => stickers.get(id) ?? null;
export const camoOf = (id) => camos.get(id) ?? null;

/** {have, need} of a look's rule for a player's `rank` and `stats` {battles, won, destroyed} ("6 of 10"); a start look needs nothing. */
export function lookProgress({ get }, { rank = 1, stats = {} }) {
  const [what] = Object.keys(get);
  if (what === 'start') return { what, have: 0, need: 0 };
  return { what, have: what === 'rank' ? rank : stats[what] ?? 0, need: get[what] };
}

/** Whether the rule of `look` is met. (What a player has is `player.stickers` and `player.camos`: those never close again.) */
export function lookMet(look, player) {
  const { have, need } = lookProgress(look, player);
  return have >= need;
}

/** The ids in `list` (STICKERS or CAMOS) that open at `rank` itself; rank 1 gives the start looks. */
export const looksAtRank = (list, rank) => list.filter((l) => l.get.rank === rank || (rank === 1 && l.get.start)).map((l) => l.id);
