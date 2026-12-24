// The rank road (J05h to J05q, J10e; #453), without DOM: where every stop stands on the line, what it looks like, what the bar and the
// dialog say. Everything comes from the server's catalog (`stops`, `loop`, `prices`) and the player; nothing names a stop, so a stop or a
// look that is added, or moved in /admin, needs no change here. Places are the design's, in px at 844 x 390 (art/brand-v2/rank_road_453.py).

import { KINDS, isKind } from '../../../sim/kinds.js';
import { unitName } from '../../../ui/names.js';
import { rankInfo } from '../../data/ranks.js';
import { STICKERS, CAMOS } from '../../data/looks.js';
import { catalogOf } from '../../data/progress.js';
import { adviceOf } from '../../data/advice.js';
import { grouped } from '../../ui/dom.js';
import { ROLES, LEVEL_NAMES, LEVEL_BARS } from '../loadout/model.js';

export const RAIL = 262, TOP = 60, FIRST = 24, GAP = 22; // the rail and the panels' top; the first stop; between two
const ME = 42, AFTER_ME = 100; // px from the last stop passed to the player, and to the stop after him
const AHEAD = 3, AHEAD_TOP = 4; // stops without end to come: before the highest rank, and at it
const PICTURES = 'assets/ui/journey/';

let known = null;
/** The catalog, or the game's own when the server never said one (a cold start without a connection). */
export const roadOf = (catalog) => (catalog?.stops?.length ? catalog : (known ??= catalogOf()));

const lookOf = (all, id) => { const l = all.find((x) => x.id === id); return l ? { id, name: l.name, src: PICTURES + l.file } : null; };
const unitOf = (kind, prices) => ({ kind, name: unitName(kind), role: ROLES[kind] ?? 'New unit', level: LEVEL_NAMES[KINDS[kind].level] ?? '', bars: LEVEL_BARS[KINDS[kind].level] ?? 0, price: prices[kind] > 0 ? prices[kind] : 0, src: `${PICTURES}road/unit-${kind}.webp` });
const camoOf = (id) => { const c = lookOf(CAMOS, id); return c && { ...c, big: `${PICTURES}road/camo-${id}.webp` }; }; // `big`: the Bison in it; a camo without that picture shows its cloth

/** What a stop gives, the most important first: [{what: 'unit' | 'parts' | 'camo' | 'sticker', ...}]. */
function givesOf(stop, prices) {
  return [
    ...(stop.units ?? []).filter(isKind).map((k) => ({ what: 'unit', ...unitOf(k, prices) })),
    ...(stop.parts > 0 ? [{ what: 'parts', parts: stop.parts }] : []),
    ...(stop.camos ?? []).map(camoOf).filter(Boolean).map((c) => ({ what: 'camo', ...c })),
    ...(stop.stickers ?? []).map((id) => lookOf(STICKERS, id)).filter(Boolean).map((s) => ({ what: 'sticker', ...s })),
  ];
}

/** What the big stops of the ranks `ids` give together: [{what, ...}], the units first. */
export function giftsOfRanks(catalog, ids) {
  const c = roadOf(catalog), all = c.stops.filter((s) => ids.includes(s.rank)).flatMap((s) => givesOf(s, c.prices ?? {}));
  return ['unit', 'camo', 'sticker', 'parts'].flatMap((what) => all.filter((g) => g.what === what));
}
/** A look as a gift, by its id; null for one this page does not know. */
export const lookGift = (what, id) => { const g = what === 'camo' ? camoOf(id) : lookOf(STICKERS, id); return g && { what, ...g }; };
export const unitGift = (kind, catalog) => (isKind(kind) ? { what: 'unit', ...unitOf(kind, roadOf(catalog).prices ?? {}) } : null);

/** The words for one gift: '+250 parts', 'Heron', 'Wolf insignia', 'Dune camo'. */
export const giftWords = (g) => (g.what === 'parts' ? `+${grouped(g.parts)} parts` : g.what === 'unit' ? g.name : `${g.name} ${g.what === 'camo' ? 'camo' : 'insignia'}`);

