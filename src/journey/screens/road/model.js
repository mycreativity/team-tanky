// The rank road (J05h to J05q, J05z to J05ae, J10e, J10f, J10i; #453, #487), without DOM: where every stop stands on the line, what the bar and the
// dialog say. A player reads "Tour of Duty". Everything comes from the server's catalog (`stops`, `loop`) and the player; nothing names a stop, so a stop or a
// look that is added, or moved in /admin, needs no change here. Places are the design's, in px at 844 x 390 (art/brand-v2/tour_of_duty_487.py).

import { isShown, levelOf } from '../../../sim/kinds.js';
import { unitName } from '../../../ui/names.js';
import { rankInfo } from '../../data/ranks.js';
import { STICKERS, CAMOS } from '../../data/looks.js';
import { emoteName, isEmote } from '../../data/emotes.js';
import { catalogOf } from '../../data/progress.js';
import { adviceOf } from '../../data/advice.js';
import { grouped } from '../../ui/dom.js';
import { ROLES, LEVEL_NAMES, LEVEL_BARS } from '../loadout/model.js';
import { orWords } from '../first_look/model.js';
import { wonBy } from '../look/model.js';

export const RAIL = 262, TOP = 60, FIRST = 24, GAP = 22; // the rail and the panels' top; the first stop; between two
// the player's own place on the line, and the room the distance beside him needs before the card of a rank
const ME = 160, ROOM = 172;
const SMALL = { camo: 100, unit: 116, parts: 80, sticker: 80, emote: 80 }; // the width of a small stop
export const FIGURE = 84; // half of the player's figure: nearer to the edge than this it is still in sight
const AHEAD = 3, AHEAD_TOP = 4; // stops without end to come: before the highest rank, and at it
const PICTURES = 'assets/ui/journey/';

let known = null;
/** The catalog, or the game's own when the server never said one (a cold start without a connection). */
export const roadOf = (catalog) => (catalog?.stops?.length ? catalog : (known ??= catalogOf()));

const lookOf = (all, id) => { const l = all.find((x) => x.id === id); return l ? { id, name: l.name, src: PICTURES + l.file } : null; };
const unitOf = (kind) => ({ kind, name: unitName(kind), role: ROLES[kind] ?? 'New unit', level: LEVEL_NAMES[levelOf(kind)] ?? '', bars: LEVEL_BARS[levelOf(kind)] ?? 0, src: `${PICTURES}road/unit-${kind}.webp` });

/** What a stop gives, the most important first: [{what: 'unit' | 'parts' | 'camo' | 'sticker' | 'emote', ...}]. A camo's `src` is its pattern, never a painted unit (#487). */
function givesOf(stop) {
  return [
    ...(stop.units ?? []).filter(isShown).map((k) => ({ what: 'unit', ...unitOf(k) })),
    ...(stop.parts > 0 ? [{ what: 'parts', parts: stop.parts }] : []),
    ...(stop.camos ?? []).map((id) => lookGift('camo', id)).filter(Boolean),
    ...(stop.stickers ?? []).map((id) => lookGift('sticker', id)).filter(Boolean),
    ...(stop.emotes ?? []).map(emoteGift).filter(Boolean),
  ];
}

/** What the big stops of the ranks `ids` give together: [{what, ...}], the units first. */
export function giftsOfRanks(catalog, ids) {
  const c = roadOf(catalog), all = c.stops.filter((s) => ids.includes(s.rank)).flatMap(givesOf);
  return ['unit', 'camo', 'sticker', 'emote', 'parts'].flatMap((what) => all.filter((g) => g.what === what));
}
/** A look as a gift, by its id; null for one this page does not know. */
export const lookGift = (what, id) => { const g = lookOf(what === 'camo' ? CAMOS : STICKERS, id); return g && { what, ...g }; };
/** An emote (#503) as a gift. */
export const emoteGift = (id) => (isEmote(id) ? { what: 'emote', id, name: emoteName(id), src: `assets/ui/emotes/${id}.webp` } : null);
export const unitGift = (kind) => (isShown(kind) ? { what: 'unit', ...unitOf(kind) } : null);

/** The words for one gift: '+250 parts', 'Heron', 'Wolf insignia', 'Dune camo'. */
export const giftWords = (g) => (g.what === 'parts' ? `+${grouped(g.parts)} parts` : g.what === 'unit' ? g.name : `${g.name} ${{ camo: 'camo', emote: 'emote' }[g.what] ?? 'insignia'}`);

