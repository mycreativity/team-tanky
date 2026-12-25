// Made-up states for the screens (#267): ?journey=1&screen=J03a opens that screen with this state, without a socket, so every
// screen can be reached and photographed (tools/screenshot.sh). Each part adds its codes to STATES:
//   code: {route, params?, state, over?: {route, params}}   `over`: a dialog on top
// The numbers are those of the pictures in art/brand-v2/screens. Units: src/sim/kinds.js; the Mantis does not exist yet.

import { isShown } from '../../sim/kinds.js';
import { STICKERS, battleLooks, camoOf } from '../data/looks.js';
import { catalogOf, earned as rights } from '../data/progress.js';
import { lookOf, stepsOfRank, toNextLook } from '../data/rank_looks.js';
import { NONE as OPEN } from '../switches.js';
import { BROKEN_TEXT, NEEDED_TEXT, STORE_TEXT } from '../../platform/live_update.js';

const KNOWN = (kinds) => kinds.filter(isShown);
const PLACES = 6;
const row = (kinds) => { const k = KNOWN(kinds); return [...k, ...Array(PLACES - k.length).fill(null)]; };
const freeze = (o) => Object.freeze(o);

export const CATALOG = freeze({ ...catalogOf(), rev: 1 }); // the game's own ranks, road and rates (#452)
const given = (rp, what) => CATALOG.stops.filter((s) => s.points <= rp).flatMap((s) => s[what] ?? []); // what the road gave up to `rp`
const unitsAt = (rp) => KNOWN(given(rp, 'units')); // #487: a unit is the player's at its stop
const START = unitsAt(0), HAVE = unitsAt(2215); // a new player's; the Commander's of the pictures, the Mantis too

const player = (over) => freeze({
  rev: 1, id: 'p1', name: 'Marten', setup: 'done', rp: 0, rank: 1, parts: 0, units: START, loadout: row(START),
  sticker: 'anchor', camo: 'woodland', stickers: ['anchor'], camos: ['woodland'], emotes: ['salute'], stats: { battles: 0, won: 0, destroyed: 0, parts: 0 }, lastParts: [], news: { loadout: false, look: false }, account: null, ...over,
});
/** A new player (J03a). */
export const ROOKIE = player();
/** The returning player of J03b: rank 7, 2 215 points. */
export const COMMANDER = player({
  rp: 2215, rank: 7, parts: 1240, units: HAVE, loadout: row(['buggy', 'light', 'heavy', 'breaker', 'lynx']), stickers: given(2215, 'stickers'), camos: given(2215, 'camos'),
  stats: { battles: 141, won: 84, destroyed: 1010, parts: 13900 }, lastParts: [124, 98, 140, 61, 110], account: 'apple',
  emotes: ['salute', 'locked', 'crushed'],
});

const TONIGHT = new Date().setHours(22, 15, 0, 0); // #480
const offline = (code) => ({ ...code, state: { ...code.state, conn: 'offline' } });
const online = (p, over = {}) => ({ conn: 'online', catalog: CATALOG, player: p, ...over });

// The hangar's units as in the design's pictures (art/brand-v2/render/README.md): `stage` (stage/parking.js applyMadeStage).
const NEW_BAYS = ['buggy', 'mortar'], FULL_BAYS = ['buggy', 'breaker', 'light', 'lynx'];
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
const loadoutPlayer = (units, loadout, over) => player({ ...COMMANDER, parts: 1240, units, loadout: [...loadout, ...Array(6 - loadout.length).fill(null)], ...over }); // no isShown filter: the made-up kinds stay
const atCommander = (loadout) => online(loadoutPlayer(HAVE, loadout));
const SAME_ROW = ['buggy', 'light', 'heavy', 'breaker', 'atgm']; // J04b and J04c: the Hare, the Jackal, the Bison, the Rhino, the Viper; the Beetle, the Lynx and the Gecko are at home
const FULL_ROW = [...SAME_ROW, 'lynx']; // J04d and J04m

