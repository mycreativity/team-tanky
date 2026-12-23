// J05 (#275, #322), without DOM: your look, from the hangar. The stickers and camos of looks.js: the player's own first, then the locked ones
// in the order in which they can be earned. A tap on an own one puts it on (look.set, at once: store.js); a tap on a locked one only shows it
// (J05c, J05e): on the unit, the flag and the cards, with how to get it in the header. The player keeps wearing the own one; nothing is sent. What is open is the server's word
// (player.stickers, player.camos).

import { STICKERS, CAMOS, roadPoints } from '../../data/looks.js';
import { grouped } from '../../ui/dom.js';
import { TABS, howWords, progressWords, roadWords } from '../first_look/model.js';
import { isKind } from '../../../sim/kinds.js';
import { unitName } from '../../../ui/names.js';

export { TABS };
export const SAVED = 'Every change is saved at once.';
const LIST = { sticker: STICKERS, camo: CAMOS };
const OWN = { sticker: 'stickers', camo: 'camos' };
const plural = (n, one, many) => `${grouped(n)} ${n === 1 ? one : many}`;
const src = (look) => `assets/ui/journey/${look.file}`;

/** Where an own look came from: 'Yours from the start', 'Earned on the rank road, 820 RP', 'Earned for winning 10 battles'. */
export function earnedWords(look, stops) {
  const [what] = Object.keys(look.get);
  const n = look.get[what];
  return {
    start: 'Yours from the start',
    road: what === 'road' && `Earned on the rank road, ${roadWords(look, stops)} RP`,
    battles: `Earned for playing ${plural(n, 'battle', 'battles')}`,
    won: `Earned for winning ${plural(n, 'battle', 'battles')}`,
    destroyed: `Earned for destroying ${plural(n, 'enemy unit', 'enemy units')}`,
  }[what];
}

/** How a locked look opens, in the header: 'On the rank road at 7 600 RP', 'Win 10 battles · 6 of 10'. */
export function lockedWords(look, player, stops) {
  const progress = player ? progressWords(look, player, stops) : null;
  return progress ? `${howWords(look, stops)} · ${progress}` : howWords(look, stops);
}

const A_BATTLE = 55; // rank points of a battle for a player who wins half of them (the wiki's Spec-2026-12-23-rank-road)
const EACH = { battles: 1, won: 2, destroyed: 1 / 17 }; // battles for one of them, for the same player
/** After about how many battles a look comes, from its rule: the order of the lists, so a new stop or look finds its own place. */
export function comesAfter(look, stops) {
  const [what] = Object.keys(look.get);
  return what === 'start' ? 0 : what === 'road' ? (roadPoints(look, stops) ?? Infinity) / A_BATTLE : look.get[what] * (EACH[what] ?? Infinity);
}

/**
 * What the screen draws. `local`: {what: 'sticker' | 'camo', inspect: id | null, kind}: the tab, the locked look that was tapped last, and the
 * unit on the turntable. The header shows the chosen look, or the locked one that is looked at (then `preview` is true, `look` has it in
 * place of the worn one, and the worn tile has a check). `units`: the player's loadout, for the cards.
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
  const soon = list.map((l) => ({ l, at: comesAfter(l, state.catalog?.stops) })).sort((a, b) => a.at - b.at).map((x) => x.l);
  const order = [...soon.filter((l) => owned.has(l.id)), ...soon.filter((l) => !owned.has(l.id))];
  return {
    what, tabs: TABS,
    count: { have: list.filter((l) => owned.has(l.id)).length, total: list.length },
    head: { name: shown.name, line: locked ? lockedWords(shown, player, state.catalog?.stops) : earnedWords(shown, state.catalog?.stops), locked },
    preview: !!inspect,
    status: inspect ? `You keep wearing ${list.find((l) => l.id === chosen)?.name ?? 'your own'}.` : SAVED,
    look: { sticker: player?.sticker ?? null, camo: player?.camo ?? null, ...(inspect && { [what]: inspect }) },
    units: (player?.loadout ?? []).filter((k) => k && isKind(k)).map((kind) => ({ kind, name: unitName(kind), selected: kind === local.kind })),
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

/** The most pictures loaded ahead: with 100 insignia (#330) a veteran's own would be 100 requests at once. The rest loads on a tap. */
export const PRELOAD_MAX = 12;
/** The stickers whose pictures the stage should have ready (the flag changes in the same frame as the tank): the one worn, then the player's own. */
export const stickersToPreload = (player) => [...new Set([player?.sticker, ...(player?.stickers ?? [])])].filter((id) => STICKERS.some((s) => s.id === id)).slice(0, PRELOAD_MAX);

