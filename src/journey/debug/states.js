// Made-up states for the screens (#267): ?journey=1&screen=J03a opens that screen with this state, without a socket, so every
// screen can be reached and photographed (tools/screenshot.sh). Each part adds its codes to STATES:
//   code: {route, params?, state, over?: {route, params}}   `over`: a dialog on top
// The numbers are those of the pictures in art/brand-v2/screens. Units: src/sim/kinds.js; the Mantis does not exist yet.

import { isKind } from '../../sim/kinds.js';
import { STICKERS, battleLooks, camoOf } from '../data/looks.js';
import { catalogOf, earned as rightsOf } from '../data/progress.js';

const KNOWN = (kinds) => kinds.filter(isKind);
const PLACES = 6;
const row = (kinds) => { const k = KNOWN(kinds); return [...k, ...Array(PLACES - k.length).fill(null)]; };
const freeze = (o) => Object.freeze(o);

const REAL = catalogOf();
export const CATALOG = freeze({
  rev: 1,
  // the fifteen ranks and the road of #452; the units and prices of these pictures are still those of before it (their design: #453)
  ...(({ stops, loop }) => ({ stops, loop }))(REAL),
  ranks: REAL.ranks.map(({ id, points }) => ({ id, points, units: id === 1 ? KNOWN(['buggy', 'mortar', 'lynx', 'light']) : id === 7 ? KNOWN(['artillery']) : [], stickers: [], camos: [] })),
  prices: { heavy: 1000 },
  rewards: { win: 20, draw: 10, rpPer: 2500, partsPer: 100 },
});

const player = (over) => freeze({
  rev: 1, id: 'p1', name: 'Marten', setup: 'done', rp: 0, rank: 1, parts: 0, units: KNOWN(['buggy', 'mortar', 'lynx', 'light']), loadout: row(['buggy', 'mortar', 'lynx', 'light']),
  sticker: 'anchor', camo: 'woodland', stickers: ['anchor'], camos: ['woodland'], stats: { battles: 0, won: 0, destroyed: 0, parts: 0 }, lastParts: [], news: { loadout: false, look: false }, account: null, ...over,
});
/** A new player (J03a). */
export const ROOKIE = player();
/** The returning player of J03b: rank 7, 2 215 points. */
export const COMMANDER = player({
  rp: 2215, rank: 7, parts: 1240, units: KNOWN(['buggy', 'mortar', 'lynx', 'light', 'heavy', 'artillery']), loadout: row(['buggy', 'light', 'heavy', 'artillery']),
  stats: { battles: 141, won: 84, destroyed: 1010, parts: 13900 }, lastParts: [124, 98, 140, 61, 110], account: 'apple',
});

const online = (p, over = {}) => ({ conn: 'online', catalog: CATALOG, player: p, ...over });

// The hangar's units as in the design's pictures (art/brand-v2/render/README.md): `stage` (stage/parking.js applyMadeStage).
const NEW_BAYS = KNOWN(['buggy', 'mortar', 'lynx']), FULL_BAYS = KNOWN(['buggy', 'artillery', 'light', 'lynx']);
const ANCHOR = { sticker: 'anchor', camo: 'woodland' };
const stageOnly = (stage, p = COMMANDER) => ({ route: 'stage', state: online(p), stage });

// The first start (#273): the player J01 made, with a call sign, and the look of the start: six stickers and the first camo.
const START_STICKERS = STICKERS.filter((s) => s.get.start).map((s) => s.id);
const NEW_PLAYER = (setup, over) => player({ setup, stickers: START_STICKERS, ...over });
const free = { 'name.check': () => ({ ok: true, free: true }) };
const taken = { 'name.check': () => ({ ok: false, error: 'taken', names: ['Marten_77', 'MartenTanks', 'Iron_Marten'] }) };
const answers = (error) => ({ 'name.check': () => ({ ok: false, error }) });

// The loadout (#276). Every unit of the pictures is a kind now (the Heron `howitzer` and the Rhino `breaker` since #179 and #180, the Mantis
// `airdefence` since #246), so no made-up unit is left; the real kinds come from src/sim/kinds.js. J04n: 30 units, 9 light, 11 medium, 10 heavy.
const DESIGN_UNITS = [];
const LOADOUT_CATALOG = freeze({ ...CATALOG, ranks: CATALOG.ranks.map((r) => (r.id === 7 ? { ...r, units: ['artillery', 'breaker'] } : r)), prices: { howitzer: 600, heavy: 1000, airdefence: 600 } });
const LOADOUT_ALL = ['buggy', 'mortar', 'lynx', 'light', 'heavy', 'artillery', 'breaker'];
const loadoutPlayer = (units, loadout, over) => player({ ...COMMANDER, parts: 1240, units, loadout: [...loadout, ...Array(6 - loadout.length).fill(null)], ...over }); // no isKind filter: the made-up kinds stay
const atRank5 = (loadout, units = LOADOUT_ALL) => online(loadoutPlayer(units, loadout), { catalog: LOADOUT_CATALOG });
const SAME_ROW = ['buggy', 'light', 'heavy', 'breaker', 'artillery']; // J04b and J04c: the Hare, the Jackal, the Bison, the Rhino, the Scorpion; the Beetle and the Lynx are at home
const FULL_ROW = [...SAME_ROW, 'lynx']; // J04d and J04m: the Beetle is at home

