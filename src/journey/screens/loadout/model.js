// The loadout (J04a to d, m, n; S2; #276), without DOM: first the place, then the unit. `state` is the store's, `local` is what only this
// screen knows: {chosen, pending}. view(state, local, table) says what is drawn; tap(...) says what a tap does. The screen draws and calls.
//
//   chosen   undefined: the first free place (on opening); null: none (let go, or full); 1..6: that place
//   pending  null | kind: a seventh unit was tapped with a full rack (J04m): the places pulse, one tap swaps
//
// The units are a table [{kind, name, level, role, src}] (unitTable): the kinds of src/sim/kinds.js, or a made-up one (J04n, debug/states.js).
// Prices and the ranks that open a unit are the server's, read through catalogOf() only.

import { KINDS, comingSoon, comingSoonLine } from '../../../sim/kinds.js';
import { RULES } from '../../../sim/rules.js';
import { loadoutSummary, needsLine, LOADOUT_MAX } from '../../../sim/loadout.js';
import { unitName, structureName } from '../../../ui/names.js';
import { grouped } from '../../ui/dom.js';

export const PLACES = LOADOUT_MAX;
export const LEVELS = ['light', 'medium', 'heavy'];
export const LEVEL_NAMES = { light: 'Light', medium: 'Medium', heavy: 'Heavy' };
export const LEVEL_BARS = { light: 1, medium: 2, heavy: 3 };
export const ROLES = Object.freeze({ buggy: 'Scout', mortar: 'Mortar', lynx: 'Escort', light: 'Raider', howitzer: 'Howitzer', heavy: 'Battle tank', airdefence: 'Air defence', breaker: 'Breaker', artillery: 'Rockets', atgm: 'Tank hunter', jammer: 'Blackout', uav: 'Drones' });
/** The order of the design (the table of Spec-2026-12-17-unit-field-advice); a kind it does not name comes after, in the order it is given. */
export const ORDER = Object.freeze(['buggy', 'mortar', 'lynx', 'light', 'howitzer', 'heavy', 'airdefence', 'breaker', 'artillery', 'atgm', 'uav', 'jammer']); // the Viper (#262): after the design's table // the Kestrel (#263), the Bat (#264): after the design's table
export const SAY = Object.freeze({ offline: 'No connection. This needs the server.', maintenance: 'Back in a moment. We are working on the game.' });
export const SUMMARY_SLOW = ': a slow start';

/** The units the loadout can show: every kind with a level (never the Mule), then `extra` (made-up ones). */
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
  return { price: (k) => (Number.isFinite(prices[k]) ? prices[k] : null), opens: (k) => opens[k] ?? 1, givenAt: (k) => given.get(k) ?? null };
}

/** The row of six as the model holds it: places 1..6, null for free. */
export const rowOf = (player) => Array.from({ length: PLACES }, (_, i) => player?.loadout?.[i] ?? null);
const placeOf = (row, kind) => row.indexOf(kind) + 1; // 0 when not placed
const freeFrom = (row, from = 0) => { for (let k = 0; k < PLACES; k++) { const i = (from + k) % PLACES; if (row[i] === null) return i + 1; } return null; };
const count = (row) => row.filter(Boolean).length;
/** The chosen place: 1..6 or null. */
export const chosenOf = (row, local = {}) => (local.chosen === undefined ? freeFrom(row) : local.chosen);

/**
 * One unit's tile: status 'own' | 'placed' | 'buy' | 'locked' | 'soon', its line and, for a unit that is not owned, the price and the rank.
 * 'soon': owned (or given at the player's rank) but its building cannot reach its level yet (the Rhino until #249): not put in a place.
 */
