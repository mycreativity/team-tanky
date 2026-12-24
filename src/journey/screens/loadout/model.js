// The loadout (J04a to d, m, n; S2; #276, #380), without DOM: every unit is one tile, in its list above or in the rack below. A unit is
// picked and then its place; or a place first and then the unit. `state` is the store's, `local` is what only this screen knows:
// {chosen, pending}. view(state, local, table) says what is drawn; tap(...) says what a tap does. The screen draws and calls.
//
//   chosen   null or missing: none; 1..6: that place (in the rack: its unit is the one chosen)
//   pending  null | kind: a unit of the lists above is picked: the six places can take it, one tap puts it there
//
// The units are a table [{kind, name, level, role, src}] (unitTable): the kinds of src/sim/kinds.js, or a made-up one (J04n, debug/states.js).
// Prices and the ranks that open a unit are the server's, read through catalogOf() only.
// The order of the places says nothing in the battle (the building menus have their own order); the hangar parks the first ones in its bays.

import { LOADOUT_TABLE as KINDS } from '../../../sim/kinds.js'; // the units and the strikes (#437)
import { RULES } from '../../../sim/rules.js';
import { loadoutSummary, needsLine, LOADOUT_MAX } from '../../../sim/loadout.js';
import { unitName, structureName } from '../../../ui/names.js';
import { STOPS } from '../../data/road.js';
import { grouped } from '../../ui/dom.js';
import { switchesOf, usable } from '../../switches.js';

export const PLACES = LOADOUT_MAX;
export const LEVELS = ['light', 'medium', 'heavy'];
export const LEVEL_NAMES = { light: 'Light', medium: 'Medium', heavy: 'Heavy' };
export const LEVEL_BARS = { light: 1, medium: 2, heavy: 3 };
export const ROLES = Object.freeze({ airstrike: 'Bomber', buggy: 'Scout', mortar: 'Mortar', lynx: 'Escort', light: 'Raider', howitzer: 'Howitzer', heavy: 'Battle tank', airdefence: 'Air defence', breaker: 'Breaker', artillery: 'Rockets', atgm: 'Tank hunter', uav: 'Drones', laser: 'Laser', bomber: 'Big drone', radar: 'Radar', raider: 'Striker' });
/** The order in the lists: that of the rank road (#453), so what comes next stands next; a kind that is not on it comes after, in the order it is given. */
export const ORDER = Object.freeze([...STOPS].sort((a, b) => a.points - b.points).flatMap((s) => s.units ?? []));
export const SAY = Object.freeze({ offline: 'No connection. This needs the server.', maintenance: 'Back in a moment. We are working on the game.' });
export const SUMMARY_SLOW = ', a slow start';
export const TAP_A_UNIT = 'Tap a unit, then a place.';
export const ALL_IN = 'All in your loadout';

/** The units the loadout can show: every kind with a level, then `extra` (made-up ones). */
export function unitTable(extra = [], kinds = KINDS) {
  const real = Object.keys(kinds).filter((k) => kinds[k].level).map((kind) => ({ kind, name: unitName(kind), level: kinds[kind].level, role: ROLES[kind] ?? 'New unit' }));
  const rank = (u) => { const i = ORDER.indexOf(u.kind); return i < 0 ? ORDER.length : i; };
  return [...real, ...extra.map((u) => ({ role: ROLES[u.kind] ?? 'New unit', ...u }))].map((u, i) => [u, i]).sort(([a, i], [b, j]) => rank(a) - rank(b) || i - j).map(([u]) => u);
}

/**
 * The catalog as this screen needs it: {price(kind), opens(kind), givenAt(kind)}. One place to adapt when #270 changes its shape: today
 * `prices: {kind: parts}`, `opens: {kind: rank}` (from rank n it can be bought, 1 without), `ranks[].units` (given free at that rank).
 */
export function catalogOf(catalog) {
  const prices = catalog?.prices ?? {}, opens = catalog?.opens ?? {};
  const given = new Map();
  for (const r of catalog?.ranks ?? []) for (const k of r.units ?? []) given.set(k, r.id);
  const from = (k) => catalog?.stops?.find((s) => s.units?.includes(k)), start = (rank) => catalog?.ranks?.find((r) => r.id === rank)?.points ?? Infinity;
  /** The points of a stop between two ranks that opens `k` sooner than `rank` does (the Fox, #429); null: the rank is what opens it. */
  const between = (k, rank) => { const s = from(k); return s && !s.rank && s.points < start(rank) ? s.points : null; };
  return { price: (k) => (Number.isFinite(prices[k]) ? prices[k] : null), opens: (k) => opens[k] ?? 1, givenAt: (k) => given.get(k) ?? null, between };
}