/** 30 made-up units: the 6 real ones, the 3 of the design and stand-ins "Light 3", "Medium 4" and so on; some owned, some to buy, some locked. */
function crowd() {
  const units = [...DESIGN_UNITS], prices = { howitzer: 600, heavy: 1000, airdefence: 600 }, opens = {}, own = ['buggy', 'mortar', 'lynx', 'light', 'heavy', 'artillery', 'breaker'];
  const more = { light: [3, 9], medium: [4, 11], heavy: [5, 10] };
  for (const [level, [from, to]] of Object.entries(more)) {
    for (let n = from; n <= to; n++) {
      const kind = `${level}${n}`, name = `${level[0].toUpperCase()}${level.slice(1)} ${n}`;
      units.push({ kind, name, level, cost: { light: 70000 + n * 1000, medium: 120000 + n * 5000, heavy: 260000 + n * 10000 }[level], buyAt: level === 'heavy' ? 'extTracked' : 'extWheeled' });
      if (n % 4 === 0) opens[kind] = 9; // locked until rank 9 (a rank above the player's)
      if (n % 4 === 0 || n % 4 === 1) prices[kind] = 100 * n; // for sale (n % 4 === 0 is locked first: opens > rank)
      else own.push(kind);
    }
  }
  const catalog = freeze({ ...LOADOUT_CATALOG, prices, opens });
  return { units, state: online(loadoutPlayer(own, ['heavy', 'breaker', 'artillery']), { catalog }) };
}
const CROWD = crowd();
/** loadout.set answers like the server: the player with the new row and the next rev (so the made-up screen keeps what a tap did). */
const saves = (state) => { let p = state.player; return { 'loadout.set': ({ loadout }) => { p = { ...p, rev: p.rev + 1, loadout }; return { ok: true, player: p }; } }; };
const withSaves = (code) => ({ ...code, answers: saves(code.state) });

// Into battle (#279): J06 over the hangar, J07 in its place, J03f over it. Clocks held still (params.still). Kestrel_77 as in the pictures.
const KESTREL = { name: 'Kestrel_77', rank: 7, sticker: 'skull', camo: 'brush' };
const MARTEN = { name: COMMANDER.name, rank: COMMANDER.rank, sticker: 'wolf', camo: COMMANDER.camo };
const VERSUS = { id: 'J07', level: 'valley_04', side: 0, me: MARTEN, foe: KESTREL }; // the id picks the Hare's tip from the loadout
// The rematch (#354): the score between the two, on J07 and on the card; J07b: what the battle before gave.
const EVEN = { me: 2, foe: 2, draws: 0 };
/** J07c (#456): the clash rule changed your camo, so you are on side 1. `camos`: the ones you have. */
const changed = (foe, camos) => ({ route: 'versus', params: { still: true, progress: 0.58, battle: { ...VERSUS, foe, side: 1, looks: battleLooks([foe, { ...MARTEN, camos }]), score: EVEN } }, state: online(player({ ...COMMANDER, camos })) });
const LONG_NAMES = { me: { ...MARTEN, name: 'Marten_Armor_016' }, foe: { ...KESTREL, name: 'WWWWWWWWWWWWWWWW', rank: 15 } };
const RUNNING = { id: 'J03f', level: 'valley_04', side: 0, foe: KESTREL, elapsed: 600 - 372 }; // 6:12 to go (a 10-minute match)

// Your look (#275). The Marine of J05a: the six start stickers, the Wolf and the Skull; Woodland and the camos of J05b. look.set answers as
// the server (the next rev), so a tap on the made-up screen stays on. The stage shows the Bison, as the pictures.
const MARINE = player({
  ...COMMANDER, rp: 950, rank: 6, sticker: 'wolf', camo: 'woodland', stickers: [...START_STICKERS, 'skull', 'wolf'], camos: ['woodland', 'desert', 'snow', 'city', 'swamp'],
  stats: { battles: 4, won: 6, destroyed: 210, parts: 3100 },
});
const looks = (state) => {
  let p = state.player;
  return {
    'look.set': (part) => { p = { ...p, rev: p.rev + 1, ...part }; return { ok: true, player: p }; },
    'look.buy': ({ camo }) => { p = { ...p, rev: p.rev + 1, parts: p.parts - camoOf(camo).get.price, camos: [...p.camos, camo], camo }; return { ok: true, player: p }; },
  };
};
const lookCode = (params, over = {}) => { const state = online(player({ ...MARINE, ...over })); return { route: 'look', params, state, answers: looks(state), stage: { show: 'heavy', frame: 'look' } }; };

