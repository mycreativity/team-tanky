// What the hangar (J03) shows and does, without DOM (#274). `state` is the store's; the screen only draws and calls.

import { isShown } from '../../../sim/kinds.js';
import { rankInfo } from '../../data/ranks.js';
import { view as profileView } from '../profile/model.js';
import { fierceness, grows, ownFigure } from '../../data/rank_looks.js';
import { stickerOf } from '../../data/looks.js';
import { lookOfBattle } from '../result/model.js';
import { asking } from '../../friends.js';
import { OLD_WORDS, openLine, switchesOf, usable, whyNot } from '../../switches.js';

export const TURNTABLE_KEY = 'wolfram.turntable'; // the unit that stood on the turntable last (#276 and #277 write it)
export const PARKED_MAX = 5; // the bays that show (J03a)
const DEFAULT_UNIT = 'light'; // the Jackal: a new player's first unit on the turntable

/**
 * The figure of the player (#484) for ui/rank_figure.js, with `place` 'hangar' | 'rewards'; null for a rank with one look. `state.figure` {rank, look, moment?, held?, over?} is what the
 * rewards show while they are open; `over`: they draw him themselves (a narrow screen). Before they are, a battle that is not told yet leaves him as he was: the change is seen where it is told.
 */
export function figureView(state, now = Date.now()) {
  const { player, figure, results } = state;
  if (!player) return null;
  const own = ownFigure(player, now), wait = figure ? null : (results ?? []).map(lookOfBattle).find((k) => k && (k.to > k.from || k.rank !== player.rank));
  const f = figure ?? (wait ? { rank: wait.rank, look: wait.from } : own);
  if (!grows(f.rank)) return null;
  const s = stickerOf(player.sticker);
  return {
    place: figure && !figure.over ? 'rewards' : 'hangar', ...(figure?.over && { over: true }),
    is: { rank: f.rank, look: f.look, sticker: s ? `assets/ui/journey/${s.file}` : null, fire: f.look < 2 || f.moment === 'blast' ? 0 : figure ? 1 : Math.round(fierceness(own.ago) * 100) / 100, sides: 'both', moment: f.moment ?? null, held: !!f.held },
  };
}

/** What the hangar draws, from the state. `empty`: no player to show yet ('opening' | 'offline' | 'maintenance'). */
export function view(state, now = Date.now()) {
  const { player, conn, busy } = state;
  if (!player) return { empty: conn === 'offline' ? 'offline' : conn === 'maintenance' ? 'maintenance' : 'opening', offline: true };
  const offline = conn !== 'online', { closed } = switchesOf(state);
  return {
    empty: null, offline, figure: figureView(state, now),
    name: player.name, rank: player.rank, rankName: rankInfo(player.rank).name, plain: rankInfo(player.rank).figure, rp: player.rp, parts: player.parts,
    bar: profileView(state).bar, toNextLine: profileView(state).toNextLine, // the profile plate's bar and line (#342)
    asking: asking(state.friends), // the number on the people button (#399)
    newLoadout: !!player.news?.loadout, newLook: !!player.news?.look,
    closed: closed && { head: 'Closed for a moment', line: openLine(closed).replace(/\.$/, '') }, // J03k (#480)
    battle: { disabled: offline || !!closed, busy: busy === 'search' }, loadout: { disabled: offline }, look: { disabled: offline },
  };
}

/** What a grey button says when it is tapped. */
export const SAY = Object.freeze({ offline: 'No connection. This needs the server.', maintenance: 'Back in a moment. We are working on the game.', old: OLD_WORDS, off: 'Your units are off for now. Pick another one first.' });

/** The buttons whose screens change things on the server: without it they are grey, and a tap says why. */
export const NEEDS_SERVER = Object.freeze(['battle', 'loadout', 'look', 'parts']); // the parts plate opens the camos: they are what parts buy (#487)

/**
 * What a tap does: {open: route, params?, seen?: 'loadout' | 'look'}, {battle: true}, {say: 'offline' | 'maintenance'} (grey: the screen tells
 * why) or {say: 'off', open: 'loadout'} (#480: every unit of the loadout is off); null when nothing happens.
 */
export function tap(state, what) {
  const v = view(state), { player } = state;
  if (v.empty) return what === 'menu' ? { open: 'settings' } : null;
  if (NEEDS_SERVER.includes(what) && v.offline) return { say: whyNot(state.conn) };
  if (what === 'battle' && !v.closed && player.loadout.some(Boolean) && !usable(player.loadout, state).length) return { say: 'off', open: 'loadout' };
  if (what === 'battle') return v.battle?.busy || v.closed ? null : { battle: true };
  const route = { menu: 'settings', friends: 'friends', profile: 'profile', road: 'road', loadout: 'loadout', parts: 'look', look: 'look' }[what];
  if (!route) return null;
  const seen = (route === 'loadout' && v.newLoadout) || (route === 'look' && v.newLook) ? route : null;
  return { open: route, ...(what === 'parts' && { params: { what: 'camo' } }), ...(seen && { seen }) };
}

/**
 * What a tap on a unit in the picture does (#343): the one on the turntable opens its page (offline too: the page reads the catalogue, it
 * asks the server nothing), a parked one goes onto the turntable ({turntable: kind}, the one there parks). `hit` is the stage's unitAt().
 */
export function tapUnit(state, hit) {
  if (hit?.where === 'door') return { door: true }; // the roller door, up or down (#407)
  if (!hit || !hit.kind || !state.player) return null;
  if (hit.where === 'turntable') return { open: 'unit', params: { kind: hit.kind } };
  return hit.where === 'parked' && isShown(hit.kind) ? { turntable: hit.kind } : null;
}

export const TAP_MOVE = 8, TAP_MS = 300; // px and ms: a press that moved or lasted more is a drag or a hold, not a tap (#343)
/** Whether a press `down` {x, y, t} and its release `up` {x, y, t} make a tap. */
export const isTap = (down, up) => up.t - down.t <= TAP_MS && Math.hypot(up.x - down.x, up.y - down.y) <= TAP_MOVE;

/** The unit on the turntable: the last one if it is still in the loadout, else the Jackal, else the first place. */
export function turntableUnit(player, last = null) {
  const own = (player?.loadout ?? []).filter((k) => k && isShown(k));
  if (last && own.includes(last)) return last;
  return own.includes(DEFAULT_UNIT) ? DEFAULT_UNIT : own[0] ?? DEFAULT_UNIT;
}

/** What the stage is told: the unit on the turntable, the parked ones in bay order, the look. */
export function stageOf(player, last = null) {
  const kind = turntableUnit(player, last);
  const parked = (player?.loadout ?? []).filter((k) => k && isShown(k) && k !== kind).slice(0, PARKED_MAX);
  return { kind, parked, look: { sticker: player?.sticker ?? null, camo: player?.camo ?? null } };
}

/**
 * Whether a unit drives in (J03d): the first time the hangar shows on this page and after a battle; coming back from a menu it stands.
 * With reduced motion it always stands.
 */
export function createArrival() {
  let arrived = false;
  return {
    /** The first time the hangar puts a unit on the turntable. */
    first(calm = false) { const by = arrived || calm ? 'stand' : 'drive'; arrived = true; return by; },
    /** The hangar again after a battle. */
    afterBattle(calm = false) { arrived = true; return calm ? 'stand' : 'drive'; },
  };
}
export const arrival = createArrival();
