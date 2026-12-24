// What the result (J09a to c) and the rewards (J10a to d) show, without DOM (#281). Every number is one the server sent in the Result
// (src/net/journey_protocol.js; `rewards` from #270): nothing is worked out again here, apart from the distance to the next rank, which is
// the catalog's threshold less the server's points (as the profile does it).

import { structureName, unitName } from '../../../ui/names.js';
import { rankInfo, RANKS } from '../../data/ranks.js';
import { LOOKS, figureFile, grows, portraitFile } from '../../data/rank_looks.js';
import { STICKERS, CAMOS, deedOf } from '../../data/looks.js';
import { stopOfLook } from '../../data/road.js';
import { piece, roadOf, giftWords, giftsOfRanks, lookGift } from '../road/model.js';

const TITLES = { win: 'Victory', loss: 'Defeat', draw: 'Draw' };
const PLURAL = { Spy: 'spies' };

/** 1240 -> "1 240" (a space that does not break). */
export const grouped = (n) => String(Math.round(n)).replace(/\B(?=(\d{3})+$)/g, '\u00a0');
/** Damage as the pictures write it: 640, 6.1K, 12.4K, 124K, 1.2M. */
export function short(n) {
  const v = Math.max(0, Math.round(Number(n) || 0));
  if (v < 1000) return String(v);
  if (v < 100000) return `${(Math.floor(v / 100) / 10).toFixed(1).replace(/\.0$/, '')}K`;
  if (v < 1e6) return `${Math.floor(v / 1000)}K`;
  return `${(Math.floor(v / 1e5) / 10).toFixed(1).replace(/\.0$/, '')}M`;
}
/** 702 s -> "11:42". */
export const clock = (s) => { const t = Math.max(0, Math.round(Number(s) || 0)); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; };
/** ['HQ', 'Plant', 'Airbase'] -> "HQ, Plant and Airbase". */
export const list = (words) => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`);

const BUILDING_ORDER = ['hq', 'extWheeled', 'extTracked', 'plant', 'airbase', 'gunTurret', 'rocketTurret'];
/** The buildings of the other side that are gone, in a fixed order, as words. */
function gone(kinds = []) {
  const known = [...new Set(kinds)].sort((a, b) => (BUILDING_ORDER.indexOf(a) + 1 || 99) - (BUILDING_ORDER.indexOf(b) + 1 || 99));
  return known.map(structureName);
}

/**
 * The score between the two (journey_protocol.js Score) as J09 and J07 show it: mine first, draws apart and only when there are any. Null
 * before the first finished battle. `spoken`: what a screen reader says.
 */
export function scoreView(score, foe = '') {
  const [me, them, draws] = [score?.me, score?.foe, score?.draws].map((v) => Math.max(0, Math.round(Number(v) || 0)));
  if (!(me || them || draws)) return null;
  const drawn = draws ? `${grouped(draws)} ${draws === 1 ? 'draw' : 'draws'}` : '';
  return { me: grouped(me), foe: grouped(them), draws: drawn, caption: 'Battles between you two', spoken: `Battles between you two: you ${me}, ${foe || 'the other one'} ${them}${drawn ? `, ${drawn}` : ''}` };
}

const ASK_LINES = { wants: (n) => `${n} wants a rematch`, asked: (n) => `Waiting for ${n}`, silent: (n) => `No answer from ${n}`, gone: (n) => `${n} is back in the hangar` };

/**
 * J09's two buttons and the line above them (J09a, J09d to J09f) for result `r` and the store's `rematch`. Nobody to play again when one of the
 * two left or the server ended the battle: Rematch is dimmed from the start.
 */
export function rematchView(r, rematch = null) {
  const state = r.reason === 'left' || r.reason === 'server' ? 'off' : rematch?.battle === r.id ? rematch.state : null;
  return {
    state,
    label: state === 'asked' ? 'Asked' : 'Rematch',
    disabled: state !== null && state !== 'wants',
    yellow: state === 'wants', // Rematch takes Continue's yellow; neither moves
    line: ASK_LINES[state]?.(r.foe?.name ?? '') ?? '',
  };
}

export const COUNT_MS = 3000; // J09h (#503): Rematch and Continue wait this long, so an emote can be sent and seen
/** What the buttons still count at `now` for a card that first showed at `from` (null: nothing to wait for): 3, 2, 1, or 0: they work. Nobody waits for who is gone (`state` of rematchView). */
export const countOf = (from, now, state = null) => (from === null || !here(state) ? 0 : Math.max(0, Math.ceil((from + COUNT_MS - now) / 1000)));
/** Whether the other one is still at the card, for all this page knows: then emotes go to and fro. */
export const here = (state) => state === null || state === 'wants' || state === 'asked';

/** The line under the title of J09, for every ending (the plan's decision 8 for a defeat on time). */
export function lineOf(r) {
  const me = r.me ?? {}, foe = r.foe ?? {};
  const key = `${r.outcome}/${r.reason}`;
  switch (key) {
    case 'win/buildings': {
      const words = gone(foe.buildingsLost);
      if (!words.length) return 'Their HQ is gone.';
      return `Their ${list(words)} ${words.length === 1 ? 'is' : 'are'} gone.`;
    }
    case 'win/time': return onBase(r) ? 'Time is up. Their HQ took more damage.' : 'Time is up. You did more damage.';
    case 'win/left': return 'They left the battle.';
    case 'loss/buildings': return (foe.damage ?? 0) > (me.damage ?? 0) ? 'Your HQ is gone. They did more damage, too.' : 'Your HQ is gone.';
    case 'loss/time': return onBase(r) ? 'Time is up. Your HQ took more damage.' : 'Time is up. They did more damage.';
    case 'loss/left': return 'You left the battle.';
    case 'draw/buildings': return 'Both HQs fell in the same moment.';
    case 'draw/time': return 'Time is up. The damage is equal.';
    case 'draw/server': return 'The server had to stop the battle. You keep what you earned.';
    default: return r.outcome === 'win' ? 'You won the battle.' : r.outcome === 'loss' ? 'You lost the battle.' : 'Nobody won the battle.';
  }
}

/** Whether the damage to the bases decided the battle on time: only one from before #356, that was not shown yet; the server sends `baseDamage` no more. */
const onBase = (r) => r.reason === 'time' && r.why !== 'hq' && Number.isFinite(r.me?.baseDamage) && Number.isFinite(r.foe?.baseDamage);

/** J09: the card. `me` is the player (its portrait follows its rank before the battle when the rewards say it). */
export function resultView(r, player = null) {
  if (!r) return null;
  const outcome = TITLES[r.outcome] ? r.outcome : 'draw';
  const myRank = r.rewards?.before?.rank ?? player?.rank ?? 1;
  const num = (side, k) => Math.max(0, Math.round(Number(side?.[k]) || 0));
  return {
    code: { win: 'J09a', loss: 'J09b', draw: 'J09c' }[outcome],
    outcome, title: TITLES[outcome], line: lineOf({ ...r, outcome }),
    after: `Battle result \u00b7 after ${clock(r.seconds)}`,
    score: scoreView(r.score, r.foe?.name),
    me: { name: 'You', portrait: rankInfo(myRank).portrait },
    foe: { name: r.foe?.name ?? '', portrait: rankInfo(r.foe?.rank ?? 1).portrait },
    rows: [
      onBase(r) // the row that decided, so it agrees with the line
        ? { label: 'Base damage done', me: short(num(r.foe, 'baseDamage')), foe: short(num(r.me, 'baseDamage')), deciding: true }
        : { label: 'Damage done', me: String(num(r.me, 'damage')), foe: String(num(r.foe, 'damage')), ...(r.reason === 'time' && { deciding: true }) }, // the same two numbers as in the battle's bar (#356)
      { label: 'Units destroyed', me: grouped(num(r.me, 'destroyed')), foe: grouped(num(r.foe, 'destroyed')) },
      { label: 'Units lost', me: grouped(num(r.me, 'lost')), foe: grouped(num(r.foe, 'lost')) },
    ],
  };
}

/**
 * The steps after J09: 'count' (J10a or b, counting, with the piece of the Tour of Duty: J10e), 'rank:<id>' for the highest new rank with all that is new with
 * it (J10c), 'looks' for what a deed gave (J10d), then 'done': the player is through, the hangar (#382; the debug list starts there to show J10a or b with
 * all of it counted). Without rewards there is nothing after J09: [].
 */
export function stepsOf(r) {
  const w = r?.rewards;
  if (!w) return [];
  const ranks = (w.ranks ?? []).filter((id) => Number.isInteger(id));
  return ['count', ...(ranks.length ? [`rank:${Math.max(...ranks)}`] : []), ...(deedLooks(w).length ? ['looks'] : []), 'done'];
}

/** The small stops the battle passed that brought something: parts, or a unit or a look the rewards name. The server names every stop, also one whose look the player had by its deed (#487): nothing new is shown for that. */
function newStops(w, catalog) {
  const brought = (s) => !s.rank && (s.parts > 0 || ['units', 'camos', 'stickers', 'emotes'].some((list) => s[list]?.some((id) => w[list]?.includes(id))));
  return roadOf(catalog).stops.filter((s) => w?.stops?.includes(s.id) && brought(s)).map((s) => s.id);
}

/** Whether the count itself brings something new: a small stop of the Tour of Duty, or one without end (J10e). A rematch keeps it for the hangar (flow.js). */
export const passedStops = (r, catalog = null) => newStops(r?.rewards, catalog).length > 0 || r?.rewards?.loops > 0;

/** The looks a deed gave, with that deed: [{what, look, deed: {won: 125}}]. Those of the Tour of Duty show on J10c and J10e; one with two ways (#487) is a deed's unless its stop was passed in the same battle. */
function deedLooks(w) {
  const of = (all, ids, what, list) => (ids ?? []).map((id) => all.find((x) => x.id === id)).filter(Boolean)
    .map((look) => ({ what, look, deed: !look.get.road ? look.get : w.stops?.includes(stopOfLook(list, look.id)?.id) ? null : deedOf(look) })).filter((x) => x.deed);
  return [...of(STICKERS, w?.stickers, 'sticker', 'stickers'), ...of(CAMOS, w?.camos, 'camo', 'camos')];
}

const pointsOf = (catalog, id) => catalog?.ranks?.find((x) => x.id === id)?.points ?? null;

/** What the units of this battle did for the rank figure (#484): {rank, from, to, n, destroyed, next, promoted}, or null (a rank with one look, a server from before, the computer). */
export function lookOfBattle(r) {
  const k = r?.rewards?.look;
  const count = (v) => Number.isSafeInteger(v) && v >= 0, look = (v) => count(v) && v >= 1 && v <= LOOKS;
  if (!k || !grows(k.rank) || !look(k.from) || !look(k.to) || k.to < k.from || !count(k.destroyed) || !(k.next === null || (count(k.next) && k.next > 0))) return null; // a wrong one: no line and no change
  return { ...k, promoted: (r.rewards.after?.rank ?? k.rank) !== k.rank };
}
/** The looks this battle brought, in turn: [3] or [2, 3]. */
export const newLooks = (r) => { const k = lookOfBattle(r); return k ? Array.from({ length: Math.max(0, k.to - k.from) }, (_, i) => k.from + 1 + i) : []; };
/** The pictures that are new after result `r`: {figures, burst}, files. Nothing changed: none. */
export function picturesAfter(r) {
  const k = lookOfBattle(r), looks = newLooks(r), up = (r?.rewards?.ranks ?? []).length ? r.rewards.after?.rank : null;
  return {
    figures: [...looks.flatMap((n) => [figureFile(k.rank, n), portraitFile(k.rank, n)]), ...(up ? [figureFile(up), portraitFile(up)] : [])],
    burst: looks.length ? ['blast-early', 'blast-late', 'sparks', 'flames', 'bed', 'rise', 'smoke', 'low'].map((f) => `assets/ui/journey/fire/${f}.webp`) : [],
  };
}
/** The line under Parts: {id, label, note, value, tone: 'new' | 'far'}. */
function lookLine(r) {
  const k = lookOfBattle(r);
  if (!k) return null;
  const fresh = k.to > k.from; // a new rank starts over: what was still to go for the old one says nothing any more
  return { id: 'look', label: 'Destroyed', note: `${grouped(k.destroyed)} this battle`, value: fresh ? 'New look!' : k.promoted ? '' : k.next === null ? 'Top look reached' : `${grouped(k.next)} to your next look`, tone: fresh ? 'new' : 'far' };
}

/**
 * J10a and b: the lines, the bar and the plate, before and after the count. `counting`: the count before J10c, when the battle gave a new
 * rank: the rank of before, its bar filling up to its end (the new rank comes with J10c; after it, without `counting`, the new one shows).
 */
export function rewardsView(r, catalog = null, { counting = false, player = null } = {}) {
  const w = r?.rewards;
  if (!w) return null;
  const rp = w.rp ?? { result: 0, score: 0 };
  const damage = grouped(Math.max(0, w.damage ?? r.me?.damage ?? 0));
  const lines = [], label = { draw: 'Draw', loss: 'Defeat' }[r.outcome] ?? 'Victory';
  if (w.less === 'computer') lines.push({ id: 'result', label, note: 'against the computer', value: 'No RP' }); // J10h: the player chose to fight it
  else {
    if (rp.result > 0) lines.push({ id: 'result', label, note: w.less === 'left' ? 'they left too soon' : '', value: `+${grouped(rp.result)} RP` }); // J10g
    if (rp.result > 0 || rp.score > 0) lines.push({ id: 'score', label: 'Score', note: `${damage} damage`, value: `+${grouped(rp.score)} RP` });
  }
  const nothing = !(lines.length || w.parts > 0 || newLooks(r).length) && stepsOf(r).length === 2; // no rows of zeros, and no rank or look after it: one plain line
  if (!nothing) lines.push({ id: 'parts', label: 'Parts', note: `${damage} damage`, value: `+${grouped(w.parts ?? 0)}` });
  const look = nothing ? null : lookLine(r);
  if (look) lines.push(look);
  const before = w.before ?? { rp: 0, rank: 1, parts: 0 }, after = w.after ?? before;
  const up = counting && after.rank > before.rank;
  const rank = rankInfo(up ? before.rank : after.rank).id, top = rank >= RANKS.length;
  const next = top ? null : pointsOf(roadOf(catalog), rank + 1);
  return {
    code: r.outcome === 'win' ? 'J10a' : 'J10b',
    title: nothing ? 'Battle over' : r.outcome === 'loss' ? 'You still earned' : 'You earned',
    lines, nothing: nothing ? 'Nothing earned this time.' : '',
    rankLine: `${rankInfo(rank).name} \u00b7 ${grouped(after.rp)} RP`,
    toNext: up ? `${rankInfo(after.rank).name} reached` : top ? 'Highest rank' : next === null ? '' : `${grouped(Math.max(0, next - after.rp))} RP to ${rankInfo(rank + 1).name}`,
    road: roadPiece(r, catalog, player),
    parts: { from: before.parts, to: after.parts }, // the plate counts from one to the other: `to` is the server's total
  };
}

export const PIECE_W = 446; // px: the rail on the panel
const FROM = 20, ONE = [152, 330], NEXT = 243, MANY = [60, 152, 244], AFTER = 336; // px on the panel (J10a, J10e): the rail's start, one stop passed and the next, the next alone, more of them
/**
 * The piece of the Tour of Duty of this battle: {tiles: [{x, gift, state: 'done' | 'far', head, line}], more, from, to, rail}: the tiles' middles, and the shares of the rail that were yellow
 * before the battle and are now. A stop passed is 'New'; the next one says how far it is.
 */
export function roadPiece(r, catalog = null, player = null) {
  const w = r?.rewards, before = w?.before?.rp ?? 0, after = w?.after?.rp ?? before;
  const p = piece(catalog, before, after, { units: player?.units, stickers: player?.stickers, camos: player?.camos, emotes: player?.emotes, loopAt: player?.loopAt, rank: w?.after?.rank }, { stops: w?.stops ? newStops(w, catalog) : null });
  const at = p.passed.length === 1 ? [ONE[0]] : MANY.slice(0, p.passed.length), last = p.passed.length === 0 ? NEXT : p.passed.length === 1 ? ONE[1] : AFTER;
  const words = (g) => (g.what === 'parts' ? `${grouped(g.parts)} parts` : g.name);
  const tiles = p.passed.map((i, k) => ({ x: at[k], key: i.key, gift: i.gives[0], state: 'done', head: 'New', line: words(i.gives[0]) }));
  if (p.next) tiles.push({ x: last, key: p.next.key, gift: p.next.main, state: 'far', head: words(p.next.main), line: `${grouped(p.next.points - after)} RP to go` });
  const marks = [[p.start, FROM], ...p.passed.map((i, k) => [i.points, at[k]]), ...(p.next ? [[p.next.points, last]] : [])].filter(([v], i, l) => i === 0 || v > l[i - 1][0]);
  const place = (v) => { // the points between two marks in proportion; past the last one: the end of the rail
    for (let i = 1; i < marks.length; i++) if (v <= marks[i][0]) { const [a, xa] = marks[i - 1], [b, xb] = marks[i]; return xa + ((xb - xa) * Math.max(0, v - a)) / (b - a); }
    return FROM + PIECE_W;
  };
  const share = (v) => (place(v) - FROM) / PIECE_W;
  return { tiles, more: p.more, from: share(before), to: share(after), passedAt: p.passed.map((i) => share(i.points)) };
}

/** What one card of J10c or J10d can hold; more: the last one says how many. */
export const CARDS = 4;
/**
 * J10c for rank `id`, the highest new one: its name, the line, the figures before and now, and everything new with it (`gifts`: units, camos, insignia, parts) on one screen,
 * also of the ranks passed in the same battle. What the rewards do not name the player had already. `button`: {label, put: kind} for the one new unit; more at once: the loadout; none: the look.
 */
export function rankView(r, id, catalog = null) {
  const w = r.rewards ?? {}, now = rankInfo(id), ids = (w.ranks ?? [id]).filter((x) => x <= id);
  const was = rankInfo(Math.max(1, Math.min(w.before?.rank ?? id - 1, id - 1)));
  const fresh = { unit: (g) => (w.units ?? []).includes(g.kind), camo: (g) => (w.camos ?? []).includes(g.id), sticker: (g) => (w.stickers ?? []).includes(g.id), emote: (g) => (w.emotes ?? []).includes(g.id), parts: () => (w.roadParts ?? 0) > 0 };
  const gifts = giftsOfRanks(catalog, ids).filter((g) => fresh[g.what](g));
  const units = gifts.filter((g) => g.what === 'unit'), look = gifts.find((g) => g.what === 'camo' || g.what === 'sticker');
  return {
    code: 'J10c',
    rank: `Rank ${now.id}`, name: now.name, figure: now.figure, before: was.figure, old: { rank: was.id, look: lookOfBattle(r)?.rank === was.id ? lookOfBattle(r).to : 1 },
    line: `You have left the ${PLURAL[was.name] ?? `${was.name.toLowerCase()}s`} behind.`,
    gifts: gifts.length > CARDS ? gifts.slice(0, CARDS - 1) : gifts, more: gifts.length > CARDS ? gifts.length - CARDS + 1 : 0,
    button: units.length === 1 ? { label: 'Put in loadout', put: units[0].kind } : units.length ? { label: 'To the loadout', route: 'loadout', news: 'loadout' }
      : look ? { label: 'Show my look', route: 'look', news: 'look' } : null,
  };
}

const DEED = { battles: (n) => `played ${grouped(n)} ${n === 1 ? 'battle' : 'battles'}`, won: (n) => `won ${grouped(n)} ${n === 1 ? 'battle' : 'battles'}`, destroyed: (n) => `destroyed ${grouped(n)} ${n === 1 ? 'unit' : 'units'}`,
  wonWith: (n, kinds) => `won ${grouped(n)} ${n === 1 ? 'battle' : 'battles'} with the ${list(kinds.map(unitName))}`, hqs: (n) => `destroyed ${grouped(n)} ${n === 1 ? 'enemy HQ' : 'enemy HQs'}` };
/** At most this many looks show on J10d: a veteran's first battle after the 100 insignia (#330) opens dozens at once; the rest is "and N more". */
export const LOOKS_SHOWN = 8;
/** J10d for the looks a deed gave: what the player did, the looks (at most LOOKS_SHOWN, `more` the rest), and Show my look. */
export function looksView(r) {
  const found = deedLooks(r?.rewards);
  const most = {}; // of each kind of deed the furthest one
  for (const { deed } of found) { const [k] = Object.keys(deed); most[k] = Math.max(most[k] ?? 0, deed[k]); }
  const kinds = found.map(({ deed }) => deed.kind).filter(Boolean); // #472: the units whose own insignia came
  const deeds = Object.keys(DEED).filter((k) => most[k]).map((k) => DEED[k](most[k], kinds)), more = Math.max(0, found.length - LOOKS_SHOWN);
  const one = found.length === 1 ? lookGift(found[0].what, found[0].look.id) : null;
  const own = found.filter((x) => x.what === 'sticker'), camos = found.filter((x) => x.what === 'camo');
  const c = Math.max(Math.min(camos.length, LOOKS_SHOWN / 2), LOOKS_SHOWN - own.length); // too many: the last earned of both kinds, not the first insignia only
  const shown = found.length <= LOOKS_SHOWN ? found : [...own.slice(-(LOOKS_SHOWN - c) || own.length), ...camos.slice(-c || camos.length)];
  return {
    code: 'J10d', kicker: 'Deed done',
    title: one ? `New ${one.what === 'sticker' ? 'insignia' : 'camo'}` : 'New looks',
    text: [`You ${list(deeds)}.`, one ? `The ${giftWords(one)} is yours.` : more ? `These and ${more} more are yours.` : 'They are yours.'],
    looks: shown.map(({ what, look }) => lookGift(what, look.id)),
    more,
  };
}
