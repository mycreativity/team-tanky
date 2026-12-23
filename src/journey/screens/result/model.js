// What the result (J09a to c) and the rewards (J10a to d) show, without DOM (#281). Every number is one the server sent in the Result
// (src/net/journey_protocol.js; `rewards` from #270): nothing is worked out again here, apart from the distance to the next rank, which is
// the catalog's threshold less the server's points (as the profile does it).

import { UNIT_KINDS } from '../../../sim/kinds.js';
import { unitName, structureName } from '../../../ui/names.js';
import { rankInfo, RANKS } from '../../data/ranks.js';
import { stopOfLook } from '../../data/road.js';
import { STICKERS, CAMOS } from '../../data/looks.js';
import { ROLES } from '../loadout/model.js';

const PICTURES = { win: 'assets/ui/journey/end-victory.webp', loss: 'assets/ui/journey/end-defeat.webp', draw: 'assets/ui/journey/match-wide.webp' };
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
    case 'win/time': return 'Time is up. Their HQ took more damage.';
    case 'win/left': return 'They left the battle.';
    case 'loss/buildings': return (foe.damage ?? 0) > (me.damage ?? 0) ? 'Your HQ is gone. They did more damage, too.' : 'Your HQ is gone.';
    case 'loss/time': return 'Time is up. Your HQ took more damage.';
    case 'loss/left': return 'You left the battle.';
    case 'draw/buildings': return 'Both HQs fell in the same moment.';
    case 'draw/time': return 'Time is up. The damage is equal.';
    case 'draw/server': return 'The server had to stop the battle. You keep what you earned.';
    default: return r.outcome === 'win' ? 'You won the battle.' : r.outcome === 'loss' ? 'You lost the battle.' : 'Nobody won the battle.';
  }
}

/** Whether the damage to the bases decided the battle on time and the server sent it (a result from before #281's fix has no baseDamage). */
const onBase = (r) => r.reason === 'time' && r.why !== 'hq' && Number.isFinite(r.me?.baseDamage) && Number.isFinite(r.foe?.baseDamage);

/** J09: the card. `me` is the player (its portrait follows its rank before the battle when the rewards say it). */
export function resultView(r, player = null) {
  if (!r) return null;
  const outcome = TITLES[r.outcome] ? r.outcome : 'draw';
  const myRank = r.rewards?.before?.rank ?? player?.rank ?? 1;
  const num = (side, k) => Math.max(0, Math.round(Number(side?.[k]) || 0));
  return {
    code: { win: 'J09a', loss: 'J09b', draw: 'J09c' }[outcome],
    outcome, title: TITLES[outcome], line: lineOf({ ...r, outcome }), picture: PICTURES[outcome],
    after: `Battle result \u00b7 after ${clock(r.seconds)}`,
    score: scoreView(r.score, r.foe?.name),
    me: { name: 'You', portrait: rankInfo(myRank).portrait },
    foe: { name: r.foe?.name ?? '', portrait: rankInfo(r.foe?.rank ?? 1).portrait },
    rows: [
      onBase(r) // on time the damage to the HQ decided (src/sim/result.js): that row, so it agrees with the line
        ? { label: 'Base damage done', me: short(num(r.foe, 'baseDamage')), foe: short(num(r.me, 'baseDamage')), deciding: true }
        : { label: 'Damage done', me: short(num(r.me, 'damage')), foe: short(num(r.foe, 'damage')) },
      { label: 'Units destroyed', me: grouped(num(r.me, 'destroyed')), foe: grouped(num(r.foe, 'destroyed')) },
      { label: 'Units lost', me: grouped(num(r.me, 'lost')), foe: grouped(num(r.foe, 'lost')) },
    ],
  };
}

/**
 * The steps after J09: 'count' (J10a or b, counting), one 'rank:<id>' per new rank in order (J10c), 'units' when a rank gave units (J10d),
 * then 'done': the player is through, the hangar (#382; the debug list starts there to show J10a or b with all of it counted). Without rewards
 * there is nothing after J09: [].
 */
export function stepsOf(r) {
  const w = r?.rewards;
  if (!w) return [];
  const ranks = (w.ranks ?? []).filter((id) => Number.isInteger(id));
  return ['count', ...ranks.map((id) => `rank:${id}`), ...(newUnits(w).some((k) => UNIT_KINDS.includes(k)) ? ['units'] : []), // J10d only for kinds of the game
    ...(deedLooks(w).length ? ['looks'] : []), 'done'];
}

