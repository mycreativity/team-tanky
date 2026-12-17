// Made-up states for the screens (#267): ?journey=1&screen=J03a opens that screen with this state, without a socket, so every
// screen can be reached and photographed (tools/screenshot.sh). Each part adds its codes to STATES:
//   code: {route, params?, state, over?: {route, params}}   `over`: a dialog on top
// The numbers are those of the pictures in art/brand-v2/screens. Units: src/sim/kinds.js; the Heron, the Mantis and the Rhino do not exist yet.

import { isKind } from '../../sim/kinds.js';
import { STICKERS } from '../data/looks.js';

const KNOWN = (kinds) => kinds.filter(isKind);
const PLACES = 6;
const row = (kinds) => { const k = KNOWN(kinds); return [...k, ...Array(PLACES - k.length).fill(null)]; };
const freeze = (o) => Object.freeze(o);

export const CATALOG = freeze({
  rev: 1,
  ranks: [0, 100, 350, 900, 2000, 3500, 5500, 8000, 12000, 17000].map((points, i) => ({ id: i + 1, points, units: i === 0 ? KNOWN(['buggy', 'mortar', 'lynx', 'light']) : i === 4 ? KNOWN(['artillery']) : [], stickers: [], camos: [] })),
  prices: { heavy: 1000 },
  rewards: { win: 20, draw: 10, rpPer: 2500, partsPer: 100 },
});

const player = (over) => freeze({
  rev: 1, id: 'p1', name: 'Marten', setup: 'done', rp: 0, rank: 1, parts: 0, units: KNOWN(['buggy', 'mortar', 'lynx', 'light']), loadout: row(['buggy', 'mortar', 'lynx', 'light']),
  sticker: 'anchor', camo: 'woodland', stickers: ['anchor'], camos: ['woodland'], stats: { battles: 0, won: 0, destroyed: 0, parts: 0 }, lastParts: [], news: { loadout: false, look: false }, account: null, ...over,
});
/** A new player (J03a). */
export const ROOKIE = player();
/** The returning player of J03b: rank 5, 2 215 points. */
export const COMMANDER = player({
  rp: 2215, rank: 5, parts: 1240, units: KNOWN(['buggy', 'mortar', 'lynx', 'light', 'heavy', 'artillery']), loadout: row(['buggy', 'light', 'heavy', 'artillery']),
  stats: { battles: 141, won: 84, destroyed: 1010, parts: 13900 }, lastParts: [124, 98, 140, 61, 110], account: 'apple',
});

const online = (p, over = {}) => ({ conn: 'online', catalog: CATALOG, player: p, ...over });

// The first start (#273): the player J01 made, with a call sign, and the look of the start: six stickers and the first camo.
const START_STICKERS = STICKERS.filter((s) => s.get.start).map((s) => s.id);
const NEW_PLAYER = (setup, over) => player({ setup, stickers: START_STICKERS, ...over });
const free = { 'name.check': () => ({ ok: true, free: true }) };
const taken = { 'name.check': () => ({ ok: false, error: 'taken', names: ['Marten_77', 'MartenTanks', 'Iron_Marten'] }) };
const answers = (error) => ({ 'name.check': () => ({ ok: false, error }) });

export const STATES = {
  J03a: { route: 'hangar', state: online(ROOKIE) },
  J03b: { route: 'hangar', state: online(COMMANDER) },
  J03g: { route: 'hangar', state: online(player({ ...COMMANDER, news: { loadout: true, look: false } })) },
  J03e: { route: 'hangar', state: online(COMMANDER), over: { route: 'settings', params: { tab: 'Game' } } },
  S1: { route: 'hangar', state: online(COMMANDER) }, // with &insets=0,59,21,59 (top, right, bottom, left)
  'J03a-long': { route: 'hangar', state: online(player({ name: 'Marten_Steenweg1', parts: 99999, rp: 17000, rank: 10 })) }, // the longest name and the most parts
  'J03b-offline': { route: 'hangar', state: online(COMMANDER, { conn: 'offline' }) },
  // Opening and first start (#273). `loading`: #loading in one of its shapes (screens/loading/loading.js), no screen; `answers`: what the made-up link says.
  J00a: { loading: { mode: 'start', steps: { files: 1, hangar: 1, server: 0.425 } }, state: {} }, // 62 %
  J00b: { loading: { mode: 'update', done: 12.4e6, total: 30e6 } , state: {} },
  'J00b-ask': { loading: { mode: 'ask', bytes: 30e6 }, state: {} },
  'J00b-ios': { loading: { mode: 'update', done: 30e6, total: 30e6, ios: true }, state: {} },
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
};
