// The emotes (#503): what a player can send the other one in a battle and on the end screen. Data only, shared by the page and the server. The
// first is everybody's; the others stand on the Tour of Duty (road.js `emotes`). A player has those of the stops it passed: nothing more is
// stored. How they look: src/ui/emote_clips.js; how they sound: assets/audio, emote_<id>.
//
// The order counts: a page says in its hello how many it knows (`emotes`), and hears of no later one. Add at the end, never take one out.

import { STOPS } from './road.js';

export const EMOTES = Object.freeze([
  { id: 'salute', name: 'Salute' },
  { id: 'locked', name: 'Locked on' },
  { id: 'crushed', name: 'Crushed' },
  { id: 'skull', name: 'Iron skull' },
].map((e) => Object.freeze(e)));

/** Seconds between two emotes of one player. The server counts; the page only keeps its button still for as long. */
export const EMOTE_EVERY = 4;

const START = 'salute';
const byId = new Map(EMOTES.map((e, i) => [e.id, { ...e, i }]));
const stopOf = new Map(STOPS.flatMap((s) => (s.emotes ?? []).map((id) => [id, s.id])));

export const isEmote = (id) => byId.has(id);
export const emoteName = (id) => byId.get(id)?.name ?? '';
/** The id of the stop that gives emote `id`, or null: everybody has it. */
export const stopOfEmote = (id) => stopOf.get(id) ?? null;
/** The emotes of who passed the stops with these ids, in the order of EMOTES. */
export const emotesOf = (stops) => EMOTES.filter(({ id }) => id === START || stops.includes(stopOf.get(id))).map((e) => e.id);
/** Whether a page that knows the first `n` emotes knows this one. */
export const knowsEmote = (n, id) => (byId.get(id)?.i ?? Infinity) < n;
