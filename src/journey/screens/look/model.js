// J05a to c (#275), without DOM: your look, from the hangar. The stickers and camos of looks.js: the player's own first, then the locked ones
// in the order in which they can be earned. A tap on an own one puts it on (look.set, at once: store.js); a tap on a locked one shows how to
// get it (J05c), in the place where an own one says where it came from, and the tank keeps the one it has. What is open is the server's word
// (player.stickers, player.camos).

import { STICKERS, CAMOS } from '../../data/looks.js';
import { rankInfo } from '../../data/ranks.js';
import { TABS, howWords, progressWords } from '../first_look/model.js';

export { TABS };
export const SAVED = 'Every change is saved at once.';
const LIST = { sticker: STICKERS, camo: CAMOS };
const OWN = { sticker: 'stickers', camo: 'camos' };
const plural = (n, one, many) => `${n.toLocaleString('en')} ${n === 1 ? one : many}`;
const src = (look) => `assets/ui/journey/${look.file}`;

/** Where an own look came from: 'Yours from the start', 'Earned at rank 4, Marine', 'Earned for winning 10 battles'. */
export function earnedWords(look) {
  const [what] = Object.keys(look.get);
  const n = look.get[what];
  return {
    start: 'Yours from the start',
    rank: `Earned at rank ${n}, ${rankInfo(n).name}`,
    battles: `Earned for playing ${plural(n, 'battle', 'battles')}`,
    won: `Earned for winning ${plural(n, 'battle', 'battles')}`,
    destroyed: `Earned for destroying ${plural(n, 'enemy unit', 'enemy units')}`,
  }[what];
}

/** How a locked look opens, in the header: 'Opens at rank 8, Spy', 'Win 10 battles · 6 of 10'. */
export function lockedWords(look, player) {
  const [what] = Object.keys(look.get);
  if (what === 'rank') return `Opens at rank ${look.get.rank}, ${rankInfo(look.get.rank).name}`;
  const progress = player ? progressWords(look, player) : null;
  return progress ? `${howWords(look)} · ${progress}` : howWords(look);
}

/** The plate under the list for a locked look: 'Opens at rank 8', 'Win 10 battles'. */
export function plateWords(look) {
  const [what] = Object.keys(look.get);
  return what === 'rank' ? `Opens at rank ${look.get.rank}` : howWords(look);
}

/**
 * What the screen draws. `local`: {what: 'sticker' | 'camo', inspect: id | null}: the tab, and the locked look that was tapped last.
 * The header shows the chosen look, or the locked one that is looked at (then `plate` says how to get it and the chosen tile has a check).
 */
export function view(state, local = {}) {
  const { player } = state;
  const what = local.what === 'camo' ? 'camo' : 'sticker';
  const list = LIST[what];
  const owned = new Set(player?.[OWN[what]] ?? []);
  const chosen = player?.[what] ?? null;
  const inspect = local.inspect && list.some((l) => l.id === local.inspect) && !owned.has(local.inspect) ? local.inspect : null;
  const shown = list.find((l) => l.id === (inspect ?? chosen)) ?? list[0];
  const locked = !owned.has(shown.id);
  const order = [...list.filter((l) => owned.has(l.id)), ...list.filter((l) => !owned.has(l.id))];
  return {
    what, tabs: TABS,
    count: { have: list.filter((l) => owned.has(l.id)).length, total: list.length },
    head: { name: shown.name, line: locked ? lockedWords(shown, player) : earnedWords(shown), locked },
    plate: locked ? plateWords(shown) : null,
    tiles: order.map((l) => ({
      id: l.id, name: l.name, src: src(l), locked: !owned.has(l.id),
      selected: l.id === chosen && !inspect, chosen: l.id === chosen && !!inspect, inspected: l.id === inspect,
    })),
    offline: state.conn !== 'online',
  };
}

/** What a tap on a tile does: {look: {sticker: id}} for an own one (and the inspection ends), {inspect: id} for a locked one, null for nothing. */
export function tap(state, local, id) {
  const what = local.what === 'camo' ? 'camo' : 'sticker';
  const look = LIST[what].find((l) => l.id === id);
  if (!look || !state.player) return null;
  if (!(state.player[OWN[what]] ?? []).includes(id)) return { inspect: id };
  return { look: { [what]: id }, inspect: null };
}

/** The stickers whose pictures the stage should have ready (the flag changes in the same frame as the tank): the player's own. */
export const stickersToPreload = (player) => (player?.stickers ?? []).filter((id) => STICKERS.some((s) => s.id === id));