/** 30 made-up units: the 6 real ones, the 3 of the design and stand-ins "Light 3", "Medium 4" and so on; most owned, some locked. */
function crowd() {
  const units = [...DESIGN_UNITS], late = [], own = ['buggy', 'mortar', 'lynx', 'light', 'howitzer', 'airdefence', 'heavy', 'artillery', 'breaker'];
  const more = { light: [3, 9], medium: [4, 11], heavy: [5, 10] };
  for (const [level, [from, to]] of Object.entries(more)) {
    for (let n = from; n <= to; n++) {
      const kind = `${level}${n}`, name = `${level[0].toUpperCase()}${level.slice(1)} ${n}`;
      units.push({ kind, name, level, cost: { light: 70000 + n * 1000, medium: 120000 + n * 5000, heavy: 260000 + n * 10000 }[level], buyAt: level === 'heavy' ? 'extTracked' : 'extWheeled' });
      (n % 4 === 0 ? late : own).push(kind); // locked until rank 9 (a rank above the player's)
    }
  }
  const catalog = freeze({ ...CATALOG, ranks: CATALOG.ranks.map((r) => (r.id === 9 ? { ...r, units: [...r.units, ...late] } : r)) });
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

// Your look (#275). The Marine of J05a: 950 rank points, 64 battles; what he has is what the server's rules give him. look.set answers as
// the server (the next rev), so a tap on the made-up screen stays on. The stage shows the Bison, as the pictures.
const MARINE_STATS = { battles: 64, won: 34, destroyed: 980, parts: 5200 }, MARINE_HAS = rights({ rp: 950, stats: MARINE_STATS }, CATALOG);
const MARINE = player({
  ...COMMANDER, rp: 950, rank: 6, sticker: 'wolf', camo: 'woodland', stickers: [...new Set([...START_STICKERS, ...MARINE_HAS.stickers])], camos: MARINE_HAS.camos,
  units: unitsAt(950), loadout: row(['buggy', 'mortar', 'lynx', 'light', 'breaker', 'heavy']), stats: MARINE_STATS,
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
  const at = { rp: 2215, stats: { battles: 64, won: 34, destroyed: 980, parts: 5100 }, counts: { hqs: 3, wonWith: { buggy: 2 } } }, { stickers, camos } = rights(at, CATALOG);
  return player({ ...COMMANDER, ...at, stickers, camos, sticker: 'wolf', camo: 'desert', loadout: row(['buggy', 'mortar', 'lynx', 'light', 'breaker', 'heavy']), lastParts: [86, 92, 95, 88, 89] });
})();
const buyCode = (params, over = {}, extra = {}) => { const state = online(player({ ...BUYER, ...over }), { catalog: CATALOG }); return { route: 'look', params, state, answers: looks(state), stage: { show: 'heavy', frame: 'look' }, ...extra }; };

// The unit page (#277, #487). The new player of J04a about ten battles later (rank 4: the Bison is his, and not in the loadout yet). J04j: every text together (debug/unit_texts.js).
const unitState = (over, conn = 'online') => online(player({ rp: 360, rank: 4, parts: 1200, units: unitsAt(over.rp ?? 360), stats: { battles: 10, won: 5, destroyed: 160, parts: 900 }, ...over }), { conn });
const VULTURE = { rp: 10000, rank: 12, units: [...HAVE, 'airstrike'], loadout: ['buggy', 'light', 'heavy', 'breaker', 'lynx', 'airstrike'] };
const unitCode = (kind, over = {}, params = {}, extra = {}) => { const state = unitState(over, extra.conn); return { route: 'unit', params: { units: DESIGN_UNITS, kind, ...params }, state, answers: saves(state), stage: { look: ANCHOR, ...extra.stage } }; };
// The result and the rewards (#281, #453). The numbers of the pictures, with the game's own rates; the server sends them, nothing is worked out on
// the page. J09: over the hangar, as after a break; J10: `step` is where it starts.
const FOE = { name: 'Kestrel_77', rank: 6, sticker: 'skull', camo: 'desert' };
const numbers = (damage, destroyed, lost, buildingsLost = []) => ({ damage, destroyed, lost, shots: destroyed * 9, hits: destroyed * 5, buildingsLost });
const fight = (id, outcome, reason, seconds, me, foe, rewards) => freeze({ id, outcome, reason, seconds, me, foe: { ...FOE, ...foe }, ...(rewards && { rewards }) });
const NONE = { ranks: [], units: [], stickers: [], camos: [], emotes: [], stops: [], loops: 0, roadParts: 0 };
const pay = (outcome, damage) => ({ rp: { result: CATALOG.rewards[outcome], score: Math.floor(damage / CATALOG.rewards.rpPer) }, parts: Math.floor(damage / CATALOG.rewards.partsPer), damage });
/** The rewards of a battle from {rp, rank, parts}, `over` on top. */
const gains = (outcome, damage, [rp, rank, parts], over = {}) => {
  const p = { ...pay(outcome, damage), ...over }, now = rp + p.rp.result + p.rp.score;
  return { ...NONE, ...p, before: { rp, rank, parts }, after: { rp: now, rank: over.ranks?.at(-1) ?? rank, parts: parts + p.parts + (p.roadParts ?? 0) } };
};
const WIN = fight('b-win', 'win', 'buildings', 702, numbers(3240, 12, 7), numbers(2100, 7, 12, ['hq', 'plant', 'gunTurret']), gains('win', 3240, [2297, 7, 1598]));
const LOSS = fight('b-loss', 'loss', 'buildings', 548, numbers(900, 5, 9, ['hq', 'plant']), numbers(3300, 9, 5), gains('loss', 900, [2215, 7, 1240]));
const DRAW = fight('b-draw', 'draw', 'buildings', 800, numbers(1600, 10, 10, ['hq']), numbers(1600, 10, 10, ['hq']), gains('draw', 1600, [2215, 7, 1240], { stops: ['parts-2250'], roadParts: 250 }));
const PASSED = fight('b-passed', 'win', 'buildings', 702, numbers(3240, 12, 7), numbers(2100, 7, 12, ['hq', 'plant', 'gunTurret']), gains('win', 3240, [2215, 7, 1240], { stops: ['parts-2250'], roadParts: 250 }));
const LEFT_SOON = fight('b-soon', 'win', 'left', 95, numbers(420, 2, 1), numbers(90, 1, 2), gains('win', 420, [2215, 7, 1240], { rp: { result: 10, score: 4 }, less: 'left' }));
const COMPUTER = fight('b-computer', 'win', 'buildings', 702, numbers(3240, 12, 7), numbers(2100, 7, 12, ['hq']), gains('win', 3240, [2215, 7, 1240], { rp: { result: 0, score: 0 }, less: 'computer' }));
const SCORED_WIN = freeze({ ...WIN, score: { me: 3, foe: 2, draws: 0 } });
const LONG_WIN = freeze({ ...WIN, score: { me: 12, foe: 11, draws: 2 }, foe: { ...WIN.foe, name: 'WWWWWWWWWWWWWWWW' } }); // the longest name there is
const MARINE_UP = fight('b-marine', 'win', 'time', 600, numbers(3240, 9, 4), numbers(2100, 4, 9), gains('win', 3240, [830, 5, 560], { ranks: [6], units: ['atgm'], camos: ['fleck'], stops: ['marine'] }));
const FIRST_UP = fight('b-first', 'win', 'buildings', 640, numbers(6000, 12, 3), numbers(900, 3, 12, ['hq']), // a new player's best first battle: two ranks at once
  gains('win', 6000, [0, 1, 0], { ranks: [2, 3], units: ['lynx', 'laser'], stickers: ['chevrons'], camos: ['desert', 'snow'], stops: ['parts-20', 'gunner', 'chevrons', 'corporal'], roadParts: 100 }));
const GENERAL_UP = fight('b-general', 'win', 'buildings', 702, numbers(3240, 12, 7), numbers(2100, 7, 12, ['hq']), gains('win', 3240, [16940, 14, 5000], { ranks: [15], stickers: ['goldeagle'], camos: ['gold'], stops: ['general'], roadParts: 1000 }));
const FIRST_EMOTE = fight('b-emote', 'win', 'buildings', 702, numbers(1240, 6, 4), numbers(900, 4, 6, ['hq']), gains('win', 1240, [84, 2, 219], { stops: ['locked-on'], emotes: ['locked'] })); // #503
const DEED = fight('b-deed', 'win', 'buildings', 702, numbers(3240, 12, 7), numbers(2100, 7, 12, ['hq']), gains('win', 3240, [2297, 7, 1598], { camos: ['urban'] }));
const MANY_STOPS = fight('b-stops', 'win', 'buildings', 702, numbers(18000, 40, 7), numbers(2100, 7, 12, ['hq']), gains('win', 18000, [355, 4, 100], { stops: ['parts-410', 'cannons', 'parts-530'], roadParts: 350, stickers: ['cannons'] }));
const as = (r, over) => freeze({ ...r, ...over });
/** J09 with result `r`; `rematch` as the store has it (J09d to J09f): `left` of an asked one holds the bar still. */
const REMATCHES = { 'rematch.want': () => ({ ok: true, ms: 20000 }) };
const ended = (r, p = COMMANDER, rematch = null, params = { field: true }) => ({ route: 'hangar', state: online(p, { results: [r], ...(rematch && { rematch: { battle: r.id, ...rematch } }) }), over: { route: 'result', params: { id: r.id, ...params } }, answers: REMATCHES });
const earned = (r, step, p = COMMANDER, params = {}) => ({ route: 'hangar', over: { route: 'rewards', params: { id: r.id, step, ...params } }, state: online(p, { results: [r] }), answers: saves(online(p)), stage: { show: 'heavy', parked: FULL_BAYS, look: ANCHOR } }); // the hangar's units, as under it after a battle
// #487: a look with two ways, won by its deed in this battle; its stop lies ahead
const DEED_TWO = fight('b-two', 'win', 'buildings', 702, numbers(3240, 12, 7), numbers(2100, 7, 12, ['hq']), gains('win', 3240, [9118, 11, 1598], { camos: ['toxic'] }));

// The rank road (#453): the real catalog. The Commander of the pictures; the others are the hard cases.
const traveller = (rp, parts, over = {}) => player({ ...COMMANDER, rp, parts, rank: CATALOG.ranks.findLast((r) => r.points <= rp).id, units: unitsAt(rp), stickers: given(rp, 'stickers'), camos: given(rp, 'camos'), emotes: ['salute', ...given(rp, 'emotes')], ...over });
const road = (rp, parts, { params = {}, over = null, conn = 'online', ...rest } = {}) => { const state = online(traveller(rp, parts, rest), { conn }); return { route: 'road', params, state, answers: saves(state), ...(over && { over }) }; };
const at = (key) => ({ route: 'road_stop', params: { key } });
const WON_TOXIC = { stats: { ...COMMANDER.stats, battles: 230, won: 126 }, camos: [...given(9200, 'camos'), 'toxic'] }; // #487: Toxic by its deed, its stop at 9 550 ahead

// Friends (#399). `at` 0: the page has just started.
const friend = (id, name, rank, state = 'hangar', over = {}) => freeze({ id, name, rank, state, seen: 0, challenge: null, at: 0, ...over });
const asks = (over = {}) => freeze({ state: 'ask', first: true, now: true, ago: 0, ...over });
const FRIENDS = [friend('f1', 'Kestrel_77', 6, 'hangar', { challenge: asks() }), friend('f2', 'Harrier_5', 3), friend('f3', 'Osprey', 4, 'battle'), friend('f4', 'Wren_9', 1, 'away', { seen: 3 * 3600 + 60, challenge: asks({ state: 'waiting', first: false, now: false }) })];
const HUNDREDS = Array.from({ length: 200 }, (_, i) => friend(`n${i}`, `Longest_name_${String(i).padStart(3, '0')}`, (i % 15) + 1, ['hangar', 'battle', 'away'][i % 3], { seen: i * 5000 }));
const asked = (f, still = { now: 0, wall: new Date(2026, 11, 22, 20, 14).getTime() }) => ({ route: 'hangar', state: online(COMMANDER, { friends: [f] }), over: { route: 'challenge', params: { friend: f, still } }, stage: { show: 'heavy', parked: FULL_BAYS, look: ANCHOR } });

const NEWS = freeze({ stops: ['parts-20', 'parts-150', 'grenade', 'bayonet'], loops: 0, parts: 1000, units: [], stickers: ['grenade', 'bayonet'], camos: ['rust', 'shadow', 'splinter'] });
const NEW_EMOTES = freeze({ stops: ['locked-on', 'crushed'], loops: 0, parts: 0, units: [], stickers: [], camos: [], emotes: ['locked', 'crushed'] });
const REFUND = freeze({ stops: [], loops: 0, parts: 0, units: [], stickers: [], camos: [], back: 1700, refund: { parts: 1700, units: ['heavy', 'atgm', 'airdefence'] } });
const BOTH_NEWS = freeze({ ...NEWS, back: 3700, refund: { parts: 3500, units: ['heavy', 'breaker', 'atgm', 'airdefence', 'howitzer'] } }); // J10i, then J10f
const MORE_NEWS = freeze({ ...NEWS, parts: 6150, units: ['laser'], stickers: given(12100, 'stickers').slice(8), camos: given(12100, 'camos').slice(3) });

// The rank figure that grows (#484): each rank as the design draws it, `n` units destroyed in it, `ago` seconds after the last battle.
const GROWS = { rookie: [30, 90], gunner: [75, 210], corporal: [205, 310], sergeant: [470, 920], demolisher: [720, 1240], marine: [1150, 1420] };
const fought = (rp, parts, n, over = {}, ago = 0) => { const p = traveller(rp, parts, { account: 'apple', sticker: 'anchor', ...over }); return freeze({ ...p, counts: { look: { rank: p.rank, n, ago } } }); };
const inLook = (name, look, over = {}, ago = 0) => { const [rp, parts] = GROWS[name], id = CATALOG.ranks.find((r) => r.points > rp).id - 1; return fought(rp, parts, look > 1 ? stepsOfRank(id)[look - 2] : 0, over, ago); };
const grownHangar = (name, look, over, ago) => ({ route: 'hangar', state: online(inLook(name, look, over, ago)), stage: { show: 'heavy', parked: FULL_BAYS, look: ANCHOR } });
/** A battle of rank `rank` from `was` to `n` units destroyed in it; `up`: the new rank it brought. */
const grew = (outcome, damage, [rp, rank, parts], was, n, up = null) => {
  const d = n - was, look = freeze({ rank, from: lookOf(rank, was), to: lookOf(rank, n), n, destroyed: d, next: toNextLook(rank, n) });
  return fight(`b-look-${rank}-${n}`, outcome, 'buildings', 702, numbers(damage, d, 4), numbers(2100, 4, d), gains(outcome, damage, [rp, rank, parts], { look, ...up }));
};
const told = (r, rp, parts, n, step = 'done', held = null, over = {}) => earned(r, step, fought(rp, parts, n, over), held ? { held } : {});
const NEAR = grew('loss', 1000, [205, 3, 310], 12, 13), THIRD = grew('win', 3240, [235, 3, 343], 13, 20), ALL_FOUR = grew('loss', 1000, [490, 4, 987], 26, 30), TWO_LOOKS = grew('loss', 1000, [44, 2, 117], 0, 5);
const GUNNER_TOP = grew('win', 1000, [44, 2, 117], 5, 8), PROMOTED = grew('win', 3240, [317, 3, 451], 20, 26, { ranks: [4], units: ['heavy'], camos: ['city'], stops: ['sergeant'] });
const GUNNER = { name: COMMANDER.name, rank: 2, sticker: 'wolf', camo: 'woodland' }, DEMOLISHER = { name: 'Kestrel_77', rank: 5, sticker: 'skull', camo: 'brush' };
const looksMeet = (me, foe, over = {}) => ({ route: 'versus', params: { still: true, progress: 0.58, battle: { ...VERSUS, me: { ...GUNNER, figure: me }, foe: { ...DEMOLISHER, figure: foe }, score: EVEN, ...over } }, state: online(COMMANDER) });
const TOP = { look: 4, ago: 0 };

/** Every rank that grows in its last look, reached in this battle: behind the rewards (`J10-top-gunner`), and stepping back at the promotion (`J10-up-gunner`). */
const LAST_LOOKS = Object.fromEntries(Object.entries(GROWS).flatMap(([name, [rp, parts]]) => {
  const { id } = CATALOG.ranks.findLast((r) => r.points <= rp), n = stepsOfRank(id)[2], next = CATALOG.ranks[id];
  return [[`J10-top-${name}`, told(grew('win', 1000, [rp - 1, id, parts], n - 1, n), rp, parts, n, 'done', { look: 4, moment: 'stand' })],
    [`J10-up-${name}`, told(grew('win', 3240, [next.points - 5, id, parts], n - 1, n, { ranks: [id + 1], units: [], camos: [], stops: [] }), next.points + 77, parts, 0, `rank:${id + 1}`)]];
}));

export const STATES = {
  ...LAST_LOOKS,
  J03t: grownHangar('rookie', 4), J03u: grownHangar('gunner', 4), J03v: grownHangar('corporal', 4), J03w: grownHangar('sergeant', 4), J03x: grownHangar('demolisher', 4),
  J03y: grownHangar('corporal', 1), J03z: grownHangar('corporal', 2), J03aa: grownHangar('corporal', 3),
  J03ab: grownHangar('rookie', 4, { name: 'WWWWWWWWWWWWWWWW' }), J03ad: grownHangar('demolisher', 4, { name: 'WWWWWWWWWWWWWWWW' }), // 667 x 375; J03ac and J03ae are these with &insets=0,59,21,59
  J03af: grownHangar('marine', 2), J03ag: grownHangar('marine', 3), J03ah: grownHangar('marine', 4), J03ai: grownHangar('marine', 4, { name: 'WWWWWWWWWWWWWWWW' }),
  'J03z-day': grownHangar('corporal', 2, {}, 86400), 'J03z-week': grownHangar('corporal', 2, {}, 604800), // the fire a day and a week after the last battle
  J07g: looksMeet(TOP, TOP), // J07h is this one with 667,375
  'J07g-old': looksMeet(undefined, undefined), // a server from before #484: today's figures
  'J07g-mixed': looksMeet({ look: 2, ago: 3600 }, undefined, { foe: KESTREL }), // against a rank with one look
  'J07g-rematch': looksMeet({ look: 3, ago: 0 }, { look: 3, ago: 40 }, { rematch: { battle: 'b-win', rp: 25, parts: 124 } }),
  J10n: told(NEAR, 235, 343, 13),
  J10o: told(THIRD, 317, 451, 20, 'done', { look: 2, moment: 'lit' }), J10p: told(THIRD, 317, 451, 20, 'done', { look: 3, moment: 'blast' }), J10q: told(THIRD, 317, 451, 20, 'done', { look: 3, moment: 'stand' }),
  J10aa: told(THIRD, 317, 451, 20, 'done', { look: 3, moment: 'blast' }), J10ab: told(THIRD, 317, 451, 20, 'done', { look: 3, moment: 'stand' }), J10ac: told(THIRD, 317, 451, 20), // at 667 x 375
  J10r: told(ALL_FOUR, 520, 1020, 30),
  J10s: told(TWO_LOOKS, 74, 150, 5, 'done', { look: 2, moment: 'lit' }), J10t: told(TWO_LOOKS, 74, 150, 5, 'done', { look: 3, moment: 'stand' }),
  J10v: told(PROMOTED, 399, 559, 0, 'done', { look: 4, moment: 'stand' }), J10w: told(PROMOTED, 399, 559, 0, 'rank:4', null, { news: { loadout: true, look: true } }),
  'J10t-top': told(GUNNER_TOP, 98, 150, 8, 'done', { look: 4, moment: 'stand' }), // the Gunner with his machine gun, as small as in the hangar
  'J10o-count': told(THIRD, 317, 451, 20, 'count'), 'J10s-count': told(TWO_LOOKS, 74, 150, 5, 'count'), 'J10v-count': told(PROMOTED, 399, 559, 0, 'count'), // they play by themselves
  J05ao: { route: 'profile', state: online(fought(205, 310, 12, { stats: { battles: 5, won: 2, destroyed: 43, parts: 400 } })) },
  'J05ao-top': { route: 'profile', state: online(inLook('demolisher', 4, { name: 'WWWWWWWWWWWWWWWW', stats: { battles: 1141, won: 984, destroyed: 11010, parts: 113900 } })) },
  J05ap: { route: 'road', state: online(fought(205, 310, 12)) }, 'J05ap-wide': { route: 'road', state: online(inLook('demolisher', 4)) },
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
  J09h: ended(SCORED_WIN, COMMANDER, null, { field: true, count: 3 }), // #503: the buttons count
  J09g: ended(SCORED_WIN, COMMANDER, null, {}), // as J09a: without its battle every one of them stands over the hangar
  'J09-silent': ended(SCORED_WIN, COMMANDER, { state: 'silent' }),
  'J09d-long': ended(LONG_WIN, COMMANDER, { state: 'wants' }),
  'J09e-long': ended(LONG_WIN, COMMANDER, { state: 'asked', left: 9000 }),
  'J09f-long': ended(LONG_WIN, COMMANDER, { state: 'gone' }),
  'J09a-time': ended(as(WIN, { reason: 'time', seconds: 900 })),
  'J09a-left': ended(as(WIN, { reason: 'left', seconds: 214 })),
  'J09a-one': ended(as(WIN, { foe: { ...WIN.foe, buildingsLost: ['hq'] } })), // the HQ alone
  'J09b-left': ended(as(LOSS, { reason: 'left', seconds: 214, rewards: { ...LOSS.rewards, rp: { result: 0, score: 0 } } })),
  'J09b-time': ended(as(LOSS, { reason: 'time', why: 'damage', seconds: 900, me: { ...LOSS.me, hq: true }, foe: { ...LOSS.foe, hq: true } })), // they did more damage
  'J09c-time': ended(as(DRAW, { reason: 'time', seconds: 900 })),
  'J09c-server': ended(as(DRAW, { reason: 'server', seconds: 431 })),
  'J09a-long': ended(as(WIN, { foe: { ...WIN.foe, name: 'Marten_Armor_016', damage: 1234567, destroyed: 1234, lost: 999 }, me: numbers(987654, 4321, 1234) })),
  J10a: earned(WIN, 'done', traveller(2379, 1706)),
  J10b: earned(LOSS, 'done', traveller(2244, 1270)),
  J10e: earned(PASSED, 'done', traveller(2297, 1598)),
  J10g: earned(LEFT_SOON, 'done', traveller(2229, 1254)),
  J10h: earned(COMPUTER, 'done', traveller(2215, 1348)),
  'J10b-draw': earned(DRAW, 'done', traveller(2261, 1543)),
  'J10b-computer': earned(as(COMPUTER, { outcome: 'loss' }), 'done', traveller(2215, 1348)),
  'J10b-parts': earned(as(LOSS, { reason: 'left', rewards: { ...LOSS.rewards, rp: { result: 0, score: 0 }, after: { ...LOSS.rewards.after, rp: 2215 } } }), 'done'), // gave up: the parts alone
  'J10b-nothing': earned(as(LOSS, { reason: 'left', rewards: { ...LOSS.rewards, rp: { result: 0, score: 0 }, parts: 0, damage: 0, after: LOSS.rewards.before } }), 'done'), // gave up at once
  'J10e-three': earned(MANY_STOPS, 'done', traveller(585, 1050)),
  'J10e-first': earned(FIRST_UP, 'done', traveller(110, 300)),
  'J10e-end': earned(as(WIN, { rewards: gains('win', 3240, [17250, 15, 5000], { loops: 1, roadParts: 100 }) }), 'done', traveller(17332, 5308, { loopAt: 17300 })),
  'J10a-count': earned(PASSED, 'count', traveller(2297, 1598)), // the count runs (with &reduced=1: at once)
  J10c: earned(MARINE_UP, 'rank:6', traveller(912, 668, { news: { loadout: true, look: true } })),
  'J10c-full': earned(MARINE_UP, 'rank:6', traveller(912, 668, { loadout: ['buggy', 'light', 'heavy', 'breaker', 'lynx', 'mortar'] })), // PUT IN LOADOUT goes to J04s first
  'J10c-free': earned(as(MARINE_UP, { rewards: gains('win', 3240, [560, 4, 560], { ranks: [5], units: ['breaker'], camos: ['rust'], stops: ['demolisher'] }) }), 'rank:5', traveller(642, 668)),
  'J10c-two': earned(FIRST_UP, 'rank:3', traveller(110, 300, { news: { loadout: true, look: true } })),
  'J10c-general': earned(GENERAL_UP, 'rank:15', traveller(17022, 7108)),
  J10d: { ...earned(DEED, 'looks', traveller(2379, 1706)), stage: { show: 'artillery', frame: 'unit', parked: FULL_BAYS, look: ANCHOR } },
  'J10d-sticker': earned(as(DEED, { rewards: { ...DEED.rewards, camos: [], stickers: ['flame'] } }), 'looks', traveller(2379, 1706)),
  'J10d-many': earned(as(DEED, { rewards: { ...DEED.rewards, camos: ['urban', 'ice', 'ocean', 'jungle'], stickers: ['flame', 'skull', 'paw', 'swords', 'dogtags', 'sandbags'] } }), 'looks', traveller(2379, 1706)),
  'J10d-two': earned(DEED_TWO, 'looks', traveller(9200, 1706, WON_TOXIC)),
  J10f: { route: 'hangar', state: online(traveller(2215, 2240, { roadNews: NEWS })), over: { route: 'road_news', params: { news: NEWS } }, stage: { show: 'artillery', frame: 'unit', parked: FULL_BAYS, look: ANCHOR } },
  'J10f-many': { route: 'hangar', state: online(traveller(12100, 9000, { roadNews: MORE_NEWS })), over: { route: 'road_news', params: { news: MORE_NEWS } } },
  'J10f-parts': { route: 'hangar', state: online(traveller(30, 100)), over: { route: 'road_news', params: { news: { stops: ['parts-20'], loops: 0, parts: 100, units: [], stickers: [], camos: [] } } } },
  J10y: { route: 'hangar', state: online(traveller(2215, 1240, { roadNews: NEW_EMOTES })), over: { route: 'road_news', params: { news: NEW_EMOTES } }, stage: { show: 'artillery', frame: 'unit', parked: FULL_BAYS, look: ANCHOR } }, // #503: past the stops already
  J10x: earned(FIRST_EMOTE, 'done', traveller(152, 260)),
  J10i: { route: 'hangar', state: online(traveller(2215, 2940, { roadNews: REFUND })), over: { route: 'road_refund', params: { news: REFUND } }, stage: { show: 'heavy', parked: FULL_BAYS, look: ANCHOR } },
  'J10i-many': { route: 'hangar', state: online(traveller(2215, 5940, { roadNews: BOTH_NEWS })), over: { route: 'road_refund', params: { news: BOTH_NEWS } } },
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
  J04f: unitCode('heavy', {}, { tab: 'field' }),
  J04g: unitCode('mortar', {}, { tab: 'field', looked: true }, { stage: { show: 'mortar', view: { az: 135, el: 18 } } }), // looked round: seen from behind, the hint gone (#408)
  J04o: unitCode('heavy', {}, { out: true }), // the panel slid out (#427): the camera strolls
  'J04o-rear': unitCode('heavy', {}, { out: true }, { stage: { show: 'heavy', view: { az: 150, el: 16 } } }),
  J04q: unitCode('radar', { rp: 5500, rank: 10 }), // the Owl (#390)
  'J04q-field': unitCode('radar', { rp: 5500, rank: 10 }, { tab: 'field' }),
  J04p: unitCode('raider', { rp: 2850, rank: 7 }, { tab: 'field' }), // the Fox (#429): its words; the design's J04p is a sheet, its panel is this one
  'J04p-main': unitCode('raider', { rp: 2850, rank: 7 }),
  'J04p-locked': unitCode('raider'),
  'J04p-out': unitCode('raider', {}, { out: true }),
  'J04p-rear': unitCode('raider', {}, { out: true }, { stage: { show: 'raider', view: { az: 150, el: 16 } } }),
  J04w: unitCode('picket', { rp: 1350, rank: 6 }, { tab: 'field' }), // the Armadillo (#431): its words; the design's J04w is a sheet, its panel is this one
  'J04w-main': unitCode('picket', { rp: 1350, rank: 6 }),
  'J04w-locked': unitCode('picket'),
  'J04w-out': unitCode('picket', {}, { out: true }),
  'J04w-rear': unitCode('picket', {}, { out: true }, { stage: { show: 'picket', view: { az: 150, el: 16 } } }),
  J04x: unitCode('superheavy', { rp: 14500, rank: 14 }, { tab: 'field' }), // the Bear (#433): its words; the design's J04x is a sheet, its panel is this one
  'J04x-main': unitCode('superheavy', { rp: 14500, rank: 14 }),
  'J04x-locked': unitCode('superheavy'),
  'J04x-out': unitCode('superheavy', {}, { out: true }),
  'J04x-rear': unitCode('superheavy', {}, { out: true }, { stage: { show: 'superheavy', view: { az: 150, el: 16 } } }),
  J04t: unitCode('airstrike', VULTURE), // the Vulture (#437): its cart on the lift
  'J04t-field': unitCode('airstrike', VULTURE, { tab: 'field' }),
  'J04t-out': unitCode('airstrike', VULTURE, { out: true }),
  'J04t-rear': unitCode('airstrike', VULTURE, { out: true }, { stage: { show: 'airstrike', view: { az: 150, el: 16 } } }),
  'J04t-locked': unitCode('airstrike'),
  'J04t-loadout': { route: 'loadout', state: online(ROOKIE) }, // still to earn
  'J04t-rack': withSaves({ route: 'loadout', params: { chosen: 6 }, state: online(loadoutPlayer(VULTURE.units, VULTURE.loadout, { rp: 10000, rank: 12 })) }),
  'J04t-hub': { route: 'hangar', state: online(loadoutPlayer(VULTURE.units, VULTURE.loadout, { rp: 10000, rank: 12 })), stage: { show: 'heavy', parked: ['airstrike', 'light', 'lynx'], look: ANCHOR } },
  J04h: unitCode('mortar', {}, {}, { stage: { from: 'heavy', show: 'mortar', by: 'lift', at: 170 } }),
  J04i: unitCode('artillery'),
  J04j: { route: 'unit_texts', params: { units: DESIGN_UNITS }, state: unitState({}) },
  'J04e-offline': unitCode('heavy', {}, {}, { conn: 'offline' }),
  S3: unitCode('mortar', {}, { tab: 'field' }, { stage: { show: 'mortar' } }), // with &insets=0,59,21,59
  J04a: withSaves({ route: 'loadout', params: { units: DESIGN_UNITS }, state: online(ROOKIE) }),
  J04b: withSaves({ route: 'loadout', params: { units: DESIGN_UNITS, pending: 'lynx' }, state: atCommander(SAME_ROW) }),
  J04c: withSaves({ route: 'loadout', params: { units: DESIGN_UNITS, chosen: 2 }, state: atCommander(SAME_ROW) }),
  J04r: withSaves({ route: 'loadout', params: { units: DESIGN_UNITS, chosen: 2 }, state: { ...atCommander(SAME_ROW), switches: { ...OPEN, off: ['light'] } } }), // #480
  'J04r-home': withSaves({ route: 'loadout', params: { units: DESIGN_UNITS }, state: { ...atCommander(SAME_ROW), switches: { ...OPEN, off: ['mortar', 'light', 'heavy'] } } }),
  J04d: withSaves({ route: 'loadout', params: { units: DESIGN_UNITS }, state: atCommander(FULL_ROW) }),
  J04m: withSaves({ route: 'loadout', params: { units: DESIGN_UNITS, pending: 'mortar' }, state: atCommander(FULL_ROW) }),
  J04s: withSaves({ route: 'loadout', params: { units: DESIGN_UNITS, pending: 'airdefence', put: true }, state: atCommander(FULL_ROW) }), // #487: PUT IN LOADOUT with six in it
  J04n: withSaves({ route: 'loadout', params: { units: CROWD.units }, state: CROWD.state }),
  S2: withSaves({ route: 'loadout', params: { units: DESIGN_UNITS, chosen: 2 }, state: atCommander(SAME_ROW) }), // with &insets=0,59,21,59

  // The rank road (#453). J05m is J05h with 667,375; J05ae too.
  J05h: road(2215, 1240),
  J05i: road(0, 0),
  J05j: road(4430, 1980),
  J05k: road(17420, 5310, { loopAt: 17300 }),
  J05n: road(1300, 840), // the Armadillo's stop (#431) is the next one
  'J05n-stop': road(1300, 840, { over: at('armadillo') }),
  J05l: road(2215, 1240, { over: { route: 'road_stop', params: { key: 'lieutenant' } } }),
  J05m: road(2215, 1240),
  J05p: road(2215, 1240, { over: at('commander') }),
  'J05p-full': road(2215, 1240, { loadout: ['buggy', 'light', 'heavy', 'breaker', 'lynx', 'mortar'], over: at('commander') }), // PUT IN LOADOUT opens J04s
  // #493: the message of a stop page, after a tap: a unit that is off, and a save that had no answer
  'J05p-off': ((s) => ({ ...s, state: { ...s.state, switches: { ...OPEN, off: ['airdefence'] } } }))(road(2215, 1240, { over: at('commander') })),
  'J05p-lost': ((s) => ({ ...s, answers: { 'loadout.set': () => ({ ok: false, error: 'timeout' }) } }))(road(2215, 1240, { over: at('commander') })),
  J05aa: road(2215, 1240, { loadout: row(['buggy', 'light', 'heavy', 'breaker', 'airdefence']), over: at('commander') }),
  J05ab: road(9200, 3120, WON_TOXIC),
  J05ac: road(9200, 3120, { ...WON_TOXIC, over: at('toxic') }),
  'J05l-vulture': road(9200, 3120, { ...WON_TOXIC, over: at('major') }), // the Vulture (#437), still to come
  'J05aa-vulture': road(10040, 3120, { ...WON_TOXIC, units: VULTURE.units, over: at('major') }), // and given
  'J05l-bear': road(14100, 5200, { over: at('brigadier') }), // the Bear (#433), still to come, with a camo and parts
  'J05h-bear': road(14100, 5200),
  'J05l-two': road(2215, 1240, { stats: { ...COMMANDER.stats, won: 34 }, over: at('toxic') }), // locked, with two ways
  J05z: road(2215, 1240, { params: { key: 'ace' } }),
  J05ae: road(16480, 28750, { params: { key: 'colonel' } }),
  'J05h-above': road(2215, 1240, { units: [...HAVE, 'howitzer', 'uav'] }), // bought before #487: two units of ranks to come
  'J05l-above': road(2215, 1240, { units: [...HAVE, 'howitzer', 'uav'], over: at('lieutenant') }),
  J05as: road(4300, 1240, { over: { route: 'road_stop', params: { key: 'iron-skull' } } }), // #503
  'J05as-far': road(2215, 1240, { over: { route: 'road_stop', params: { key: 'iron-skull' } } }),
  J05ar: road(1090, 640),
  J05q: road(2215, 1240, { over: { route: 'road_stop', params: { key: 'shadow' } } }),
  'J05l-yours': road(2215, 1240, { over: { route: 'road_stop', params: { key: 'sergeant' } } }),
  'J05l-parts': road(2215, 1240, { over: { route: 'road_stop', params: { key: 'parts-2250' } } }),
  'J05l-sticker': road(2215, 1240, { over: { route: 'road_stop', params: { key: 'tank' } } }),
  'J05l-general': road(2215, 1240, { over: { route: 'road_stop', params: { key: 'general' } } }),
  'J05h-on': road(2000, 1240), // exactly on a stop
  'J05h-fox': road(2900, 1240), // past the Fox's stop between two ranks
  'J05h-short': road(1999, 1240), // one point short of a rank
  'J05k-far': road(50000, 99999, { loopAt: 49700 }),
  'J05h-far': road(2215, 1240, { params: { key: 'general' } }),
  'J05h-top': road(2215, 1240, { params: { key: 'brigadier' } }),
  'J05h-mid': road(2215, 1240, { params: { key: 'captain' } }),
  'J05h-offline': road(2215, 1240, { conn: 'offline' }),
  'J05h-cold': { route: 'road', state: { conn: 'offline', catalog: null, player: COMMANDER } },

  // The profile (#278). J05d: Commander, 2 215 points; the others are the edges of the bar.
  J05d: { route: 'profile', state: online(COMMANDER) }, // from the hangar's figure; from the road the back button leads to it
  'J05d-rookie': { route: 'profile', state: online(ROOKIE) },
  'J05d-wide': { route: 'profile', state: online(player({ ...COMMANDER, name: 'WWWWWWWWWWWWWWWW' })) }, // #493: sixteen of the widest letter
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
  J03aj: { route: 'hangar', state: online(COMMANDER), over: { route: 'settings', params: { tab: 'Display' } } }, // #524
  S1: { route: 'hangar', state: online(COMMANDER), stage: { show: 'heavy', parked: FULL_BAYS, look: ANCHOR } }, // with &insets=0,59,21,59 (top, right, bottom, left)
  'J03a-long': { route: 'hangar', state: online(player({ name: 'Marten_Armor_016', parts: 99999, rp: 17000, rank: 15 })) }, // the longest name and the most parts
  // what the owner switched (#480)
  J03j: { route: 'hangar', state: online(COMMANDER, { switches: { ...OPEN, message: { id: 0, text: 'Tonight at 22:00 the game is closed for ten minutes.' } } }), stage: { show: 'heavy', parked: FULL_BAYS, look: ANCHOR } },
  'J03j-long': { route: 'hangar', state: online(ROOKIE, { switches: { ...OPEN, message: { id: 0, text: 'W'.repeat(30) + ' and the longest message there can be, of a hundred and twenty letters, on two lines or on three' } } }) },
  'J03j-poor': { route: 'hangar', state: online(player({ ...COMMANDER, parts: 5 }), { switches: { ...OPEN, message: { id: 0, text: 'Tonight at 22:00 the game is closed for ten minutes.' } } }), stage: { show: 'heavy', parked: FULL_BAYS, look: ANCHOR } }, // no unit for sale can be paid: nothing about it, and the message in its own place (#491)
  J03k: { route: 'hangar', state: online(COMMANDER, { switches: { ...OPEN, closed: { at: TONIGHT } } }), stage: { show: 'heavy', parked: FULL_BAYS, look: ANCHOR } },
  'J03k-soon': { route: 'hangar', state: online(COMMANDER, { switches: { ...OPEN, closed: { at: null } } }) },
  'J03e-noai': { route: 'hangar', state: online(COMMANDER, { switches: { ...OPEN, ai: false } }), over: { route: 'settings', params: { tab: 'Game' } } },
  // The messages (#492). `say`: [the word, {good}]; `update`: the app's line.
  J03l: { route: 'hangar', state: online(COMMANDER, { conn: 'offline' }), stage: { show: 'heavy', parked: FULL_BAYS, look: ANCHOR } },
  J03m: { route: 'hangar', state: online(COMMANDER), stage: { show: 'heavy', parked: FULL_BAYS, look: ANCHOR }, say: ['Kestrel_77 has been challenged.', { good: true }] },
  J03n: { route: 'hangar', state: online(COMMANDER, { switches: { ...OPEN, closed: { at: TONIGHT }, message: { id: 0, text: 'Tonight at 22:00 the game is closed for ten minutes. A battle that runs is played to its end. See you all back in a bit.' } } }), stage: { show: 'heavy', parked: FULL_BAYS, look: ANCHOR }, say: ['You and Kestrel_77 are friends.', { good: true }] },
  'J03m-red': { route: 'hangar', state: online(COMMANDER), over: { route: 'settings', params: { tab: 'Game' } }, say: ['Something went wrong on the server. Try again in a minute.'] },
  'J03j-update': { route: 'hangar', state: online(COMMANDER), update: 'Update ready: close and reopen the app' },
  J01c: { route: 'start', state: online(null), update: 'Update the app in the Play Store' }, // #498
  J02e: { route: 'name', params: { name: 'Marten' }, state: online(NEW_PLAYER('name', { name: 'Marten_41' })), answers: free, update: 'Update the app in the Play Store' },
  'J03l-settings': { route: 'hangar', state: online(COMMANDER, { conn: 'offline' }), over: { route: 'settings', params: { tab: 'Game' } } },
  J02d: { route: 'name', params: { name: 'Marten' }, state: online(NEW_PLAYER('name'), { conn: 'offline' }) },
  J04u: { route: 'loadout', params: { units: DESIGN_UNITS }, state: online(COMMANDER, { conn: 'offline' }) },
  J05af: offline(lookCode({ what: 'camo' }, { sticker: 'anchor', camo: 'desert' })),
  'J09a-offline': offline(ended(SCORED_WIN)),
  'J06-offline': { route: 'hangar', state: online(COMMANDER, { conn: 'offline', search: { state: 'searching', elapsed: 7, at: 0 } }), over: { route: 'search', params: { still: true, elapsed: 7 } } },
  'J05l-offline': offline(road(2215, 1240, { over: { route: 'road_stop', params: { key: 'lieutenant' } } })),
  J05ag: { route: 'profile', state: online(COMMANDER, { conn: 'offline' }) },
  'J03b-offline': { route: 'hangar', state: online(COMMANDER, { conn: 'offline' }) },
  // Opening and first start (#273). `loading`: #loading in one of its shapes (screens/loading/loading.js), no screen; `answers`: what the made-up link says.
  J00a: { loading: { mode: 'start', steps: { files: 1, hangar: 1, server: 0.425 } }, state: {} }, // 62 %
  J00b: { loading: { mode: 'update', done: 12.4e6, total: 30e6 } , state: {} },
  'J00b-ask': { loading: { mode: 'ask', bytes: 30e6 }, state: {} },
  'J00b-ios': { loading: { mode: 'update', done: 30e6, total: 30e6, restart: true }, state: {} },
  J00c: { loading: { mode: 'offline', conn: 'offline', seconds: 8 }, state: {} },
  'J00c-maintenance': { loading: { mode: 'offline', conn: 'maintenance', seconds: 8 }, state: {} },
  J00d: { loading: { mode: 'closed', closed: { at: TONIGHT } }, state: {} },
  'J00d-soon': { loading: { mode: 'closed', closed: { at: null } }, state: {} },
  J00e: { loading: { mode: 'old' }, state: {} },
  J00f: { loading: { mode: 'old', text: NEEDED_TEXT }, state: {} }, // #498
  'J00f-broken': { loading: { mode: 'old', text: BROKEN_TEXT }, state: {} },
  'J00f-app': { loading: { mode: 'old', text: STORE_TEXT }, state: {} },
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
  J05e: { ...lookCode({ what: 'camo', inspect: 'zebra' }, { camo: 'desert' }), stage: { show: 'light' } }, // a locked camo on another unit (#322)
  J05g: { ...lookCode({ what: 'sticker', out: true }), stage: { show: 'heavy', frame: 'full' } }, // the panel slid out (#427)
  J05r: buyCode({ what: 'camo', inspect: 'patchwork' }), // #472: a camo for sale
  J05s: buyCode({ what: 'camo', inspect: 'patchwork' }, {}, { over: { route: 'camo_buy', params: { look: 'patchwork' } } }),
  J05t: buyCode({ what: 'camo', inspect: 'patchwork' }, { parts: 240 }),
  J05u: buyCode({ what: 'camo', inspect: 'galaxy' }),
  J05ad: buyCode({ what: 'camo', inspect: 'toxic' }), // #487: two ways to it
  J05v: buyCode({ what: 'camo' }, { parts: 640, camo: 'patchwork', camos: [...BUYER.camos, 'patchwork'] }),
  J05w: buyCode({ what: 'sticker', inspect: 'roadhare' }, { camo: 'woodland' }),
  J05aq: buyCode({ what: 'sticker', inspect: 'foxfire' }, { camo: 'woodland' }), // #486: the insignia of the Fox
  J05f: { ...lookCode({ what: 'camo' }, { camo: 'desert' }), stage: { show: 'light' } }, // the own camo on another unit (#322)
  'J05c-won': lookCode({ what: 'sticker', inspect: 'mine' }), // a deed: 'Win 59 battles · 34 of 59'
  'J05a-offline': { ...lookCode({ what: 'sticker' }), state: online(MARINE, { conn: 'offline' }) },
};
// #498 (J12b): too old for the server: '<code>-old'. No connection never shows then; the loadout and the result have the text too.
for (const code of ['J03l', 'J04u', 'J09a']) STATES[`${code}-old`] = { ...STATES[code], state: { ...STATES[code].state, conn: 'old' }, update: NEEDED_TEXT };
// #498 (J12b): the app's line on every other screen: '<code>-update'. The loadout and the result show none.
for (const code of ['J02b', 'J05b', 'J04e', 'J05d', 'J11a', 'J05h', 'J03e', 'J04d', 'J09a']) STATES[`${code}-update`] = { ...STATES[code], update: 'Update the app in the Play Store', ...(code === 'J04e' && { say: ['The server did not answer. Try again.'] }) };