// Buying a camo, and the insignia of a unit (#472, J05r to J05w): the Commander of the rank road, with all its points and deeds have given.
const BUYER = (() => {
  const at = { rp: 2215, stats: { battles: 64, won: 34, destroyed: 980, parts: 5100 }, counts: { hqs: 3, wonWith: { buggy: 2 } } }, { stickers, camos } = rightsOf(at, REAL);
  return player({ ...COMMANDER, ...at, stickers, camos, sticker: 'wolf', camo: 'desert', units: KNOWN(['buggy', 'mortar', 'lynx', 'light', 'breaker', 'heavy']), loadout: row(['buggy', 'mortar', 'lynx', 'light', 'breaker', 'heavy']), lastParts: [86, 92, 95, 88, 89] });
})();
const buyCode = (params, over = {}, extra = {}) => { const state = online(player({ ...BUYER, ...over }), { catalog: REAL }); return { route: 'look', params, state, answers: looks(state), stage: { show: 'heavy', frame: 'look' }, ...extra }; };

// The unit page (#277). The new player of J04a about ten battles later (rank 3), with the units of the design's row of nine, all kinds now.
// `answers`: unit.buy as the server answers it. J04j: every text together (debug/unit_texts.js).
const STARTERS = ['buggy', 'mortar', 'lynx', 'light'];
const LAST_PARTS = [86, 92, 95, 88, 89]; // 90 a battle: 360 short is about 4 battles (J04l)
// the unit page walks every kind that is for sale: the Viper, the Kestrel, the Condor and the Owl (#262, #263, #375, #390) too, so journey_check measures their pages
const UNIT_CATALOG = freeze({ ...LOADOUT_CATALOG, prices: { ...LOADOUT_CATALOG.prices, atgm: 1000, uav: 1000, bomber: 600, radar: 600 } });
const unitState = (over, conn = 'online') => online(player({ rp: 180, rank: 3, parts: 1200, lastParts: LAST_PARTS, stats: { battles: 10, won: 5, destroyed: 160, parts: 900 }, ...over }), { catalog: UNIT_CATALOG, conn });
const BOUGHT = { units: [...STARTERS, 'heavy'], parts: 200 };
const buys = (state) => {
  let p = state.player; // one player for both asks, as the server keeps it
  return {
    'unit.buy': ({ kind }) => { p = { ...p, rev: p.rev + 1, parts: p.parts - (LOADOUT_CATALOG.prices[kind] ?? 0), units: [...p.units, kind] }; return { ok: true, player: p }; },
    'loadout.set': ({ loadout }) => { p = { ...p, rev: p.rev + 1, loadout }; return { ok: true, player: p }; },
  };
};
const unitCode = (kind, over = {}, params = {}, extra = {}) => { const state = unitState(over, extra.conn); return { route: 'unit', params: { units: DESIGN_UNITS, kind, ...params }, state, answers: buys(state), stage: { look: ANCHOR, ...extra.stage }, ...(extra.over && { over: extra.over }) }; };
// The result and the rewards (#281). The numbers of the pictures (12.4K damage, +124 parts: the design's rates, not the measured ones);
// the server sends them, nothing is worked out on the page. J09: over the hangar, as after a break; J10: `step` is where it starts.
const RESULT_CATALOG = freeze({ ...CATALOG, ranks: CATALOG.ranks.map((r, i) => ({ ...r, stickers: REAL.ranks[i].stickers, camos: REAL.ranks[i].camos })) });
const FOE = { name: 'Kestrel_77', rank: 6, sticker: 'skull', camo: 'desert' };
const numbers = (damage, destroyed, lost, buildingsLost = []) => ({ damage, destroyed, lost, shots: destroyed * 9, hits: destroyed * 5, buildingsLost });
const fight = (id, outcome, reason, seconds, me, foe, rewards) => freeze({ id, outcome, reason, seconds, me, foe: { ...FOE, ...foe }, ...(rewards && { rewards }) });
const WIN = fight('b-win', 'win', 'buildings', 702, numbers(12400, 12, 7), numbers(7900, 7, 12, ['hq', 'plant', 'gunTurret']),
  { rp: { result: 20, score: 5 }, parts: 124, damage: 12400, before: { rp: 2215, rank: 7, parts: 1240 }, after: { rp: 2240, rank: 7, parts: 1364 }, ranks: [], units: [], stickers: [], camos: [] });
const LOSS = fight('b-loss', 'loss', 'buildings', 548, numbers(6100, 5, 9, ['hq', 'plant']), numbers(8300, 9, 5),
  { rp: { result: 0, score: 2 }, parts: 61, damage: 6100, before: { rp: 2215, rank: 7, parts: 1240 }, after: { rp: 2217, rank: 7, parts: 1301 }, ranks: [], units: [], stickers: [], camos: [] });
const DRAW = fight('b-draw', 'draw', 'buildings', 800, numbers(9600, 10, 10, ['hq']), numbers(9200, 10, 10, ['hq']),
  { rp: { result: 10, score: 3 }, parts: 96, damage: 9600, before: { rp: 2215, rank: 7, parts: 1240 }, after: { rp: 2228, rank: 7, parts: 1336 }, ranks: [], units: [], stickers: [], camos: [] });