/** The stops without end as the player sees them: the last one passed and the ones to come. */
function loopsOf(loop, rp, loopAt) {
  if (!(loop?.step > 0) || !(loop.parts > 0)) return [];
  const paid = Math.max(loop.from, loopAt ?? 0), at = paid + (rp > paid ? Math.floor((rp - paid) / loop.step) * loop.step : 0);
  const out = at > loop.from ? [at] : [];
  for (let i = 1, n = rp >= loop.from ? AHEAD_TOP : AHEAD; i <= n; i++) out.push(at + i * loop.step);
  return out.map((points) => ({ id: `loop-${points}`, points, parts: loop.parts, loop: true }));
}

/**
 * What `player` may do with unit `g` of stop `s`, as the loadout says it: `have` it; `open`: it can be bought (or is given) now; `opensAt`: the points for that.
 * The stop says when, but who played before the road came may have some units earlier: that
 * stands in the catalog's `opens` (kind -> rank) and `ranks` (the units a rank gives) alone.
 */
function rightTo(g, s, c, player, done) {
  const rank = g.price > 0 ? c.opens?.[g.kind] : c.ranks?.find((r) => r.units?.includes(g.kind))?.id, at = rank === undefined ? s.points : rank <= 1 ? 0 : c.stops.find((x) => x.rank === rank)?.points ?? s.points;
  const opensAt = Math.min(s.points, at);
  return { ...g, have: !!player?.units?.includes(g.kind), open: done || opensAt <= (player?.rp ?? 0) || rank <= (player?.rank ?? 1), opensAt };
}
/** For sale to this player now: not given, not bought (J05x). */
export const forSale = (g) => g.what === 'unit' && g.open && !g.have && g.price > 0;
/** What there is still to go for at a stop: its first gift that the player has not, and may not buy yet; else its first. */
const mainOf = (gives) => gives.find((g) => g.what !== 'unit' || !(g.have || g.open)) ?? gives[0] ?? null;

/**
 * The whole road for `player` ({rp, rank, loopAt, paidAhead, units}): {items, me: {x, points}, end, rp, rank, next, before}. An item: {key, points, x, w, h, big, loop,
 * state: 'done' | 'next' | 'far', gives (a unit's with rightTo's {have, open, opensAt}), main (what there is to go for), rank?, name?, figure?}; x the left edge on the line. `next`: the item the player goes for (null: none), `before`: the points it is
 * counted from. A stop that was paid and then moved up (`paidAhead`) is done where it stands; a small stop that gives nothing is not there.
 */
export function plan(catalog, player) {
  const c = roadOf(catalog), rp = Math.max(0, player?.rp ?? 0), had = new Set(player?.paidAhead ?? []);
  const stops = [...c.stops].sort((a, b) => a.points - b.points).map((s) => ({ ...s, gives: givesOf(s, c.prices ?? {}) })).filter((s) => s.rank || s.gives.length);
  const all = [...stops, ...loopsOf(c.loop, rp, player?.loopAt).map((s) => ({ ...s, gives: [{ what: 'parts', parts: s.parts }] }))];
  const items = [];
  let x = FIRST, me = null, next = null, before = 0;
  for (const s of all) {
    if (s.points > rp && !me) { me = { x: x + ME, points: rp }; x += AFTER_ME; }
    if (s.points <= rp) before = s.points;
    const done = s.points <= rp || had.has(s.id);
    const units = s.gives.filter((g) => g.what === 'unit').length, wide = s.gives[0]?.what === 'camo' || units > 0;
    const w = s.rank ? (units > 1 ? 116 + units * 132 : 292) : wide ? 112 : 80;
    const gives = s.gives.map((g) => (g.what === 'unit' ? rightTo(g, s, c, player, done) : g));
    const item = { key: s.id, points: s.points, x, w, h: s.rank ? 190 : wide ? 84 : 76, big: !!s.rank, loop: !!s.loop, state: done ? 'done' : next ? 'far' : 'next', gives, main: mainOf(gives), ...(s.rank && { rank: s.rank, name: rankInfo(s.rank).name, figure: `${PICTURES}road/figure-${rankInfo(s.rank).name.toLowerCase()}.webp` }) };
    if (item.state === 'next') next = item;
    items.push(item);
    x += w + GAP;
  }
  if (!me) { me = { x: x + ME, points: rp }; x += AFTER_ME; } // nothing more to come
  return { items, me, end: x, rp, rank: player?.rank ?? 1, next, before, prices: c.prices ?? {} };
}