/** The row of six as the model holds it: places 1..6, null for free. */
export const rowOf = (player) => Array.from({ length: PLACES }, (_, i) => player?.loadout?.[i] ?? null);
const placeOf = (row, kind) => row.indexOf(kind) + 1; // 0 when not placed
const count = (row) => row.filter(Boolean).length;
/** The chosen place: 1..6 or null. Nothing is chosen by itself. */
export const chosenOf = (row, local = {}) => local.chosen ?? null;

/**
 * One unit's tile: status 'own' | 'placed' | 'buy' | 'locked', its line and, for a unit that is not owned, the price and the rank
 * (no 'soon' since #295: every unit's HQ extension can make it).
 */
export function tileOf(unit, player, cat, row) {
  const { kind } = unit;
  const base = { kind, name: unit.name, level: unit.level, src: unit.src ?? null, place: placeOf(row, kind) || null };
  if (player.units.includes(kind)) return base.place ? { ...base, status: 'placed', line: `Place ${base.place}` } : { ...base, status: 'own', line: unit.role };
  const given = cat.givenAt(kind), price = cat.price(kind), opens = cat.opens(kind);
  const wait = (rank) => { // null: open. A rank opens it, or a stop on the way to that rank
    if (rank <= player.rank) return null;
    const points = cat.between?.(kind, rank) ?? null;
    return points === null ? { ...base, status: 'locked', rank, line: `Rank ${rank}` } : points <= player.rp ? null : { ...base, status: 'locked', rank, points, line: `${grouped(points)} RP` };
  };
  if (given && wait(given)) return wait(given);
  if (price === null) return null; // neither given nor sold: not shown
  if (wait(opens)) return wait(opens);
  return { ...base, status: 'buy', price, canPay: player.parts >= price, line: `Buy ${grouped(price)}` };
}

const kilo = (n) => `${Math.round(n / 1000)}K`;
const range = (costs) => (costs.length ? (Math.min(...costs) === Math.max(...costs) ? kilo(costs[0]) : `${kilo(Math.min(...costs))} \u2013 ${kilo(Math.max(...costs))}`) : '');

/** The kinds and rules of the table: the game's, with the made-up units' `buyAt` and `cost` added for the top line and the ranges. */
export function worldOf(table) {
  const kinds = { ...KINDS }, cost = { ...RULES.cost };
  for (const u of table) if (!kinds[u.kind]) { kinds[u.kind] = { level: u.level, buyAt: u.buyAt ?? (u.level === 'heavy' ? 'extTracked' : 'extWheeled') }; cost[u.kind] = u.cost ?? 100000; }
  return { kinds, rules: kinds === KINDS ? RULES : { ...RULES, cost } };
}

function sideOf(local, row, tiles, off) {
  const chosen = chosenOf(row, local), n = count(row);
  const nameOf = (kind) => tiles.find((t) => t.kind === kind)?.name ?? kind;
  if (local.pending) return { mode: 'place', title: `Place the ${nameOf(local.pending)}`, body: 'Tap a place.', buttons: [{ id: 'cancel', label: 'Cancel' }] };
  if (chosen && row[chosen - 1]) {
    const out = off.includes(row[chosen - 1]); // J04r (#480)
    return { mode: 'swap', title: `${chosen} \u00b7 ${nameOf(row[chosen - 1])}${out ? ', off for now' : ''}`, body: out ? 'Not in new battles. You keep it, and its place.' : 'Tap another unit to swap, here or above, or:', buttons: [{ id: 'remove', label: 'Remove', disabled: n <= 1 }, { id: 'details', label: 'Details' }] };
  }
  if (chosen) return { mode: 'free', title: `Place ${chosen} is free`, body: 'Tap a unit. It goes into this place.', buttons: [] };
  return n >= PLACES ? { mode: 'full', title: `${n} of ${PLACES} \u00b7 Full`, body: TAP_A_UNIT, buttons: [] }
    : { mode: 'room', title: `Room for ${PLACES - n} more`, body: TAP_A_UNIT, buttons: [] };
}

/** The buildings in few words, so the line stays one line on a phone (#380): 'Needs: wheeled and tracked extension'. */
function needsWords(needs) {
  if (!needs.length) return 'Needs: nothing';
  const names = needs.map((n) => structureName(n.building));
  if (!names.every((n) => / extension$/i.test(n))) return `Needs: ${needsLine(needs, structureName)}`;
  return `Needs: ${names.map((n) => n.replace(/ extension$/i, '').toLowerCase()).join(' and ')} extension`;
}