const SCORED_WIN = freeze({ ...WIN, score: { me: 3, foe: 2, draws: 0 } });
const LONG_WIN = freeze({ ...WIN, score: { me: 12, foe: 11, draws: 2 }, foe: { ...WIN.foe, name: 'WWWWWWWWWWWWWWWW' } }); // the longest name there is
const MARINE_UP = fight('b-marine', 'win', 'time', 900, numbers(4200, 9, 4), numbers(3100, 4, 9),
  { rp: { result: 20, score: 4 }, parts: 42, damage: 4200, before: { rp: 880, rank: 5, parts: 560 }, after: { rp: 904, rank: 6, parts: 602 }, ranks: [6], units: [], stickers: [], camos: ['fleck'], stops: ['marine'], loops: 0, roadParts: 0 });
const TWO_UP = fight('b-two', 'win', 'buildings', 640, numbers(26000, 22, 6), numbers(9000, 6, 22, ['hq']),
  { rp: { result: 20, score: 10 }, parts: 260, damage: 26000, before: { rp: 1990, rank: 5, parts: 560 }, after: { rp: 2020, rank: 7, parts: 820 }, ranks: [6, 7], units: ['artillery'], stickers: [], camos: ['fleck', 'splinter'], stops: ['marine', 'commander'], loops: 0, roadParts: 0 }); // made-up: 5 to 7 in one battle
const COMMANDER_UP = fight('b-commander', 'win', 'buildings', 702, numbers(12400, 12, 7), numbers(7900, 7, 12, ['hq']),
  { rp: { result: 20, score: 5 }, parts: 124, damage: 12400, before: { rp: 1975, rank: 6, parts: 1240 }, after: { rp: 2000, rank: 7, parts: 1364 }, ranks: [7], units: ['artillery', 'breaker'], stickers: [], camos: [] });
const as = (r, over) => freeze({ ...r, ...over });
/** J09 with result `r`; `rematch` as the store has it (J09d to J09f): `left` of an asked one holds the bar still. */
const REMATCHES = { 'rematch.want': () => ({ ok: true, ms: 20000 }) };
const ended = (r, p = COMMANDER, rematch = null) => ({ route: 'hangar', state: online(p, { catalog: RESULT_CATALOG, results: [r], ...(rematch && { rematch: { battle: r.id, ...rematch } }) }), over: { route: 'result', params: { id: r.id } }, answers: REMATCHES });
const earned = (r, step, p = COMMANDER, params = {}) => ({ route: 'hangar', over: { route: 'rewards', params: { id: r.id, step, ...params } }, state: online(p, { catalog: RESULT_CATALOG, results: [r] }), stage: { show: 'heavy', parked: FULL_BAYS, look: ANCHOR } }); // the hangar's units, as under it after a battle
const AFTER_MARINE = player({ ...MARINE, rp: 904, rank: 6, parts: 602 });

// The rank road (#453): the real catalog. The Commander of the pictures has bought all but the Mantis; the others are the hard cases.
const ROAD_CATALOG = freeze({ ...REAL, rev: 1 });
const HAVE = ['buggy', 'light', 'mortar', 'lynx', 'laser', 'heavy', 'breaker', 'atgm'];
const passed = (rp, what) => ROAD_CATALOG.stops.filter((s) => s.points <= rp).flatMap((s) => s[what] ?? []);
const traveller = (rp, parts, over = {}) => player({ ...COMMANDER, rp, parts, rank: ROAD_CATALOG.ranks.findLast((r) => r.points <= rp).id, units: rp ? HAVE : HAVE.slice(0, 3), stickers: passed(rp, 'stickers'), camos: passed(rp, 'camos'), ...over });
const road = (rp, parts, { params = {}, over = null, conn = 'online', ...rest } = {}) => ({ route: 'road', params, state: online(traveller(rp, parts, rest), { catalog: ROAD_CATALOG, conn }), ...(over && { over }) });

// Friends (#399). `at` 0: the page has just started.
const friend = (id, name, rank, state = 'hangar', over = {}) => freeze({ id, name, rank, state, seen: 0, challenge: null, at: 0, ...over });
const asks = (over = {}) => freeze({ state: 'ask', first: true, now: true, ago: 0, ...over });
const FRIENDS = [friend('f1', 'Kestrel_77', 6, 'hangar', { challenge: asks() }), friend('f2', 'Harrier_5', 3), friend('f3', 'Osprey', 4, 'battle'), friend('f4', 'Wren_9', 1, 'away', { seen: 3 * 3600 + 60, challenge: asks({ state: 'waiting', first: false, now: false }) })];
const HUNDREDS = Array.from({ length: 200 }, (_, i) => friend(`n${i}`, `Longest_name_${String(i).padStart(3, '0')}`, (i % 15) + 1, ['hangar', 'battle', 'away'][i % 3], { seen: i * 5000 }));
const asked = (f, still = { now: 0, wall: new Date(2026, 11, 22, 20, 14).getTime() }) => ({ route: 'hangar', state: online(COMMANDER, { friends: [f] }), over: { route: 'challenge', params: { friend: f, still } }, stage: { show: 'heavy', parked: FULL_BAYS, look: ANCHOR } });

