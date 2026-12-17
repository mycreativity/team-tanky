// Made-up states for the screens (#267): ?journey=1&screen=J03a opens that screen with this state, without a socket, so every
// screen can be reached and photographed (tools/screenshot.sh). Each part adds its codes to STATES:
//   code: {route, params?, state, over?: {route, params}}   `over`: a dialog on top
// The numbers are those of the pictures in art/brand-v2/screens. Units: src/sim/kinds.js; the Heron, the Mantis and the Rhino do not exist yet.

import { isKind } from '../../sim/kinds.js';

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

// The hangar's units as in the design's pictures (art/brand-v2/render/README.md): `stage` (stage/parking.js applyMadeStage).
const NEW_BAYS = KNOWN(['buggy', 'salvage', 'mortar', 'lynx']), FULL_BAYS = KNOWN(['salvage', 'artillery', 'light', 'lynx']);
const ANCHOR = { sticker: 'anchor', camo: 'woodland' };
const stageOnly = (stage, p = COMMANDER) => ({ route: 'stage', state: online(p), stage });

export const STATES = {
  J03a: { route: 'hangar', state: online(ROOKIE), stage: { show: 'light', parked: NEW_BAYS, look: ANCHOR } },
  J03b: { route: 'hangar', state: online(COMMANDER), stage: { show: 'heavy', parked: FULL_BAYS, look: ANCHOR } },
  J03d: { route: 'hangar', state: online(ROOKIE), stage: { show: 'light', by: 'drive', at: 1014, parked: NEW_BAYS, look: ANCHOR } },
  'J03a-stage': stageOnly({ show: 'light', parked: NEW_BAYS, look: ANCHOR }, ROOKIE),
  'J03b-stage': stageOnly({ show: 'heavy', parked: FULL_BAYS, look: ANCHOR }),
  'J03d-stage': stageOnly({ show: 'light', by: 'drive', at: 1014, parked: NEW_BAYS, look: ANCHOR }, ROOKIE),
  'J04e-stage': stageOnly({ frame: 'unit', show: 'heavy', parked: FULL_BAYS, look: ANCHOR }),
  'J04h-stage': stageOnly({ frame: 'unit', from: 'heavy', show: 'mortar', by: 'lift', at: 170, parked: FULL_BAYS, look: ANCHOR }),
  'J05a-stage': stageOnly({ frame: 'look', show: 'heavy', parked: FULL_BAYS, look: { sticker: 'wolf', camo: 'woodland' } }),
  J03g: { route: 'hangar', state: online(player({ ...COMMANDER, news: { loadout: true, look: false } })) },
  'J03b-offline': { route: 'hangar', state: online(COMMANDER, { conn: 'offline' }) },
};