/** Everything the screen draws. `table`: unitTable(). */
export function view(state, local = {}, table = unitTable()) {
  const { player, catalog } = state;
  if (!player) return { empty: true };
  const cat = catalogOf(catalog), row = rowOf(player), { off } = switchesOf(state);
  const tiles = table.map((u) => tileOf(u, player, cat, row)).filter(Boolean).map((t) => ({ ...t, off: off.includes(t.kind) }));
  const { kinds, rules } = worldOf(table);
  const sum = loadoutSummary(usable(row, state), { kinds, rules });
  const chosen = chosenOf(row, local);
  const first = sum.first ? `First unit: ${kilo(sum.first.cost)} with building${sum.marked ? SUMMARY_SLOW : ''}` : '';
  const columns = LEVELS.map((level) => {
    const list = tiles.filter((t) => t.level === level && t.status !== 'placed').map((t) => ({ ...t, selected: local.pending === t.kind })); // what is in the rack is not up here
    return {
      level, name: LEVEL_NAMES[level], bars: LEVEL_BARS[level],
      range: range(table.filter((u) => u.level === level).map((u) => rules.cost[u.kind]).filter(Number.isFinite)),
      tiles: list, empty: list.length ? null : ALL_IN,
    };
  });
  const full = count(row) >= PLACES;
  const places = row.map((kind, i) => {
    const t = kind ? table.find((u) => u.kind === kind) : null;
    return { n: i + 1, kind, name: t?.name ?? kind, src: t?.src ?? null, ...(off.includes(kind) && { off: true }), level: t ? LEVEL_BARS[t.level] : 0, selected: chosen === i + 1 && !local.pending, offer: !!local.pending, pulse: !!local.pending && full };
  });
  return {
    empty: false, offline: state.conn !== 'online', parts: player.parts,
    needs: !(player.stats?.battles > 0) ? '' : needsWords(sum.needs), first, marked: sum.marked,
    columns, places, side: sideOf(local, row, tiles, off), chosen,
  };
}

const put = (row, i, kind) => { const next = [...row]; next[i] = kind; return next; };

/**
 * What a tap does. `what`: {unit: kind} | {info: kind} | {place: n} | {button: 'remove' | 'details' | 'cancel'} | {outside: true}.
 * Returns null (nothing happens), or {local, loadout?, open?: {route, params}, say?}. `local` replaces the screen's; `loadout`: the new row
 * of six, to save at once, with `placed` the kind that came from the lists. A server screen without a connection says why (`say`).
 */
export function tap(state, local, what, table = unitTable()) {
  const v = view(state, local, table);
  if (v.empty) return null;
  const { player } = state;
  const row = rowOf(player);
  const cat = catalogOf(state.catalog);
  const chosen = chosenOf(row, local);
  const save = (next, placed) => {
    if (state.conn !== 'online') return { say: state.conn === 'maintenance' ? 'maintenance' : 'offline' };
    return { loadout: next, ...(placed && { placed }), local: { chosen: null, pending: null } }; // nothing is chosen afterwards
  };
  const detail = (kind) => ({ open: { route: 'unit', params: { kind } } });
  const letGo = () => ({ local: { chosen: null, pending: null } });

  if (what.info) return detail(what.info);
  if (what.outside) return local.pending ? letGo() : null;

  if (what.button) {
    if (what.button === 'cancel') return local.pending ? letGo() : null;
    if (what.button === 'details') return chosen && row[chosen - 1] ? detail(row[chosen - 1]) : null;
    if (what.button === 'remove') {
      if (!chosen || !row[chosen - 1] || count(row) <= 1) return null;
      return save(put(row, chosen - 1, null));
    }
    return null;
  }

  if (what.place) {
    const i = what.place - 1;
    if (!(i >= 0 && i < PLACES)) return null;
    if (local.pending) return save(put(row, i, local.pending), local.pending); // the unit in it goes back to its list
    if (chosen === what.place) return letGo(); // a second tap lets go
    if (chosen && (row[chosen - 1] || row[i])) return save(put(put(row, i, row[chosen - 1]), chosen - 1, row[i])); // the two change places, or one moves to a free place
    return { local: { chosen: what.place, pending: null } };
  }

  if (what.unit) { // a tile of the lists above: what is in the rack is not there
    const t = v.columns.flatMap((c) => c.tiles).find((u) => u.kind === what.unit);
    if (!t) return null;
    if (t.status === 'buy' || t.status === 'locked' || t.status === 'soon') return detail(t.kind); // any tap
    if (local.pending === t.kind) return letGo(); // the same unit again
    if (chosen && !local.pending) return save(put(row, chosen - 1, t.kind), t.kind); // the place was chosen first
    return { local: { chosen: null, pending: t.kind } }; // picked: now its place
  }
  return null;
}
