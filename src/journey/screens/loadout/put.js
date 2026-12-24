// PUT IN LOADOUT in one tap (#487), from the unit page (J04e), a stop of the Tour of Duty (J05p) and a new rank (J10c).

import { TURNTABLE_KEY } from '../hangar/model.js';
import { firstFree, rowOf, SAY } from './model.js';

/** The unit just placed stands on the turntable when the hangar comes. */
export const remember = (kind) => { try { localStorage.setItem(TURNTABLE_KEY, kind); } catch { /* no storage: the hangar takes its own choice */ } };

/**
 * `kind` into the first free place, saved at once (an error puts the old row back with a toast, app.js): 'in'. With six in the loadout: 'full', and the loadout is open with
 * the unit chosen (J04s); who goes back from there comes back to the screen that asked. Without a connection: 'off', with the reason.
 */
export function putInLoadout({ store, actions, router, toast }, kind, params = {}) {
  const state = store.get(), { player, conn } = state;
  if (!player || player.loadout?.includes(kind)) return 'in';
  if (conn !== 'online') { toast?.(SAY[conn === 'maintenance' ? 'maintenance' : 'offline']); return 'off'; }
  const row = firstFree(rowOf(player), kind);
  if (!row) { router.open('loadout', { ...params, pending: kind, put: true }); return 'full'; }
  remember(kind);
  actions.setLoadout(row);
  return 'in';
}