/** How far the player is from `from` to `to`, 0..1. */
const share = (rp, from, to) => (to > from ? Math.min(1, Math.max(0, (rp - from) / (to - from))) : 1);

/** The bar that stays: [the next stop, the next unit or that the road goes on]. {head, name, note?, art, toGo?, share?, key?}. */
export function goalsOf(p, catalog) {
  const c = roadOf(catalog), cells = [], locked = (g) => g.what === 'unit' && !g.have && !g.open;
  if (p.next) {
    const g = p.next.main;
    cells.push({ head: 'Next stop', name: g ? giftWords(g) : p.next.name, note: g?.what === 'unit' ? g.role : '', art: g ?? null, toGo: p.next.points - p.rp, share: share(p.rp, p.before, p.next.points), key: p.next.key });
  }
  // the first unit that is still locked, by the points at which it can be bought
  const [unit] = p.items.filter((i) => i !== p.next).flatMap((i) => i.gives.filter(locked).map((g) => ({ g, key: i.key }))).sort((a, b) => a.g.opensAt - b.g.opensAt);
  if (unit) {
    const { g, key } = unit, from = Math.max(0, ...p.items.filter((i) => i.points <= p.rp && i.gives.some((x) => x.what === 'unit')).map((i) => i.points));
    cells.push({ head: p.next?.gives.some(locked) ? 'The unit after it' : 'Next unit', name: g.name, note: g.role, art: g, toGo: g.opensAt - p.rp, share: share(p.rp, from, g.opensAt), key });
  } else if (c.loop?.parts > 0) cells.push({ head: 'The road goes on without end', name: `+${grouped(c.loop.parts)} parts every ${grouped(c.loop.step)} RP`, note: '', art: { what: 'parts', parts: c.loop.parts }, key: null });
  return cells;
}

/** The line under a small stop: 'Parts', 'Wolf', 'Heron'; under a rank 'Rank 7'. */
export const underOf = (item) => (item.big ? `Rank ${item.rank}` : item.gives[0].what === 'parts' ? 'Parts' : item.gives[0].name);

