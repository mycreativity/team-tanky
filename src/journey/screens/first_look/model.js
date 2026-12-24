// J02b (#273), without DOM: the first look. The Jackal with the stickers and camos of look.js; the six start stickers and the first camo
// are open, the rest says how to get it. What is open is the server's word (player.stickers, player.camos).

import { STICKERS, CAMOS, deedOf, lookProgress, roadPoints } from '../../data/looks.js';
import { rankInfo } from '../../data/ranks.js';
import { grouped } from '../../ui/dom.js';
import { unitName } from '../../../ui/names.js';

export const TABS = [{ id: 'sticker', label: 'Insignia' }, { id: 'camo', label: 'Camo' }];
export const SUBTITLE = { sticker: 'Your insignia is on every tank and on your flag.', camo: 'Your camo is on every tank.' };
const LIST = { sticker: STICKERS, camo: CAMOS };
const OWN = { sticker: 'stickers', camo: 'camos' };
const CHOSEN = { sticker: 'sticker', camo: 'camo' };
const plural = (n, one, many) => `${grouped(n)} ${n === 1 ? one : many}`;
const src = (look) => `assets/ui/journey/${look.file}`;

/** The rank points of a look of the Tour of Duty (#452), as words: '7 600'. `stops`: the catalog's. */
export const roadWords = (look, stops) => grouped(roadPoints(look, stops) ?? 0);

/** How a look opens, in words: 'Yours from the start', 'Win 10 battles'. One with two ways (#487): the Tour of Duty's; the other is orWords. */
export function howWords(look, stops) {
  const [what] = Object.keys(look.get);
  const n = look.get[what];
  return {
    start: 'Yours from the start',
    road: what === 'road' && `On your Tour of Duty at ${roadWords(look, stops)} RP`,
    battles: `Play ${plural(n, 'battle', 'battles')}`,
    won: `Win ${plural(n, 'battle', 'battles')}`,
    destroyed: `Destroy ${plural(n, 'enemy unit', 'enemy units')}`,
    wonWith: `Win ${plural(n, 'battle', 'battles')} with the ${unitName(look.get.kind)}`,
    hqs: `Destroy ${plural(n, 'enemy HQ', 'enemy HQs')}`,
    price: `For sale for ${grouped(n)} parts, from ${rankInfo(look.get.from ?? 1).name}`,
  }[what];
}

/** The progress of a locked look: 'Play 100 battles · 6 of 100'; null for one of the Tour of Duty, whose points say it. */
export function progressWords(look, player, stops) {
  const { what, have, need } = lookProgress(look, player, stops);
  return ['start', 'price', 'road'].includes(what) ? null : `${grouped(Math.min(have, need))} of ${grouped(need)}`;
}

/** The other way to a look with two (J05ad, J05l; #487), with how far it is: 'or win 125 battles \u00b7 34 of 125'; null for every other look. `what`: 'camo' | 'sticker'. */
export function orWords(what, id, player, stops) {
  const look = LIST[what]?.find((l) => l.id === id), deed = look && deedOf(look);
  if (!deed) return null;
  const words = howWords({ ...look, get: deed }, stops), way = player && progressWords({ ...look, get: deed }, player, stops);
  return `or ${words[0].toLowerCase()}${words.slice(1)}${way ? ` \u00b7 ${way}` : ''}`;
}

/**
 * What the screen draws. `local`: {what: 'sticker' | 'camo', inspect: id | null}: the tab, and the locked look that was tapped last.
 * The header shows the look that is chosen, or the locked one that is being looked at.
 */
export function view(state, local = {}) {
  const { player } = state;
  const what = local.what === 'camo' ? 'camo' : 'sticker';
  const list = LIST[what];
  const owned = new Set(player?.[OWN[what]] ?? []);
  const chosen = player?.[CHOSEN[what]] ?? null;
  const shown = list.find((l) => l.id === (local.inspect && !owned.has(local.inspect) ? local.inspect : chosen)) ?? list[0];
  const locked = !owned.has(shown.id), or = locked ? orWords(what, shown.id, player, state.catalog?.stops) : null;
  return {
    what, subtitle: SUBTITLE[what], tabs: TABS,
    count: { have: list.filter((l) => owned.has(l.id)).length, total: list.length },
    head: { name: shown.name, line: howWords(shown, state.catalog?.stops) + (or ? ',' : ''), or, progress: locked && player ? progressWords(shown, player, state.catalog?.stops) : null, locked },
    tiles: list.map((l) => ({ id: l.id, name: l.name, src: src(l), locked: !owned.has(l.id), selected: l.id === chosen })),
    offline: state.conn !== 'online',
  };
}

/** What a tap on a tile does: {look: {sticker: id}} for one the player has, {inspect: id} for a locked one, null for nothing. */
export function tap(state, local, id) {
  const what = local.what === 'camo' ? 'camo' : 'sticker';
  const look = LIST[what].find((l) => l.id === id);
  if (!look || !state.player) return null;
  if (!(state.player[OWN[what]] ?? []).includes(id)) return { inspect: id };
  return { look: { [CHOSEN[what]]: id }, inspect: null };
}
