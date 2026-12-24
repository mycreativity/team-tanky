// J05 (#275, #322), without DOM: your look, from the hangar. The stickers and camos of looks.js: the player's own first, then the locked ones
// in the order in which they can be earned. A tap on an own one puts it on (look.set, at once: store.js); a tap on a locked one only shows it
// (J05c, J05e): on the unit, the flag and the cards, with how to get it in the header. The player keeps wearing the own one; nothing is sent. What is open is the server's word
// (player.stickers, player.camos).
// Some camos are for sale for parts (#472, J05r to J05v), and they are all that parts buy (#487): one plate, a question, then the server.

import { switchesOf } from '../../switches.js';
import { STICKERS, CAMOS, deedOf, roadPoints } from '../../data/looks.js';
import { TABS, howWords, orWords, progressWords, roadWords } from '../first_look/model.js';
import { isShown } from '../../../sim/kinds.js';
import { unitName } from '../../../ui/names.js';
import { battlesFor, catalogOf, lookAt } from '../../data/progress.js';
import { grouped } from '../../ui/dom.js';
import { rankInfo, RANKS } from '../../data/ranks.js';
import { SAY as OFF } from '../unit/model.js';

export { TABS };
export const SAY = Object.freeze({
  ...OFF, parts: 'Not enough parts yet.', locked: (rank) => `This camo opens at ${rankInfo(rank).name}.`,
  failed: 'The purchase did not go through. Nothing was paid.', unsure: 'Not sure it went through. Check your parts.',
});
export const SAVED = 'Every change is saved at once.';
const LIST = { sticker: STICKERS, camo: CAMOS };
const OWN = { sticker: 'stickers', camo: 'camos' };
const plural = (n, one, many) => `${grouped(n)} ${n === 1 ? one : many}`;
const src = (look) => `assets/ui/journey/${look.file}`;

/** What the player did for a deed: 'winning 125 battles'. */
function didWords(get) {
  const [what] = Object.keys(get), n = get[what];
  return {
    battles: `playing ${plural(n, 'battle', 'battles')}`,
    won: `winning ${plural(n, 'battle', 'battles')}`,
    destroyed: `destroying ${plural(n, 'enemy unit', 'enemy units')}`,
    wonWith: `winning ${plural(n, 'battle', 'battles')} with the ${unitName(get.kind)}`,
    hqs: `destroying ${plural(n, 'enemy HQ', 'enemy HQs')}`,
  }[what];
}
/** The deed that gives look `id` ('camo' | 'sticker') beside its stop, as didWords; null for a look without one. */
export const wonBy = (what, id) => { const look = LIST[what].find((l) => l.id === id), deed = look && deedOf(look); return deed ? didWords(deed) : null; };

/** Where an own look came from: 'Yours from the start', 'Earned on your Tour of Duty, 820 RP', 'Earned for winning 10 battles'. With two ways: the Tour once its stop is passed, else the deed. */
export function earnedWords(look, stops, rp = Infinity) {
  const { start, road, price } = look.get;
  if (start) return 'Yours from the start';
  if (price) return `Bought for ${grouped(price)} parts`;
  const deed = road ? deedOf(look) : look.get;
  return deed && !(road && rp >= roadPoints(look, stops)) ? `Earned for ${didWords(deed)}` : `Earned on your Tour of Duty, ${roadWords(look, stops)} RP`;
}

/** "360 short: about 4 battles." from the parts of the last five battles; without battles only what is missing. */
export function shortLine(missing, lastParts) {
  const n = battlesFor(missing, lastParts);
  return `${grouped(missing)} short${n ? `: about ${n} ${n === 1 ? 'battle' : 'battles'}` : ''}.`;
}

/** How a locked look opens, in the header: 'On your Tour of Duty at 7 600 RP', 'Win 10 battles · 6 of 10'. */
export function lockedWords(look, player, stops) {
  const [what] = Object.keys(look.get);
  if (what === 'price' && player?.rank >= look.get.from) return player.parts >= look.get.price ? `For sale for ${grouped(look.get.price)} parts` : shortLine(look.get.price - player.parts, player.lastParts);
  const progress = player ? progressWords(look, player, stops) : null;
  return progress ? `${howWords(look, stops)} · ${progress}` : howWords(look, stops);
}

/** The plate of a look that is for sale: {mode: 'locked' | 'short' | 'buy', label, tone, off, busy, lock}; null for one the player has or that cannot be bought. `off`: grey, a tap says why or clicks. */
function saleOf(state, look, owned) {
  const { price, from } = look.get;
  if (!price || owned || !state.player) return null;
  if (state.player.rank < from) return { mode: 'locked', label: `Opens at ${rankInfo(from).name}`, tone: 'steel', lock: true, rank: from };
  const short = Math.max(0, price - state.player.parts), label = `Buy \u00b7 ${grouped(price)}`, busy = state.busy === `buy:${look.id}`;
  return short > 0 ? { mode: 'short', label, tone: 'steel', off: true, short } : { mode: 'buy', label, tone: 'yellow', off: state.conn !== 'online' || busy, busy };
}