/** The looks of the rewards that no new rank gave, shown on their own J10d: a deed's (battles played, won, units destroyed), and those of the small stops of the rank road until J10e shows them (#453). */
function deedLooks(w) {
  const of = (all, ids, what) => (ids ?? []).map((id) => lookOf(all, id)).filter((x) => x && !stopOfLook(what === 'sticker' ? 'stickers' : 'camos', x.id)?.rank).map((x) => ({ what, look: x }));
  return [...of(STICKERS, w?.stickers, 'sticker'), ...of(CAMOS, w?.camos, 'camo')];
}
const newUnits = (w) => (w?.units ?? []).filter((k) => typeof k === 'string');

const pointsOf = (catalog, id) => catalog?.ranks?.find((x) => x.id === id)?.points ?? null;

/**
 * J10a and b: the lines, the bar and the plate, before and after the count. `counting`: the count before J10c, when the battle gave a new
 * rank: the rank of before, its bar filling up to its end (the new rank comes with J10c; after it, without `counting`, the new one shows).
 */
export function rewardsView(r, catalog = null, { counting = false } = {}) {
  const w = r?.rewards;
  if (!w) return null;
  const rp = w.rp ?? { result: 0, score: 0 };
  const damage = short(w.damage ?? r.me?.damage ?? 0);
  const lines = [];
  if (rp.result > 0) lines.push({ id: 'result', label: { draw: 'Draw', loss: 'Defeat' }[r.outcome] ?? 'Victory', note: '', value: `+${grouped(rp.result)} RP` });
  if (rp.result > 0 || rp.score > 0) lines.push({ id: 'score', label: 'Score', note: `${damage} damage`, value: `+${grouped(rp.score)} RP` });
  const nothing = !(rp.result > 0 || rp.score > 0 || w.parts > 0) && stepsOf(r).length === 2; // no rows of zeros, and no rank or look after it: one plain line
  if (!nothing) lines.push({ id: 'parts', label: 'Parts', note: `${damage} damage`, value: `+${grouped(w.parts ?? 0)}` });
  const before = w.before ?? { rp: 0, rank: 1, parts: 0 }, after = w.after ?? before;
  const up = counting && after.rank > before.rank;
  const rank = rankInfo(up ? before.rank : after.rank).id, top = rank >= RANKS.length;
  const here = pointsOf(catalog, rank) ?? 0, next = top ? null : pointsOf(catalog, rank + 1);
  const span = next === null ? 0 : Math.max(1, next - here);
  const share = (v) => (top ? 1 : span ? Math.min(1, Math.max(0, (v - here) / span)) : 0);
  return {
    code: r.outcome === 'win' ? 'J10a' : 'J10b',
    title: nothing ? 'Battle over' : r.outcome === 'loss' ? 'You still earned' : 'You earned',
    lines, nothing: nothing ? 'Nothing earned this time.' : '',
    figure: rankInfo(rank).figure,
    rankLine: `${rankInfo(rank).name} \u00b7 ${grouped(after.rp)} RP`,
    toNext: up ? `${rankInfo(after.rank).name} reached` : top ? 'Highest rank' : next === null ? '' : `${grouped(Math.max(0, next - after.rp))} RP to ${rankInfo(rank + 1).name}`,
    bar: { from: share(Math.max(here, before.rp)), to: up ? 1 : share(after.rp) }, // yellow up to `from`, the new part in bone up to `to`
    parts: { from: before.parts, to: after.parts }, // the plate counts from one to the other: `to` is the server's total
  };
}

const lookOf = (all, id) => all.find((x) => x.id === id) ?? null;
const lookFile = (x) => `assets/ui/journey/${x.file}`;

/** J10c for rank `id`: its name, the line, the figures before and now, and the looks it gave (from the rewards, so only what really came). */
export function rankView(r, id, catalog = null) {
  const w = r.rewards ?? {};
  const now = rankInfo(id), was = rankInfo(Math.max(1, id - 1));
  const of = catalog?.ranks?.find((x) => x.id === id);
  const mine = (x) => (of ? of[x.list]?.includes(x.look.id) : stopOfLook(x.list, x.look.id)?.id === now.stop); // a deed's look is not this rank's: it has its own step
  const stickers = (w.stickers ?? []).map((s) => lookOf(STICKERS, s)).filter((x) => x && mine({ list: 'stickers', look: x }));
  const camos = (w.camos ?? []).map((c) => lookOf(CAMOS, c)).filter((x) => x && mine({ list: 'camos', look: x }));
  const parts = [...stickers.map((s) => `the ${s.name} insignia`), ...camos.map((c) => `the ${c.name} camo`)];
  const words = list(parts);
  return {
    code: 'J10c',
    rank: `Rank ${now.id}`, name: now.name, figure: now.figure, before: was.figure,
    line: `You have left the ${PLURAL[was.name] ?? `${was.name.toLowerCase()}s`} behind. Others see it on the loading screen and in the battle.`,
    looks: [...stickers.map((s) => ({ what: 'sticker', name: s.name, src: lookFile(s) })), ...camos.map((c) => ({ what: 'camo', name: c.name, src: lookFile(c) }))],
    looksLine: words ? `${words[0].toUpperCase()}${words.slice(1)}` : '',
  };
}