export function tileOf(unit, player, cat, row) {
  const { kind } = unit;
  const base = { kind, name: unit.name, level: unit.level, src: unit.src ?? null, place: placeOf(row, kind) || null };
  if (comingSoon(kind) && player.units.includes(kind)) return { ...base, status: 'soon', soon: comingSoonLine(kind, structureName), line: 'Coming soon' };
  if (player.units.includes(kind)) return base.place ? { ...base, status: 'placed', line: `Place ${base.place}` } : { ...base, status: 'own', line: unit.role };
  const given = cat.givenAt(kind), price = cat.price(kind), opens = cat.opens(kind);
  if (given && given > player.rank) return { ...base, status: 'locked', rank: given, line: `Rank ${given}` };
  if (price === null) return null; // neither given nor sold: not shown
  if (opens > player.rank) return { ...base, status: 'locked', rank: opens, line: `Rank ${opens}` };
  return { ...base, status: 'buy', price, line: `Buy ${grouped(price)}` };
}

const kilo = (n) => `${Math.round(n / 1000)}K`;
const range = (costs) => (costs.length ? (Math.min(...costs) === Math.max(...costs) ? kilo(costs[0]) : `${kilo(Math.min(...costs))} \u2013 ${kilo(Math.max(...costs))}`) : '');

/** The kinds and rules of the table: the game's, with the made-up units' `buyAt`, `needLevel` and `cost` added for the top line and the ranges. */
export function worldOf(table) {
  const kinds = { ...KINDS }, cost = { ...RULES.cost };
  for (const u of table) if (!kinds[u.kind]) { kinds[u.kind] = { level: u.level, buyAt: u.buyAt ?? 'workshop', needLevel: u.needLevel ?? (u.level === 'heavy' ? 2 : 1) }; cost[u.kind] = u.cost ?? 100000; }
  return { kinds, rules: kinds === KINDS ? RULES : { ...RULES, cost } };
}

function sideOf(state, local, row, tiles) {
  const chosen = chosenOf(row, local), n = count(row);
  const home = tiles.some((t) => t.status === 'own');
  if (local.pending) return { mode: 'place', title: `Place the ${tiles.find((t) => t.kind === local.pending)?.name}`, body: 'Tap a place. The unit in it goes back to the list.', buttons: [{ id: 'cancel', label: 'Cancel' }] };
  if (chosen && row[chosen - 1]) {
    const t = tiles.find((u) => u.kind === row[chosen - 1]);
    return { mode: 'swap', title: `${chosen} \u00b7 ${t?.name ?? row[chosen - 1]}`, body: 'Tap another unit to swap, or:', buttons: [{ id: 'remove', label: 'Remove', disabled: n <= 1 }, { id: 'details', label: 'Details' }] };
  }
  if (chosen) {
    const room = PLACES - n;
    return home ? { mode: 'free', title: `Place ${chosen} is free`, body: 'Tap a unit above. It goes into this place.', buttons: [] }
      : { mode: 'room', title: `Room for ${room} more`, body: 'All your units are in. Win battles and buy a new one from the list above.', buttons: [] };
  }
  return { mode: 'full', title: n >= PLACES ? `${n} of ${PLACES} \u00b7 Full` : `${n} of ${PLACES}`, body: n >= PLACES ? 'Tap a place to change or empty it.' : 'Tap a place, or a unit above.', buttons: [] };
}

/** Everything the screen draws. `table`: unitTable(). */
export function view(state, local = {}, table = unitTable()) {
  const { player, catalog } = state;
  if (!player) return { empty: true };
  const cat = catalogOf(catalog), row = rowOf(player);
  const tiles = table.map((u) => tileOf(u, player, cat, row)).filter(Boolean);
  const { kinds, rules } = worldOf(table);
  const sum = loadoutSummary(row.filter(Boolean), { kinds, rules });
  const chosen = chosenOf(row, local);
  const first = sum.first ? `First unit for ${kilo(sum.first.cost)}, building included${sum.marked ? SUMMARY_SLOW : ''}` : '';
  const columns = LEVELS.map((level) => ({
    level, name: LEVEL_NAMES[level], bars: LEVEL_BARS[level],
    range: range(table.filter((u) => u.level === level).map((u) => rules.cost[u.kind]).filter(Number.isFinite)),
    tiles: tiles.filter((t) => t.level === level).map((t) => ({ ...t, selected: local.pending === t.kind })),
  }));
  const places = row.map((kind, i) => {
    const t = kind ? table.find((u) => u.kind === kind) : null;
    return { n: i + 1, kind, name: t?.name ?? kind, src: t?.src ?? null, level: t ? LEVEL_BARS[t.level] : 0, selected: chosen === i + 1 && !local.pending, pulse: !!local.pending };
  });
  return {
    empty: false, offline: state.conn !== 'online', parts: player.parts,
    needs: sum.needs.length ? `Needs in battle: ${needsLine(sum.needs, structureName)}` : 'Needs in battle: nothing', first, marked: sum.marked,
    columns, places, mule: { name: unitName('salvage') }, side: sideOf(state, local, row, tiles), chosen,
  };
}