export const STATES = {
  J11a: { route: 'friends', state: online(COMMANDER, { friends: FRIENDS }) },
  'J11a-many': { route: 'friends', state: online(COMMANDER, { friends: HUNDREDS }) },
  'J11a-offline': { route: 'friends', state: online(COMMANDER, { friends: FRIENDS, conn: 'offline' }) },
  J11b: { route: 'friends', state: online(COMMANDER, { friends: [] }) },
  J11c: asked(FRIENDS[0]),
  'J11c-ready': asked(friend('f5', 'Marten', 7, 'hangar', { challenge: asks({ first: false }) })),
  'J11c-later': asked(friend('f6', 'Marten_Armor_016', 15, 'away', { challenge: asks({ now: false }) })),
  J11f: { route: 'friends', state: online(COMMANDER, { friends: FRIENDS }), over: { route: 'friend_ask', params: { what: 'remove', name: 'Kestrel_77' } } },
  'J11f-link': { route: 'friends', state: online(COMMANDER, { friends: FRIENDS }), over: { route: 'friend_ask', params: { what: 'renew' } } },
  'J03b-asked': { route: 'hangar', state: online(COMMANDER, { friends: [FRIENDS[0], friend('f7', 'Heron', 3, 'hangar', { challenge: asks() })] }) },
  J09a: ended(SCORED_WIN),
  J09b: ended(as(LOSS, { score: { me: 2, foe: 3, draws: 0 } })),
  J09c: ended(as(DRAW, { score: { me: 2, foe: 2, draws: 1 } })),
  J09d: ended(SCORED_WIN, COMMANDER, { state: 'wants' }),
  J09e: ended(SCORED_WIN, COMMANDER, { state: 'asked', left: 14000 }),
  J09f: ended(SCORED_WIN, COMMANDER, { state: 'gone' }),
  'J09-silent': ended(SCORED_WIN, COMMANDER, { state: 'silent' }),
  'J09d-long': ended(LONG_WIN, COMMANDER, { state: 'wants' }),
  'J09e-long': ended(LONG_WIN, COMMANDER, { state: 'asked', left: 9000 }),
  'J09f-long': ended(LONG_WIN, COMMANDER, { state: 'gone' }),
  'J09a-time': ended(as(WIN, { reason: 'time', seconds: 900 })),
  'J09a-left': ended(as(WIN, { reason: 'left', seconds: 214 })),
  'J09a-one': ended(as(WIN, { foe: { ...WIN.foe, buildingsLost: ['hq'] } })), // the HQ alone
  'J09b-left': ended(as(LOSS, { reason: 'left', seconds: 214, rewards: { ...LOSS.rewards, rp: { result: 0, score: 0 } } })),
  'J09b-time': ended(as(LOSS, { reason: 'time', why: 'damage', seconds: 900, me: { ...LOSS.me, baseDamage: 3100, hq: true }, foe: { ...LOSS.foe, baseDamage: 1200, hq: true } })), // more damage in all, less to their base
  'J09c-time': ended(as(DRAW, { reason: 'time', seconds: 900 })),
  'J09c-server': ended(as(DRAW, { reason: 'server', seconds: 431 })),
  'J09a-long': ended(as(WIN, { foe: { ...WIN.foe, name: 'Marten_Armor_016', damage: 1234567, destroyed: 1234, lost: 999 }, me: numbers(987654, 4321, 1234) })),
  J10a: earned(WIN, 'done', player({ ...COMMANDER, rp: 2240, parts: 1364 })),
  J10b: earned(LOSS, 'done', player({ ...COMMANDER, rp: 2217, parts: 1301 })),
  'J10b-draw': earned(DRAW, 'done', player({ ...COMMANDER, rp: 2228, parts: 1336 })),
  'J10b-parts': earned(as(LOSS, { reason: 'left', rewards: { ...LOSS.rewards, rp: { result: 0, score: 0 } } }), 'done'), // gave up: the parts alone
  'J10b-nothing': earned(as(LOSS, { reason: 'left', rewards: { ...LOSS.rewards, rp: { result: 0, score: 0 }, parts: 0, damage: 0, after: LOSS.rewards.before } }), 'done'), // gave up at once
  'J10d-looks': earned(as(WIN, { reason: 'left', rewards: { ...WIN.rewards, stickers: ['flame'] } }), 'looks', player({ ...COMMANDER, rp: 2240, parts: 1364 })), // a deed's look: five battles
  'J10a-count': earned(WIN, 'count', player({ ...COMMANDER, rp: 2240, parts: 1364 })), // the count runs (with &reduced=1: at once)
  J10c: earned(MARINE_UP, 'rank:6', AFTER_MARINE),
  'J10c-two': earned(TWO_UP, 'rank:6', player({ ...COMMANDER, rp: 2020, parts: 820 })), // Next leads to the second J10c
  J10d: { ...earned(COMMANDER_UP, 'units', player({ ...COMMANDER, rp: 2000, news: { loadout: true, look: false } }), { units: DESIGN_UNITS }), stage: { frame: 'unit', show: 'artillery', parked: FULL_BAYS, look: ANCHOR } },
  J06: { route: 'hangar', state: online(COMMANDER, { search: { state: 'searching', elapsed: 7, at: 0 } }), over: { route: 'search', params: { still: true, elapsed: 7 } }, stage: { show: 'heavy', parked: FULL_BAYS, look: ANCHOR, door: false } },
  'J06-busy': { route: 'hangar', state: online(COMMANDER, { search: { state: 'busy', place: 2, elapsed: 31, at: 0 } }), over: { route: 'search', params: { still: true, elapsed: 31 } } },
  'J06-found': { route: 'hangar', state: online(COMMANDER, { battle: { ...VERSUS, phase: 'found' } }), over: { route: 'search', params: { still: true, elapsed: 12 } } },
  J07: { route: 'versus', params: { still: true, progress: 0.58, battle: { ...VERSUS, score: EVEN } }, state: online(COMMANDER) },
  'J07-first': { route: 'versus', params: { still: true, progress: 0.58, battle: VERSUS }, state: online(COMMANDER) }, // the first battle against each other
  J07b: { route: 'versus', params: { still: true, progress: 0.58, battle: { ...VERSUS, score: { me: 3, foe: 2, draws: 0 }, rematch: { battle: 'b-win', rp: 25, parts: 124 } } }, state: online(COMMANDER) },
  'J07b-long': { route: 'versus', params: { still: true, progress: 0.2, battle: { ...VERSUS, ...LONG_NAMES, score: { me: 12, foe: 11, draws: 3 }, rematch: { battle: 'b-win', rp: 130, parts: 1240 } } }, state: online(COMMANDER) },
  'J07-computer': { route: 'versus', params: { still: true, progress: 0.58, battle: { ...VERSUS, vs: 'computer' } }, state: online(COMMANDER) }, // Fight the AI (#283)
  J07c: changed({ ...KESTREL, camo: 'woodland' }, ['woodland', 'desert']), // #456: your camo changed
  'J07c-lent': changed({ ...KESTREL, camo: 'woodland' }, ['woodland']), // two players with one camo
  'J07c-near': changed({ ...KESTREL, camo: 'shadow' }, ['woodland', 'desert']), // near twins
  'J07-plain': { route: 'versus', params: { still: true, progress: 0.58, battle: { ...VERSUS, me: { ...MARTEN, camo: null, sticker: null }, foe: { ...KESTREL, camo: null, sticker: null } } }, state: online(COMMANDER) }, // no look known
  'J07-count': { route: 'versus', params: { still: true, progress: 1, count: 2, battle: VERSUS }, state: online(COMMANDER) },
  'J07-long': { route: 'versus', params: { still: true, progress: 0.2, battle: { ...VERSUS, ...LONG_NAMES, score: { me: 12, foe: 11, draws: 1 } } }, state: online(COMMANDER) },
  J03f: { route: 'hangar', state: online(COMMANDER), over: { route: 'running', params: { still: true, battle: RUNNING } }, stage: { show: 'heavy', parked: FULL_BAYS, look: ANCHOR } },
  'J03f-giveup': { route: 'hangar', state: online(COMMANDER), over: { route: 'running', params: { mode: 'giveup' } } },

  J04e: unitCode('heavy'),
  J04f: unitCode('heavy', BOUGHT, { tab: 'field' }),
  J04g: unitCode('mortar', BOUGHT, { tab: 'field', looked: true }, { stage: { show: 'mortar', view: { az: 135, el: 18 } } }), // looked round: seen from behind, the hint gone (#408)
  J04o: unitCode('heavy', {}, { out: true }), // the panel slid out (#427): the camera strolls
  'J04o-rear': unitCode('heavy', {}, { out: true }, { stage: { show: 'heavy', view: { az: 150, el: 16 } } }),
  J04q: unitCode('radar', { parts: 700 }), // the Owl (#390)
  'J04q-field': unitCode('radar', { parts: 700 }, { tab: 'field' }),
  J04h: unitCode('mortar', BOUGHT, {}, { stage: { from: 'heavy', show: 'mortar', by: 'lift', at: 170 } }),
  J04i: unitCode('artillery', { parts: 0 }),
  J04j: { route: 'unit_texts', params: { units: DESIGN_UNITS }, state: unitState({}) },
  J04k: unitCode('heavy', {}, {}, { over: { route: 'unit_buy', params: { kind: 'heavy', units: DESIGN_UNITS } } }),
  J04l: unitCode('heavy', { parts: 640 }),
  'J04e-offline': unitCode('heavy', {}, {}, { conn: 'offline' }),
  S3: unitCode('mortar', BOUGHT, { tab: 'field' }, { stage: { show: 'mortar' } }), // with &insets=0,59,21,59
  J04a: withSaves({ route: 'loadout', params: { units: DESIGN_UNITS }, state: online(ROOKIE, { catalog: LOADOUT_CATALOG }) }),
  J04b: withSaves({ route: 'loadout', params: { units: DESIGN_UNITS, pending: 'lynx' }, state: atRank5(SAME_ROW) }),
  J04c: withSaves({ route: 'loadout', params: { units: DESIGN_UNITS, chosen: 2 }, state: atRank5(SAME_ROW) }),
  J04d: withSaves({ route: 'loadout', params: { units: DESIGN_UNITS }, state: atRank5(FULL_ROW) }),
  J04m: withSaves({ route: 'loadout', params: { units: DESIGN_UNITS, pending: 'mortar' }, state: atRank5(FULL_ROW) }),
  J04n: withSaves({ route: 'loadout', params: { units: CROWD.units }, state: CROWD.state }),
  S2: withSaves({ route: 'loadout', params: { units: DESIGN_UNITS, chosen: 2 }, state: atRank5(SAME_ROW) }), // with &insets=0,59,21,59

  // The rank road (#453). J05m is J05h with 667,375.
  J05h: road(2215, 1240),
  J05i: road(0, 0),
  J05j: road(4430, 1980, { units: [...HAVE, 'airdefence', 'howitzer'] }),
  J05k: road(17420, 5310, { units: ROAD_CATALOG.stops.flatMap((x) => x.units ?? []), loopAt: 17300 }),
  J05l: road(2215, 1240, { over: { route: 'road_stop', params: { key: 'lieutenant' } } }),
  J05m: road(2215, 1240),
  J05p: road(2215, 1240, { units: HAVE.filter((k) => k !== 'atgm'), over: { route: 'road_stop', params: { key: 'marine' } } }),
  J05q: road(2215, 1240, { over: { route: 'road_stop', params: { key: 'shadow' } } }),
  'J05l-yours': road(2215, 1240, { over: { route: 'road_stop', params: { key: 'sergeant' } } }),
  'J05l-parts': road(2215, 1240, { over: { route: 'road_stop', params: { key: 'parts-2250' } } }),
  'J05l-sticker': road(2215, 1240, { over: { route: 'road_stop', params: { key: 'tank' } } }),
  'J05l-general': road(2215, 1240, { over: { route: 'road_stop', params: { key: 'general' } } }),
  'J05h-on': road(2000, 1240), // exactly on a stop
  'J05h-short': road(1999, 1240), // one point short of a rank
  'J05k-far': road(50000, 99999, { units: ROAD_CATALOG.stops.flatMap((x) => x.units ?? []), loopAt: 49700 }),
  'J05h-far': road(2215, 1240, { params: { key: 'general' } }),
  'J05h-top': road(2215, 1240, { params: { key: 'brigadier' } }),
  'J05h-mid': road(2215, 1240, { params: { key: 'captain' } }),
  'J05h-offline': road(2215, 1240, { conn: 'offline' }),
  'J05h-cold': { route: 'road', state: { conn: 'offline', catalog: null, player: COMMANDER } },

  // The profile (#278). J05d: Commander, 2 215 points; the others are the edges of the bar.
  J05d: { route: 'profile', state: online(COMMANDER) }, // from the hangar's figure; from the road the back button leads to it
  'J05d-rookie': { route: 'profile', state: online(ROOKIE) },
  'J05d-offline': { route: 'profile', state: { conn: 'offline', catalog: null, player: COMMANDER } }, // a cold start without the server: dashes
  'J05d-top': { route: 'profile', state: online(player({ ...COMMANDER, name: 'Marten_Armor_016', rp: 17250, rank: 15, stats: { battles: 99999, won: 54321, destroyed: 123456, parts: 999999 } })) },

  J03a: { route: 'hangar', state: online(ROOKIE) },
  J03b: { route: 'hangar', state: online(COMMANDER), stage: { show: 'heavy', parked: FULL_BAYS, look: ANCHOR } },
  // the stage alone (#272), for the comparisons with the design's clean pictures; J03d: the drive-in held at 1.014 s
  J03d: { route: 'hangar', state: online(ROOKIE), stage: { at: 1014 } },
  'J03b-shut': { route: 'hangar', state: online(COMMANDER), stage: { show: 'heavy', parked: FULL_BAYS, look: ANCHOR, door: false } }, // the roller door shut (#407)
  'hall-still': stageOnly({ parked: [], door: true }), // the hall alone, 1454 x 672: assets/ui/journey/hangar.webp, the picture until the first frame
  'J03a-stage': stageOnly({ show: 'light', parked: NEW_BAYS, look: ANCHOR }, ROOKIE),
  'J03b-stage': stageOnly({ show: 'heavy', parked: FULL_BAYS, look: ANCHOR }),
  'J03d-stage': stageOnly({ show: 'light', by: 'drive', at: 1014, parked: NEW_BAYS, look: ANCHOR }, ROOKIE),
  'J04e-stage': stageOnly({ frame: 'unit', show: 'heavy', parked: FULL_BAYS, look: ANCHOR }),
  'J04h-stage': stageOnly({ frame: 'unit', from: 'heavy', show: 'mortar', by: 'lift', at: 170, parked: FULL_BAYS, look: ANCHOR }),
  'J05a-stage': stageOnly({ frame: 'look', show: 'heavy', parked: FULL_BAYS, look: { sticker: 'wolf', camo: 'woodland' } }),
  J03g: { route: 'hangar', state: online(player({ ...COMMANDER, news: { loadout: true, look: false } })), stage: { show: 'heavy', parked: FULL_BAYS, look: ANCHOR } },
  J03e: { route: 'hangar', state: online(COMMANDER), over: { route: 'settings', params: { tab: 'Game' } } },
  S1: { route: 'hangar', state: online(COMMANDER), stage: { show: 'heavy', parked: FULL_BAYS, look: ANCHOR } }, // with &insets=0,59,21,59 (top, right, bottom, left)
  'J03a-long': { route: 'hangar', state: online(player({ name: 'Marten_Armor_016', parts: 99999, rp: 17000, rank: 15 })) }, // the longest name and the most parts
  'J03b-offline': { route: 'hangar', state: online(COMMANDER, { conn: 'offline' }) },
  // Opening and first start (#273). `loading`: #loading in one of its shapes (screens/loading/loading.js), no screen; `answers`: what the made-up link says.
  J00a: { loading: { mode: 'start', steps: { files: 1, hangar: 1, server: 0.425 } }, state: {} }, // 62 %
  J00b: { loading: { mode: 'update', done: 12.4e6, total: 30e6 } , state: {} },
  'J00b-ask': { loading: { mode: 'ask', bytes: 30e6 }, state: {} },
  'J00b-ios': { loading: { mode: 'update', done: 30e6, total: 30e6, restart: true }, state: {} },
  J00c: { loading: { mode: 'offline', conn: 'offline', seconds: 8 }, state: {} },
  'J00c-maintenance': { loading: { mode: 'offline', conn: 'maintenance', seconds: 8 }, state: {} },
  J01: { route: 'start', state: online(null) },
  J02a: { route: 'name', params: { name: 'Marten' }, state: online(NEW_PLAYER('name', { name: 'Marten_41' })), answers: free },
  J02c: { route: 'name', params: { name: 'Marten' }, state: online(NEW_PLAYER('name', { name: 'Marten_41' })), answers: taken },
  'J02a-short': { route: 'name', params: { name: 'M' }, state: online(NEW_PLAYER('name')), answers: free },
  'J02a-chars': { route: 'name', params: { name: 'Marten!' }, state: online(NEW_PLAYER('name')), answers: free },
  'J02a-refused': { route: 'name', params: { name: 'Sh1t' }, state: online(NEW_PLAYER('name')), answers: answers('refused') },
  'J02a-offline': { route: 'name', params: { name: 'Marten' }, state: online(NEW_PLAYER('name'), { conn: 'offline' }), answers: answers('offline') },
  J02b: { route: 'first_look', state: online(NEW_PLAYER('look', { name: 'Marten' })) },
  J05a: lookCode({ what: 'sticker' }),
  J05b: lookCode({ what: 'camo' }, { sticker: 'anchor', camo: 'desert' }),
  J05c: lookCode({ what: 'sticker', inspect: 'eagle' }),
  J05e: { ...lookCode({ what: 'camo', inspect: 'rust' }, { camo: 'desert' }), stage: { show: 'light' } }, // a locked camo on another unit (#322)
  J05g: { ...lookCode({ what: 'sticker', out: true }), stage: { show: 'heavy', frame: 'full' } }, // the panel slid out (#427)
  J05r: buyCode({ what: 'camo', inspect: 'patchwork' }), // #472: a camo for sale
  J05s: buyCode({ what: 'camo', inspect: 'patchwork' }, {}, { over: { route: 'unit_buy', params: { look: 'patchwork' } } }),
  J05t: buyCode({ what: 'camo', inspect: 'patchwork' }, { parts: 240 }),
  J05u: buyCode({ what: 'camo', inspect: 'galaxy' }),
  J05v: buyCode({ what: 'camo' }, { parts: 640, camo: 'patchwork', camos: [...BUYER.camos, 'patchwork'] }),
  J05w: buyCode({ what: 'sticker', inspect: 'roadhare' }, { camo: 'woodland' }),
  'J05c-won': lookCode({ what: 'sticker', inspect: 'paw' }), // a deed: 'Win 10 battles · 6 of 10'
  'J05a-offline': { ...lookCode({ what: 'sticker' }), state: online(MARINE, { conn: 'offline' }) },
};
