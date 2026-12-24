// PUT IN LOADOUT in one tap (#487), from the unit page (J04e), a stop of the Tour of Duty (J05p) and a new rank (J10c).

import { unitName } from '../../../ui/names.js';
import { switchesOf } from '../../switches.js';
import { TURNTABLE_KEY } from '../hangar/model.js';
import { firstFree, rowOf, SAY } from './model.js';

/** The unit just placed stands on the turntable when the hangar comes. */
export const remember = (kind) => { try { localStorage.setItem(TURNTABLE_KEY, kind); } catch { /* no storage: the hangar takes its own choice */ } };

let saving = null; // the last save of a row, while it runs: the store shows the new row before the answer
/** Save `row` at once (actions.setLoadout: an error puts the old row back with a toast, app.js). */
export function saveRow(actions, row) {
  const mine = Promise.resolve(actions.setLoadout(row)).finally(() => { if (saving === mine) saving = null; });
  saving = mine;
  return mine;
}
const has = (store, kind) => !!store.get().player?.loadout?.includes(kind);
/** Whether `kind` is in the loadout once the save that runs is answered. */
export async function isSaved(store, kind) { await saving; return has(store, kind); }

/** What the player reads when it is in; a unit that is off (#480) keeps its place like any other, and the line says so. */
export const inWords = (state, kind) => `The ${unitName(kind)} is in your loadout${switchesOf(state).off.includes(kind) ? ', off for now' : ''}.`;

/**
 * `kind` into the first free place. A Promise of 'in' (the server has it) or 'failed' (the old row is back, and a toast said why). With six in the loadout: 'full', and the loadout is
 * open with the unit chosen (J04s); who goes back from there comes back to the screen that asked. Without a connection: 'off', with the reason.
 */
export async function putInLoadout({ store, actions, router, toast }, kind, params = {}) {
  const { player, conn } = store.get();
  if (!player || has(store, kind)) return (await isSaved(store, kind)) ? 'in' : 'failed';
  if (conn !== 'online') { toast?.(SAY[conn === 'maintenance' ? 'maintenance' : 'offline']); return 'off'; }
  const row = firstFree(rowOf(player), kind);
  if (!row) { router.open('loadout', { ...params, pending: kind, put: true }); return 'full'; }
  remember(kind);
  const answer = await saveRow(actions, row);
  return answer?.ok || has(store, kind) ? 'in' : 'failed'; // no answer in time, and the server has it all the same: in
}

/** The same on a page that shows by itself that the unit is in (J04e, J05p): the clang when it is, and a line only for a unit that is off. `here()`: the page is still open. */
export async function putHere(ctx, sounds, kind, { params, here = () => true } = {}) {
  const how = await putInLoadout(ctx, kind, params);
  if (how !== 'in' || !here()) return;
  sounds.clang();
  const state = ctx.store.get();
  if (switchesOf(state).off.includes(kind)) ctx.toast?.(inWords(state, kind), { good: true });
}