/** The line beside the camo's cloth on a rank with units: 'Splinter camo', 'Woodland camo and 6 insignia'. */
export function alsoOf(item) {
  const camos = item.gives.filter((g) => g.what === 'camo'), pins = item.gives.filter((g) => g.what === 'sticker'), parts = item.gives.find((g) => g.what === 'parts');
  const words = [...camos.map(giftWords), ...(pins.length > 1 ? [`${pins.length} insignia`] : pins.map(giftWords)), ...(parts ? [giftWords(parts)] : [])];
  return words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`;
}

/** The pages of the dialog, along the road: one for each unit of a stop, and one for a stop without any. [{item, gift}]. */
export const pagesOf = (p) => p.items.flatMap((item) => {
  const units = item.gives.filter((g) => g.what === 'unit');
  if (units.length) return units.map((gift) => ({ item, gift }));
  return item.gives.length ? [{ item, gift: item.gives.find((g) => g.what === 'camo') ?? item.gives[0] }] : [];
});

const ABOUT = { camo: 'Shown on all your units, to you and to the one you play against.', sticker: 'Shown on all your units and on your flag, to you and to the one you play against.', parts: 'Parts buy units in your loadout.' };
/**
 * What the dialog says about a page (J05l, J05p, J05q): {kicker, name, type, bars, text, art, toGo?, share?, opensAt?, price? (null: no price here), yours, also, button?: {label,
 * route, params}}. `yours`: the player has it. A unit that is open and not bought has its price and the way to its page.
 */
export function pageView({ item, gift }, p) {
  const unit = gift.what === 'unit', passed = unit ? gift.open : item.state === 'done', at = unit ? gift.opensAt : item.points; // a unit may be open before its stop (rightTo)
  const has = unit ? gift.have : passed;
  const camo = gift.what === 'unit' ? item.gives.find((g) => g.what === 'camo') ?? null : null, parts = gift.what !== 'parts' ? item.gives.find((g) => g.what === 'parts') : null;
  const out = {
    kicker: item.big ? `${item.name} \u00b7 rank ${item.rank}` : `On the road at ${grouped(item.points)} RP`,
    name: gift.what === 'parts' ? `+${grouped(gift.parts)}` : gift.name,
    type: gift.what === 'unit' ? `${gift.level} \u00b7 ${gift.role}` : gift.what === 'parts' ? 'Parts' : gift.what === 'camo' ? 'Camo' : 'Insignia',
    bars: gift.what === 'unit' ? gift.bars : 0,
    text: gift.what === 'unit' ? (adviceOf(gift.kind)?.how ?? '').replace(/(\d) (?=[ms]\b)/g, '$1\u00a0') : ABOUT[gift.what],
    art: gift, camo, parts: parts?.parts ?? 0, yours: has, camoAt: camo && passed && item.state !== 'done' ? item.points : 0, price: gift.what === 'unit' && !has ? gift.price : null, button: null,
  };
  if (!passed && !has) Object.assign(out, { toGo: at - p.rp, share: share(p.rp, p.before, at), opensAt: at });
  else if (gift.what === 'unit') out.button = has ? { label: 'To the loadout', route: 'loadout' } : { label: `See the ${gift.name}`, route: 'unit', params: { kind: gift.kind } };
  else if (gift.what !== 'parts') out.button = { label: 'Show my look', route: 'look', params: { what: gift.what } };
  return out;
}

/** The page the dialog opens with for item `key` and, on a stop with more units, `kind`. */
export const pageAt = (pages, key, kind = null) => Math.max(0, pages.findIndex((q) => q.item.key === key && (!kind || q.gift.kind === kind)));

/** The items to have in the document for a window of `width` at `left`: a screen and a half to each side. */
export function near(items, left, width) {
  const from = left - width * 1.5, to = left + width * 2.5;
  return items.filter((i) => i.x + i.w > from && i.x < to);
}

/**
 * Before which one stop `item` comes in the document, so that Tab and VoiceOver go along the road, though the stops come in the order of how near they are:
 * the key of a stop in `shown`, 'you' for the player's own mark, or null: at the end.
 */
export function followerOf(p, item, shown) {
  const next = p.items.slice(p.items.indexOf(item) + 1).find((i) => shown.has(i.key));
  return item.x < p.me.x && !(next && next.x < p.me.x) ? 'you' : next?.key ?? null;
}

/** Where the player stands on a screen of `width`: 304 px at 844, 285 at 667 (J05h, J05m). */
export const homeAt = (width) => Math.max(width * 0.36, Math.min(width * 0.427, 304));

/** The place on the line (its left edge) that puts the player, or item `key`, where it is seen well. A new player sees the start whole when the first stop fits beside it (J05i). */
export function leftFor(p, width, key = null) {
  const item = key === null ? null : p.items.find((i) => i.key === key);
  if (!item && p.next && p.next.x + p.next.w <= width) return 0;
  const at = item ? item.x + item.w / 2 - width / 2 : p.me.x - homeAt(width);
  return Math.max(0, Math.min(p.end - width, at));
}

/** J10e: the piece of the road of one battle, for the reward panel: {passed: [item], more, next, from, to, start, end}; `start` and `end` are the points at the ends of the rail. */
export function piece(catalog, before, after, player, { most = 3, stops = null } = {}) {
  const p = plan(catalog, { ...player, rp: after });
  const gone = p.items.filter((i) => !i.big && (stops ? stops.includes(i.key) || (i.loop && i.points > before && i.points <= after) : i.points > before && i.points <= after));
  const start = Math.max(0, ...p.items.filter((i) => i.points <= before).map((i) => i.points));
  return { passed: gone.slice(-most), more: Math.max(0, gone.length - most), next: p.next, start, from: before, to: after };
}

const PINS = 2, BIG = 3;
/** J10f: what the road gave outside a battle ({parts, back?, units, stickers, camos}), as one screen shows it: {parts, back, pins: [2], big: [3], more}. */
export function newsView(news, catalog) {
  const gifts = [...(news.units ?? []).map((k) => unitGift(k, catalog)), ...(news.camos ?? []).map((id) => lookGift('camo', id))].filter(Boolean);
  const pins = (news.stickers ?? []).map((id) => lookGift('sticker', id)).filter(Boolean), rest = [...gifts, ...pins.slice(PINS)];
  const big = rest.length > BIG ? rest.slice(0, BIG - 1) : rest;
  return { parts: (news.parts ?? 0) + (news.back ?? 0), back: news.back ?? 0, pins: pins.slice(0, PINS), big, more: rest.length - big.length };
}