/** The question before buying (J05s): {title, text, label}, null when `id` cannot be bought now. */
export function question(state, id) {
  const look = CAMOS.find((l) => l.id === id), b = look && saleOf(state, look, state.player?.camos.includes(id));
  if (b?.mode !== 'buy') return null;
  const { price } = look.get;
  return { title: `Buy ${look.name}?`, text: `${grouped(price)} parts. You keep ${grouped(state.player.parts - price)}. The ${look.name} camo is yours for good, and your whole army wears it at once.`, label: b.label };
}

/**
 * A tap on the plate while a camo is looked at. `what`: {button: 'main'} | {buy: 'yes'} (the question's answer). Null (nothing happens) or {ask?: route, buy?: id, say?, click?: 'dull'}:
 *   ask   open the question before buying (J05s)
 *   buy   buy it now (actions.buyLook; a second one while it runs sends nothing: the store's `busy`)
 */
export function buyTap(state, local, what) {
  const b = view(state, local).sale, offline = state.conn !== 'online', server = state.conn === 'maintenance' ? 'maintenance' : 'offline';
  if (!b || b.mode === 'locked') return null; // a plate, not a button
  if (what.button === 'main') {
    if (b.mode === 'short') return { click: 'dull' }; // the button does nothing but a dull click (J05t)
    if (b.busy) return null;
    return offline ? { click: 'dull', say: server } : { ask: 'camo_buy' };
  }
  if (what.buy !== 'yes' || b.mode !== 'buy' || b.busy) return null; // bought in the meantime, or already on its way: once
  return offline ? { say: server } : { buy: local.inspect };
}

/**
 * What the page does after an answer to look.buy: null when nothing went wrong, else {say, resync}. Only a refusal the server sent says
 * "Nothing was paid"; no answer in time, or a connection that dropped while it was asked, may have bought it: `resync` asks player.get.
 * (Before asking, the page itself stops a purchase without a connection, so an 'offline' answer is one that dropped on the way.)
 */
export function afterBuy(answer) {
  if (answer.ok || answer.error === 'owned' || answer.error === 'busy') return null; // owned: the first of two asks bought it
  if (answer.error === 'timeout' || answer.error === 'offline') return { say: SAY.unsure, resync: true };
  if (answer.error === 'parts') return { say: SAY.parts };
  if (answer.error === 'locked') return { say: SAY.locked(answer.rank ?? RANKS.length) };
  if (answer.error === 'maintenance') return { say: SAY.maintenance };
  return { say: SAY.failed };
}

/**
 * What the screen draws. `local`: {what: 'sticker' | 'camo', inspect: id | null, kind}: the tab, the locked look that was tapped last, and the
 * unit on the turntable. The header shows the chosen look, or the locked one that is looked at (then `preview` is true, `look` has it in
 * place of the worn one, and the worn tile has a check). `sale`: the plate of a camo that is for sale (J05r, J05t, J05u). `units`: the player's loadout, for the cards.
 */
export function view(state, local = {}) {
  const { player } = state;
  const what = local.what === 'camo' ? 'camo' : 'sticker';
  const list = LIST[what];
  const owned = new Set(player?.[OWN[what]] ?? []);
  const chosen = player?.[what] ?? null;
  const inspect = local.inspect && list.some((l) => l.id === local.inspect) && !owned.has(local.inspect) ? local.inspect : null;
  const shown = list.find((l) => l.id === (inspect ?? chosen)) ?? list[0];
  const locked = !owned.has(shown.id), stops = state.catalog?.stops, or = locked ? orWords(what, shown.id, player, stops) : null; // J05ad: two ways
  // yours, then what can be bought now (the cheapest first), then the rest in the order in which it comes
  const catalog = state.catalog?.stops ? state.catalog : catalogOf();
  const forSale = (l) => !owned.has(l.id) && l.get.price > 0 && player?.rank >= l.get.from;
  const place = (l) => (owned.has(l.id) ? 0 : forSale(l) ? 1 : 2), key = (l) => (forSale(l) ? l.get.price : lookAt(l, catalog));
  const order = [...list].sort((a, b) => place(a) - place(b) || key(a) - key(b));
  return {
    what, tabs: TABS,
    count: { have: list.filter((l) => owned.has(l.id)).length, total: list.length },
    head: { name: shown.name, line: locked ? lockedWords(shown, player, stops) + (or ? ',' : '') : earnedWords(shown, stops, player?.rp), or, locked },
    preview: !!inspect,
    sale: inspect ? saleOf(state, shown, false) : null,
    status: inspect ? `You keep wearing ${list.find((l) => l.id === chosen)?.name ?? 'your own'}.` : SAVED,
    look: { sticker: player?.sticker ?? null, camo: player?.camo ?? null, ...(inspect && { [what]: inspect }) },
    units: (player?.loadout ?? []).filter((k) => k && isShown(k)).map((kind) => ({ kind, name: unitName(kind), selected: kind === local.kind, ...(switchesOf(state).off.includes(kind) && { off: true }) })),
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