/** The stops without end as the player sees them: the last one passed and the ones to come. */
function loopsOf(loop, rp, loopAt) {
  if (!(loop?.step > 0) || !(loop.parts > 0)) return [];
  const paid = Math.max(loop.from, loopAt ?? 0), at = paid + (rp > paid ? Math.floor((rp - paid) / loop.step) * loop.step : 0);
  const out = at > loop.from ? [at] : [];
  for (let i = 1, n = rp >= loop.from ? AHEAD_TOP : AHEAD; i <= n; i++) out.push(at + i * loop.step);
  return out.map((points) => ({ id: `loop-${points}`, points, parts: loop.parts, loop: true }));
}

/** Whether the player has gift `g` already: a unit that was given or bought sooner, a look by its deed. Never parts: those are paid at the stop. */
const owns = (g, player) => !!({ unit: player?.units, camo: player?.camos, sticker: player?.stickers, emote: player?.emotes }[g.what]?.includes(g.kind ?? g.id));
/** What there is still to go for at a stop: its first gift that the player has not; else its first. */
const mainOf = (gives) => gives.find((g) => !g.have) ?? gives[0] ?? null;

/**
 * The whole road for `player` ({rp, rank, loopAt, paidAhead, units, stickers, camos}): {items, me: {x, points}, end, rp, rank, next, before}. An item: {key, points, x, w, h, big, loop,
 * state: 'done' | 'next' | 'far', gives (each with `have`: it is the player's), main (what there is to go for), rank?, name?, portrait?}; x the left edge on the line. `next`: the item the player goes for (null: none), `before`: the points it is
 * counted from. A stop that was paid and then moved up (`paidAhead`) is done where it stands, and so is a small one ahead whose only gift the player has (a look by its deed, J05ab); a small stop that gives nothing is not there.
 */
export function plan(catalog, player) {
  const c = roadOf(catalog), rp = Math.max(0, player?.rp ?? 0), had = new Set(player?.paidAhead ?? []);
  const stops = [...c.stops].sort((a, b) => a.points - b.points).map((s) => ({ ...s, gives: givesOf(s) })).filter((s) => s.rank || s.gives.length);
  const all = [...stops, ...loopsOf(c.loop, rp, player?.loopAt).map((s) => ({ ...s, gives: [{ what: 'parts', parts: s.parts }] }))];
  const wide = (s) => { const units = s.gives.filter((g) => g.what === 'unit').length; return s.rank ? (units > 1 ? 116 + units * 132 : 292) : SMALL[s.gives[0].what]; };
  const items = [];
  let x = FIRST, me = null, next = null, before = 0;
  const stand = (rest) => { // his own place, wide enough that the distance stands free of the next rank's card
    me = { x: x + ME / 2, points: rp }; x += ME;
    let free = 0;
    for (const t of rest) { if (t.rank || free >= ROOM) break; free += wide(t) + GAP; }
    if (rest.length) x += Math.max(0, ROOM - free);
  };
  for (const [n, s] of all.entries()) {
    if (s.points > rp && !me) stand(all.slice(n));
    if (s.points <= rp) before = s.points;
    const passed = s.points <= rp || had.has(s.id), gives = s.gives.map((g) => ({ ...g, have: passed || owns(g, player) }));
    const done = passed || (!s.rank && !s.loop && gives.every((g) => g.have));
    const what = s.gives[0]?.what, w = wide(s);
    const item = { key: s.id, points: s.points, x, w, h: s.rank ? 190 : what === 'camo' || what === 'unit' ? 84 : 76, big: !!s.rank, loop: !!s.loop, ahead: s.points > rp, state: done ? 'done' : next ? 'far' : 'next', gives, main: mainOf(gives), ...(s.rank && { rank: s.rank, name: rankInfo(s.rank).name, portrait: rankInfo(s.rank).portrait }) };
    if (item.state === 'next') next = item;
    items.push(item);
    x += w + GAP;
  }
  if (!me) { stand([]); x += ROOM; } // nothing more to come
  return { items, me, end: x, rp, rank: player?.rank ?? 1, next, before };
}

/** The large number beside the player: {toGo, to: 'to Lieutenant'}; past the highest rank it counts to the next stop of the road without end (J05k); null when there is none. */
export function distanceOf(p) {
  const rank = p.items.find((i) => i.big && i.points > p.rp), to = rank ?? p.next;
  return to && { toGo: to.points - p.rp, to: `to ${rank ? rank.name : giftWords(to.main)}` };
}

/** How far the player is from `from` to `to`, 0..1. */
const share = (rp, from, to) => (to > from ? Math.min(1, Math.max(0, (rp - from) / (to - from))) : 1);