const COUNT = ['', 'A new unit', 'Two new units', 'Three new units', 'Four new units'];
/**
 * J10d: the units the new ranks gave, as the server sent them: kinds of the game in UNIT_KINDS order. `extra` [{kind, name, level, role}]:
 * made-up units of the debug states (the Rhino of the design is no kind yet), shown with the grey tank.
 */
export function unitsView(r, extra = []) {
  const w = r.rewards ?? {};
  const made = extra.filter((u) => newUnits(w).includes(u.kind) && !UNIT_KINDS.includes(u.kind));
  const kinds = UNIT_KINDS.filter((k) => newUnits(w).includes(k));
  const top = rankInfo(w.after?.rank ?? w.ranks?.[w.ranks.length - 1] ?? 1);
  const n = kinds.length + made.length;
  const text = n === 1 ? 'It is yours now, free. Put it in your loadout to take it into battle.' : 'They are yours now, free. Put them in your loadout to take them into battle.';
  return {
    code: 'J10d',
    rank: `Rank ${top.id} \u00b7 ${top.name}`, title: COUNT[n] ?? `${n} new units`, text,
    units: [...kinds.map((kind) => ({ kind, name: unitName(kind), role: ROLES[kind] ?? 'New unit', src: `assets/ui/units/${kind}.png` })),
      ...made.map((u) => ({ kind: u.kind, name: u.name, role: ROLES[u.kind] ?? u.role ?? 'New unit', src: null }))],
    show: kinds[0] ?? null,
  };
}

const DEED = { battles: (n) => `${grouped(n)} battles played`, won: (n) => `${grouped(n)} ${n === 1 ? 'victory' : 'victories'}`, destroyed: (n) => `${grouped(n)} units destroyed`,
  wonWith: (n, look) => `${grouped(n)} ${n === 1 ? 'victory' : 'victories'} with the ${unitName(look.get.kind)}`, hqs: (n) => `${grouped(n)} ${n === 1 ? 'enemy HQ' : 'enemy HQs'} destroyed` };
/** At most this many looks show on J10d: a veteran's first battle after the 100 insignia (#330) opens dozens at once; the rest is "and N more". */
export const LOOKS_SHOWN = 8;
/** J10d for looks a deed gave (no new rank): what earned them, the looks (at most LOOKS_SHOWN, `more` the rest), and Show my look. */
export function looksView(r) {
  const found = deedLooks(r?.rewards);
  const deeds = [...new Set(found.map(({ look }) => { const [k] = Object.keys(look.get); return DEED[k]?.(look.get[k], look) ?? ''; }).filter(Boolean))].slice(-3);
  const one = found.length === 1 ? found[0] : null;
  const own = found.filter((x) => x.what === 'sticker'), camos = found.filter((x) => x.what === 'camo');
  const c = Math.max(Math.min(camos.length, LOOKS_SHOWN / 2), LOOKS_SHOWN - own.length); // too many: the last earned of both kinds, not the first insignia only
  const shown = found.length <= LOOKS_SHOWN ? found : [...own.slice(-(LOOKS_SHOWN - c) || own.length), ...camos.slice(-c || camos.length)];
  return {
    code: 'J10d',
    kicker: deeds.join(' \u00b7 ') || 'New in the hangar',
    title: one ? `A new ${one.what === 'sticker' ? 'insignia' : one.what}` : 'New looks',
    text: `${one ? 'It is' : 'They are'} yours now. Others see ${one ? 'it' : 'them'} on the loading screen and in the battle.`,
    looks: shown.map(({ what, look }) => ({ what, id: look.id, name: look.name, src: lookFile(look) })),
    more: Math.max(0, found.length - LOOKS_SHOWN),
  };
}
