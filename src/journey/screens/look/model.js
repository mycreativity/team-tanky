// J05 (#275, #322), without DOM: your look, from the hangar. The stickers and camos of looks.js: the player's own first, then the locked ones
// in the order in which they can be earned. A tap on an own one puts it on (look.set, at once: store.js); a tap on a locked one only shows it
// (J05c, J05e): on the unit, the flag and the cards, with how to get it in the header. The player keeps wearing the own one; nothing is sent. What is open is the server's word
// (player.stickers, player.camos).
// Some camos are for sale for parts (#472, J05p to J05t): bought as a unit is, with the unit page's plate, question and words (unit/model.js).

import { STICKERS, CAMOS } from '../../data/looks.js';
import { TABS, howWords, progressWords, roadStop } from '../first_look/model.js';
import { isKind } from '../../../sim/kinds.js';
import { unitName } from '../../../ui/names.js';
import { catalogOf, lookAt } from '../../data/progress.js';
import { grouped } from '../../ui/dom.js';
import { buttonOf, press, shortLine } from '../unit/model.js';

export { TABS };
export const SAVED = 'Every change is saved at once.';
const LIST = { sticker: STICKERS, camo: CAMOS };
const OWN = { sticker: 'stickers', camo: 'camos' };
const plural = (n, one, many) => `${n.toLocaleString('en')} ${n === 1 ? one : many}`;
const src = (look) => `assets/ui/journey/${look.file}`;

/** Where an own look came from: 'Yours from the start', 'Earned at the rank of Marine', 'Earned for winning 10 battles'. */
export function earnedWords(look, stops) {
  const [what] = Object.keys(look.get);
  const n = look.get[what];
  return {
    start: 'Yours from the start',
    road: what === 'road' && (roadStop(look, stops).rank ? `Earned at the rank of ${roadStop(look, stops).rank}` : `Earned at ${roadStop(look, stops).points} rank points`),
    battles: `Earned for playing ${plural(n, 'battle', 'battles')}`,
    won: `Earned for winning ${plural(n, 'battle', 'battles')}`,
    destroyed: `Earned for destroying ${plural(n, 'enemy unit', 'enemy units')}`,
    wonWith: `Earned for winning ${plural(n, 'battle', 'battles')} with the ${unitName(look.get.kind)}`,
    hqs: `Earned for destroying ${plural(n, 'enemy HQ', 'enemy HQs')}`,
    price: `Bought for ${grouped(n)} parts`,
  }[what];
}

/** How a locked look opens, in the header: 'Opens at the rank of Spy', 'Win 10 battles · 6 of 10'. */
export function lockedWords(look, player, stops) {
  const [what] = Object.keys(look.get);
  if (what === 'price' && player?.rank >= look.get.from) return player.parts >= look.get.price ? `For sale for ${grouped(look.get.price)} parts` : shortLine(look.get.price - player.parts, player.lastParts);
  if (what === 'road' && roadStop(look, stops).rank) return `Opens at the rank of ${roadStop(look, stops).rank}`;
  const progress = player ? progressWords(look, player, stops) : null;
  return progress ? `${howWords(look, stops)} · ${progress}` : howWords(look, stops);
}

/** The plate of a look that is for sale, as the unit page's (unit/model.js buttonOf); null for one the player has or that cannot be bought. */
function saleOf(state, look, owned) {
  const { price, from } = look.get;
  if (!price || owned || !state.player) return null;
  return buttonOf(state, { kind: look.id, price, status: state.player.rank >= from ? 'buy' : 'locked', rank: from });
}

/** The question before buying (J05q): {title, text, label}, null when `id` cannot be bought now. */
export function question(state, id) {
  const look = CAMOS.find((l) => l.id === id), b = look && saleOf(state, look, state.player?.camos.includes(id));
  if (b?.mode !== 'buy') return null;
  const { price } = look.get;
  return { title: `Buy ${look.name}?`, text: `${grouped(price)} parts. You keep ${grouped(state.player.parts - price)}. The ${look.name} camo is yours for good, and your whole army wears it at once.`, label: b.label };
}

/** A tap on the plate (`what`: {button: 'main'} | {buy: 'yes'}, unit/model.js press) while a camo is looked at: null or {ask?, buy?: id, say?, click?}. */
export function buyTap(state, local, what) {
  const v = view(state, local), did = v.sale && press(state, v.sale, what);
  return did ? { ...did, ...(did.buy && { buy: local.inspect }) } : null;
}

/**
 * What the screen draws. `local`: {what: 'sticker' | 'camo', inspect: id | null, kind}: the tab, the locked look that was tapped last, and the
 * unit on the turntable. The header shows the chosen look, or the locked one that is looked at (then `preview` is true, `look` has it in
 * place of the worn one, and the worn tile has a check). `sale`: the plate of a camo that is for sale (J05p, J05r, J05s). `units`: the player's loadout, for the cards.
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
  // yours, then what can be bought now (the cheapest first), then the rest in the order in which it comes
  const catalog = state.catalog?.stops ? state.catalog : catalogOf();
  const forSale = (l) => !owned.has(l.id) && l.get.price > 0 && player?.rank >= l.get.from;
  const place = (l) => (owned.has(l.id) ? 0 : forSale(l) ? 1 : 2), key = (l) => (forSale(l) ? l.get.price : lookAt(l, catalog));
  const order = [...list].sort((a, b) => place(a) - place(b) || key(a) - key(b));
  return {
    what, tabs: TABS,
    count: { have: list.filter((l) => owned.has(l.id)).length, total: list.length },
    head: { name: shown.name, line: locked ? lockedWords(shown, player, state.catalog?.stops) : earnedWords(shown, state.catalog?.stops), locked },
    preview: !!inspect,
    sale: inspect ? saleOf(state, shown, false) : null,
    status: inspect ? `You keep wearing ${list.find((l) => l.id === chosen)?.name ?? 'your own'}.` : SAVED,
    look: { sticker: player?.sticker ?? null, camo: player?.camo ?? null, ...(inspect && { [what]: inspect }) },
    units: (player?.loadout ?? []).filter((k) => k && isKind(k)).map((kind) => ({ kind, name: unitName(kind), selected: kind === local.kind })),
    tiles: order.map((l) => ({
      id: l.id, name: l.name, src: src(l), locked: !owned.has(l.id) && !forSale(l), price: forSale(l) ? l.get.price : null,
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