/** The bar that stays: [the next stop, the next unit or that the tour goes on]. {head, name, note?, art, toGo?, share?, key?}. */
export function goalsOf(p, catalog) {
  const c = roadOf(catalog), cells = [], locked = (g) => g.what === 'unit' && !g.have;
  if (p.next) {
    const g = p.next.main;
    cells.push({ head: 'Next stop', name: g ? giftWords(g) : p.next.name, note: g?.what === 'unit' ? g.role : '', art: g ?? null, toGo: p.next.points - p.rp, share: share(p.rp, p.before, p.next.points), key: p.next.key });
  }
  const unit = p.items.filter((i) => i !== p.next).flatMap((i) => i.gives.filter(locked).map((g) => ({ g, i })))[0]; // the first unit that is still locked
  if (unit) {
    const { g, i } = unit, from = Math.max(0, ...p.items.filter((x) => x.points <= p.rp && x.gives.some((y) => y.what === 'unit')).map((x) => x.points));
    cells.push({ head: p.next?.gives.some(locked) ? 'The unit after it' : 'Next unit', name: g.name, note: g.role, art: g, toGo: i.points - p.rp, share: share(p.rp, from, i.points), key: i.key });
  } else if (c.loop?.parts > 0) cells.push({ head: 'The tour goes on without end', name: `+${grouped(c.loop.parts)} parts every ${grouped(c.loop.step)} RP`, note: '', art: { what: 'parts', parts: c.loop.parts }, key: null });
  return cells;
}

/** The line under a stop: 'Rank 7', 'Parts', 'Fox \u00b7 unit', 'Arrowhead camo', 'Tank'; one that lies ahead and is the player's already (J05ab): 'Toxic \u00b7 yours'. */
export function underOf(item) {
  const g = item.gives[0];
  if (item.big) return `Rank ${item.rank}`;
  if (aheadAndYours(item)) return `${g.what === 'parts' ? 'Parts' : g.name} \u00b7 yours`;
  return g.what === 'parts' ? 'Parts' : g.what === 'unit' ? `${g.name} \u00b7 unit` : g.what === 'camo' || g.what === 'emote' ? giftWords(g) : g.name;
}
/** A stop that lies ahead, but is ticked: its look came by a deed, or it was paid before it moved up. */
export const aheadAndYours = (item) => item.state === 'done' && item.ahead;

/** The pages of the dialog, along the road: one for each unit of a stop, and one for a stop without any. [{item, gift}]. */
export const pagesOf = (p) => p.items.flatMap((item) => {
  const units = item.gives.filter((g) => g.what === 'unit');
  if (units.length) return units.map((gift) => ({ item, gift }));
  return item.gives.length ? [{ item, gift: item.gives.find((g) => g.what === 'camo') ?? item.gives[0] }] : [];
});

const ABOUT = { camo: 'Shown on all your units, to you and to the one you play against.', sticker: 'Shown on all your units and on your flag, to you and to the one you play against.', parts: 'Parts buy camos for your army.', emote: 'Tap your portrait in a battle to send it. You both see it.' };
/**
 * What the dialog says about a page (J05l, J05p, J05q, J05aa, J05ac): {kicker, name, type, bars, text, art, camo, parts, yours, at?, or?, toGo?, share?, button?}. `yours`: null while it is locked, else the
 * words beside the tick. `or`: the deed that gives the look too. `button`: {label, route, params} or {label, put: kind} for a unit that is not in the loadout yet. `player`: for the loadout and the deeds.
 */