const put = (row, i, kind) => { const next = [...row]; next[i] = kind; return next; };

/**
 * What a tap does. `what`: {unit: kind} | {info: kind} | {place: n} | {button: 'remove' | 'details' | 'cancel'} | {outside: true}.
 * Returns null (nothing happens), or {local, loadout?, open?: {route, params}, say?}. `local` replaces the screen's; `loadout`: the new row
 * of six, to save at once. A server screen without a connection says why (`say`).
 */
export function tap(state, local, what, table = unitTable()) {
  const v = view(state, local, table);
  if (v.empty) return null;
  const { player } = state;
  const row = rowOf(player);
  const cat = catalogOf(state.catalog);
  const chosen = chosenOf(row, local);
  const save = (next, picked) => {
    if (state.conn !== 'online') return { say: state.conn === 'maintenance' ? 'maintenance' : 'offline' };
    const after = freeFrom(next, picked ?? 0); // the choice jumps to the next free place, after this one; none left: nothing chosen
    return { loadout: next, local: { chosen: after, pending: null } };
  };
  const detail = (kind) => ({ open: { route: 'unit', params: { kind } } });

  if (what.info) return detail(what.info);
  if (what.outside) return local.pending ? { local: { ...local, pending: null } } : null;

  if (what.button) {
    if (what.button === 'cancel') return local.pending ? { local: { ...local, pending: null } } : null;
    if (what.button === 'details') return chosen && row[chosen - 1] ? detail(row[chosen - 1]) : null;
    if (what.button === 'remove') {
      if (!chosen || !row[chosen - 1] || count(row) <= 1) return null;
      const r = save(put(row, chosen - 1, null));
      return r.say ? r : { ...r, local: { chosen, pending: null } }; // the place stays chosen, now free
    }
    return null;
  }

  if (what.place) {
    const i = what.place - 1;
    if (!(i >= 0 && i < PLACES)) return null;
    if (local.pending) return save(put(row, i, local.pending), i + 1); // J04m: the unit goes in, the one in it goes back to the list
    if (chosen === what.place) return { local: { chosen: null, pending: null } }; // a second tap lets go
    return { local: { chosen: what.place, pending: null } };
  }

  if (what.unit) {
    const t = v.columns.flatMap((c) => c.tiles).find((u) => u.kind === what.unit);
    if (!t) return null;
    if (t.status === 'buy' || t.status === 'locked' || t.status === 'soon') return detail(t.kind); // any tap
    if (t.status === 'placed') {
      const mine = row.indexOf(t.kind);
      if (local.pending) return { local: { chosen: mine + 1, pending: null } };
      if (chosen && row[chosen - 1] && chosen - 1 !== mine) { // a filled place is chosen: the two swap
        const next = [...row]; next[chosen - 1] = t.kind; next[mine] = row[chosen - 1];
        return save(next, chosen);
      }
      return { local: { chosen: chosen === mine + 1 ? null : mine + 1, pending: null } }; // a tap on it chooses its place; again lets go
    }
    // owned and at home
    if (local.pending === t.kind) return { local: { ...local, pending: null } }; // the Beetle again stops it
    if (local.pending) return { local: { ...local, pending: t.kind } };
    const target = chosen ?? freeFrom(row);
    if (!target) return { local: { chosen: null, pending: t.kind } }; // full: choose a place (J04m)
    return save(put(row, target - 1, t.kind), target);
  }
  return null;
}
