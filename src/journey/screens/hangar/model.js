// What the hangar (J03) shows and does, without DOM (#274). `state` is the store's; the screen only draws and calls.

import { isKind } from '../../../sim/kinds.js';
import { rankInfo } from '../../data/ranks.js';

export const TURNTABLE_KEY = 'tanky.turntable'; // the unit that stood on the turntable last (#276 and #277 write it)
export const PARKED_MAX = 4; // the bays that show (J03a)
const DEFAULT_UNIT = 'light'; // the Jackal: a new player's first unit on the turntable

/** What the hangar draws, from the state. `empty`: no player to show yet ('opening' | 'offline' | 'maintenance'). */
export function view(state) {
  const { player, conn, busy } = state;
  if (!player) return { empty: conn === 'offline' ? 'offline' : conn === 'maintenance' ? 'maintenance' : 'opening', offline: true };
  const offline = conn !== 'online';
  return {
    empty: null, offline,
    name: player.name, rank: player.rank, rankName: rankInfo(player.rank).name, figure: rankInfo(player.rank).figure, rp: player.rp, parts: player.parts,
    newLoadout: !!player.news?.loadout, newLook: !!player.news?.look,
    battle: { disabled: offline, busy: busy === 'search' },
  };
}

/** What a tap does: {open: route, seen?: 'loadout' | 'look'} or {battle: true}; null when nothing happens. */
export function tap(state, what) {
  const v = view(state);
  if (what === 'battle') return v.offline || v.battle?.busy ? null : { battle: true };
  if (v.empty) return what === 'menu' ? { open: 'settings' } : null;
  const route = { menu: 'settings', profile: 'profile', loadout: 'loadout', look: 'look' }[what];
  if (!route) return null;
  const seen = (what === 'loadout' && v.newLoadout) || (what === 'look' && v.newLook) ? what : null;
  return seen ? { open: route, seen } : { open: route };
}

/** The unit on the turntable: the last one if it is still in the loadout, else the Jackal, else the first place. */
export function turntableUnit(player, last = null) {
  const own = (player?.loadout ?? []).filter((k) => k && isKind(k));
  if (last && own.includes(last)) return last;
  return own.includes(DEFAULT_UNIT) ? DEFAULT_UNIT : own[0] ?? DEFAULT_UNIT;
}

/** What the stage is told: the unit on the turntable, the parked ones in bay order, the look. */
export function stageOf(player, last = null) {
  const kind = turntableUnit(player, last);
  const parked = (player?.loadout ?? []).filter((k) => k && isKind(k) && k !== kind).slice(0, PARKED_MAX);
  return { kind, parked, look: { sticker: player?.sticker ?? null, camo: player?.camo ?? null } };
}