export function pageView({ item, gift }, p, player = null, stops = undefined) {
  const { what } = gift, unit = what === 'unit', placed = unit && !!player?.loadout?.includes(gift.kind);
  const camo = unit ? item.gives.find((g) => g.what === 'camo') ?? null : null, parts = what !== 'parts' ? item.gives.find((g) => g.what === 'parts') : null;
  const deed = !unit && what !== 'parts' && what !== 'emote' && gift.have && item.points > p.rp ? wonBy(what, gift.id) : null; // it lies ahead: the deed gave it
  const out = {
    kicker: item.big ? `${item.name} \u00b7 rank ${item.rank}` : `On your Tour at ${grouped(item.points)} RP`,
    name: what === 'parts' ? `+${grouped(gift.parts)}` : gift.name,
    type: unit ? `${gift.level} \u00b7 ${gift.role}` : { parts: 'Parts', camo: 'Camo', sticker: 'Insignia', emote: 'Emote' }[what],
    bars: unit ? gift.bars : 0,
    text: unit ? (adviceOf(gift.kind)?.how ?? '').replace(/(\d) (?=[ms]\b)/g, '$1\u00a0') : ABOUT[what],
    art: gift, camo, parts: parts?.parts ?? 0, camoAt: camo && gift.have && !camo.have ? item.points : 0, button: null, or: null,
    yours: !gift.have ? null : placed ? 'In your loadout' : deed ? `Yours, for ${deed}` : 'Yours',
  };
  if (!gift.have) Object.assign(out, { at: `${what === 'parts' ? giftWords(gift) : `${gift.name} unlocks`} at ${grouped(item.points)} RP`, or: what === 'emote' ? null : orWords(what, gift.id, player, stops), toGo: item.points - p.rp, share: share(p.rp, p.before, item.points) });
  else if (unit) out.button = placed ? { label: 'To the loadout', route: 'loadout' } : { label: 'Put in loadout', put: gift.kind };
  else if (what === 'emote') out.button = { label: 'Play it', play: gift.id };
  else if (what !== 'parts') out.button = { label: 'Show my look', route: 'look', params: { what } };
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

/** Where the player stands on a screen of `width`: 253 px at 844, 170 at 667, so that most of the screen is what comes (J05h, J05m); who has no second rank yet sees the start behind him (J05i). */
export const homeAt = (width, fresh = false) => (fresh ? Math.min(width * 0.6635, width - 240) : Math.max(110, Math.min(width * 0.3, width * 0.469 - 143)));

/** The place on the line (its left edge) that puts the player, or item `key`, where it is seen well. */
export function leftFor(p, width, key = null) {
  const item = key === null ? null : p.items.find((i) => i.key === key);
  const at = item ? item.x + item.w / 2 - width / 2 : p.me.x - homeAt(width, !p.items.some((i) => i.big && i.points > 0 && i.points <= p.rp));
  return Math.max(0, Math.min(p.end - width, at));
}

/** On which side of a screen of `width` at `left` the player is out of sight: 'left' | 'right', null while any of his figure shows (J05z). */
export const awayFrom = (p, left, width) => (p.me.x + FIGURE <= left ? 'left' : p.me.x - FIGURE >= left + width ? 'right' : null);

/** J10e: the piece of the road of one battle, for the reward panel: {passed: [item], more, next, from, to, start, end}; `start` and `end` are the points at the ends of the rail. `stops`: the ids that were passed and brought something. */
export function piece(catalog, before, after, player, { most = 3, stops = null } = {}) {
  const p = plan(catalog, { ...player, rp: after });
  const gone = p.items.filter((i) => !i.big && (stops ? stops.includes(i.key) || (i.loop && i.points > before && i.points <= after) : i.points > before && i.points <= after));
  const start = Math.max(0, ...p.items.filter((i) => i.points <= before).map((i) => i.points));
  return { passed: gone.slice(-most), more: Math.max(0, gone.length - most), next: p.next, start, from: before, to: after };
}

const PINS = 2, BIG = 3;
/** At most `BIG` of `list`, the last place for how many more there are. */
const few = (list) => { const show = list.length > BIG ? list.slice(0, BIG - 1) : list; return { show, more: list.length - show.length }; };
/** J10f: what the road gave outside a battle ({parts, units, stickers, camos, emotes}), as one screen shows it: {parts, pins: [2], big: [3], more}; null when that is nothing. What came back for units that were bought has its own screen (refundView);
 * parts given back earlier (#452, a unit that cost less: `back` without `refund`) count here, as they did. */
export function newsView(news) {
  const gifts = [...(news?.units ?? []).map(unitGift), ...(news?.camos ?? []).map((id) => lookGift('camo', id)), ...(news?.emotes ?? []).map(emoteGift)].filter(Boolean);
  const pins = (news?.stickers ?? []).map((id) => lookGift('sticker', id)).filter(Boolean), { show, more } = few([...gifts, ...pins.slice(PINS)]);
  const parts = (news?.parts ?? 0) + (news?.refund ? 0 : news?.back ?? 0);
  return parts > 0 || pins.length || show.length ? { parts, pins: pins.slice(0, PINS), big: show, more } : null;
}
/** J10i (#487): the parts that came back for units that were bought: {parts, units: [3], more}; null when none did. `back` is all of it, with what `refund` says (the server's sum). */
export function refundView(news) {
  if (!(news?.refund?.parts > 0 && news.back > 0)) return null;
  const { show, more } = few((news.refund.units ?? []).map(unitGift).filter(Boolean));
  return { parts: news.back, units: show, more };
}
