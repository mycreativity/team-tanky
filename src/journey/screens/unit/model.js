// The unit page (J04e to J04l, S3; #277, #427), without DOM: a unit on the lift with its numbers, its field advice and, when the player does
// not have it, one plate. view(state, local, table) says what is drawn; tap(state, local, what, table) says what a tap does. The screen
// draws and calls.
//
//   local   {kind, tab: 'numbers' | 'field'}: the unit shown and the tab
//   table   the loadout's unit table (screens/loadout/model.js unitTable): the kinds of src/sim/kinds.js, or made-up ones in debug states
//
// The numbers are worked out from RULES each time a view is made, so a changed rule shows without another change: five values as bars
// against the best unit (the range against the best direct range: the Scorpion's rockets are not direct fire), the building, the price
// and the build time in the battle. Whether a unit is owned, in the loadout, for sale or locked is the loadout's own rule (tileOf), so the
// tile and the page never disagree.

import { KINDS, isBeam, isStrike } from '../../../sim/kinds.js';
import { RULES, stripLength } from '../../../sim/rules.js';
import { GROUND_SPEED } from '../../../world/level.js';
import { structureName, unitName } from '../../../ui/names.js';
import { unitTable, catalogOf, tileOf, rowOf, LEVEL_NAMES, LEVEL_BARS } from '../loadout/model.js';
import { adviceOf, figure } from '../../data/advice.js';
import { RANKS, rankInfo } from '../../data/ranks.js';
import { battlesFor } from '../../data/progress.js';
import { grouped } from '../../ui/dom.js';

export const TABS = Object.freeze([{ id: 'numbers', label: 'Numbers' }, { id: 'field', label: 'In the field' }]);
export const FIELD = Object.freeze([{ id: 'how', title: 'How to use it' }, { id: 'good', title: 'Good with' }, { id: 'watch', title: 'Watch out' }]);
export const ROWS = Object.freeze(['health', 'damage', 'range', 'speed', 'sight']);
export const ROW_NAMES = Object.freeze({ health: 'Health', damage: 'Damage', range: 'Range', speed: 'Speed', sight: 'Sight' });
const KMH = 3.6;
const VOLLEY_S = 10; // a reload this long: the damage is told per volley ("120 / 20 s"), a per-second figure would mean nothing
export const SAY = Object.freeze({
  offline: 'No connection. This needs the server.', maintenance: 'Back in a moment. We are working on the game.',
  parts: 'Not enough parts yet.', locked: (rank, what = 'unit') => `This ${what} opens at ${rankInfo(rank).name}.`,
  failed: 'The purchase did not go through. Nothing was paid.', unsure: 'Not sure it went through. Check your parts.',
});

const kilo = (n) => `${Math.round(n / 1000)}K`;
const has = (rules, k) => !!rules[k] && Number.isFinite(rules[k].hp);

/** The kinds the bars are measured against: every unit with a level and rules. */
const pool = (rules, kinds) => Object.keys(kinds).filter((k) => kinds[k].level && has(rules, k));
const dps = (rules, k) => (isBeam(k) ? rules[k].damage : rules[k].reload > 0 ? (rules[k].damage * (rules[k].salvo ?? 1)) / rules[k].reload : 0);
const kmh = (rules, k) => GROUND_SPEED.grass * rules[k].speedFactor * KMH; // rules.js topSpeedOf, for the rules given

/**
 * A truck without a gun that sends drones, each spent when it hits: {damage, from, to, every}, null for every other kind. `every`: the least
 * seconds from one hit to the next, for the bar per second. The Condor (#375) loads, raises its rail and flies to its
 * furthest place; the Kestrel (#396) loads a full rack and flies it to its furthest target, shared over its drones.
 */
function droneOf(r) {
  if (r.bombDamage > 0) return { damage: r.bombDamage, from: r.reachMin, to: r.reachMax, every: r.loadTime + r.openTime + r.reachMax / r.flySpeed };
  if (r.strikeDamage > 0) return { damage: r.strikeDamage, from: 0, to: r.strikeRange, every: (r.loadTime + r.strikeRange / r.strikeSpeed) / r.drones };
  return null;
}

/** The rows of a strike (the Vulture, #437, J04t): no bars, there is no unit to measure it against. */
function strikeNumbers(r) {
  return [
    ['bombs', 'Bombs', `${r.bombs}`],
    ['damage', 'Damage', `${figure(r.damage)} a bomb, ${figure(r.blastRadius)} m round`],
    ['strip', 'Strip', `${figure(stripLength(r))} x ${figure(2 * r.blastRadius)} m, where you see`],
    ['arrives', 'Arrives', `after ${figure(r.leadTime)} s`],
    ['health', 'Health', `${r.hits} hits of a ${unitName('airdefence')}`],
  ].map(([id, name, value]) => ({ id, name, value, bar: null }));
}

/** The five numbers of `kind`: [{id, name, value, bar 0..1, null for a row without a bar}], null for a unit the rules do not have yet (a draft). */
export function numbersOf(kind, { rules = RULES, kinds = KINDS } = {}) {
  if (isStrike(kind)) return strikeNumbers(rules[kind]);
  if (!has(rules, kind) || !kinds[kind]?.level) return null; // a kind without a level has no page
  const all = pool(rules, kinds);
  const r = rules[kind];
  const best = (get) => Math.max(...all.map((k) => get(k)).filter(Number.isFinite), 0);
  const share = (v, max) => (max > 0 ? Math.min(1, Math.max(0, v / max)) : 0);
  const direct = best((k) => (kinds[k].manual ? 0 : rules[k].range));
  const salvo = r.salvo ?? 1;
  const damage = r.reload >= VOLLEY_S ? `${figure(r.damage * salvo)} / ${figure(r.reload)} s` : `${figure(dps(rules, kind))} /s`;
  const speed = kmh(rules, kind), sight = rules.vision?.[kind] ?? 0;
  const values = {
    health: [`${figure(r.hp)}`, share(r.hp, best((k) => rules[k].hp))],
    damage: [damage, share(dps(rules, kind), best((k) => dps(rules, k)))],
    range: [r.minRange ? `${figure(r.minRange)}\u2013${figure(r.range)} m` : `${figure(r.range)} m`, share(r.range, direct)],
    speed: [`${Math.round(speed)} km/h`, share(speed, best((k) => kmh(rules, k)))],
    sight: [`${figure(sight)} m`, share(sight, best((k) => rules.vision?.[k] ?? 0))],
  };
  if (kinds[kind].antiAir) { // the Mantis (#246): no damage on the ground; its range is the circle it guards in the air
    values.damage = ['none on the ground', 0];
    values.range = [`${figure(r.radius)} m, in the air`, share(r.radius, direct)];
  }
  if (kinds[kind].radar) { // the Owl (#390): no damage at all; its range is what its radar finds
    values.damage = ['none', 0];
    values.range = [`${figure(r.radius)} m, by radar`, share(r.radius, direct)];
  }
  const drone = droneOf(r);
  if (drone) {
    values.damage = [`${figure(drone.damage)} a drone`, share(drone.damage / drone.every, best((k) => dps(rules, k)))];
    values.range = [drone.from ? `${figure(drone.from)}\u2013${figure(drone.to)} m` : `${figure(drone.to)} m`, share(drone.to, direct)];
  }
  return ROWS.map((id) => ({ id, name: ROW_NAMES[id], value: values[id][0], bar: Math.round(values[id][1] * 1000) / 1000 }));
}

/** "Tracked extension · 250K · 15 s": the building that makes it (#295), the price and the build time in the battle. */
export function buildingLine(unit, { rules = RULES, kinds = KINDS } = {}) {
  if (isStrike(unit.kind)) return 'No building, no money: fill its meter';
  const k = kinds[unit.kind] ?? { buyAt: unit.buyAt };
  const cost = rules.cost?.[unit.kind] ?? unit.cost, time = rules.buildTime?.[unit.kind];
  const where = k.buyAt ? structureName(k.buyAt) : null;
  return [where, Number.isFinite(cost) ? kilo(cost) : null, Number.isFinite(time) ? `${figure(time)} s` : null].filter(Boolean).join(' \u00b7 ');
}

/** The one plate: {mode, label, tone, off, busy, lock}, null for a unit the player has. `off`: grey, a tap says why or clicks. A camo for sale has the same (look/model.js). */
export function buttonOf(state, tile) {
  if (tile.status === 'placed' || tile.status === 'own') return null; // into and out of the loadout is the loadout's (#427)
  const offline = state.conn !== 'online';
  const busy = state.busy === `buy:${tile.kind}`;
  if (tile.status === 'soon') return { mode: 'locked', label: tile.soon, tone: 'steel', lock: true, soon: true }; // the Rhino until #249: nothing to do
  if (tile.status === 'locked') return { mode: 'locked', label: `Opens at ${tile.points ? `${grouped(tile.points)} RP` : rankInfo(tile.rank).name}`, tone: 'steel', lock: true, rank: tile.rank };
  const short = Math.max(0, tile.price - state.player.parts);
  const label = `Buy \u00b7 ${grouped(tile.price)}`;
  return short > 0 ? { mode: 'short', label, tone: 'steel', off: true, short } : { mode: 'buy', label, tone: 'yellow', off: offline || busy, busy };
}

/** "360 short" and "about 4 battles" apart: the unit page joins them with a colon, the hub's pill after the unit's name (#342). */
const shortParts = (missing, lastParts) => { const n = battlesFor(missing, lastParts); return { parts: `${grouped(missing)} short`, battles: n ? `about ${n} ${n === 1 ? 'battle' : 'battles'}` : null }; };

/** "360 short: about 4 battles." from the parts of the last five battles; without battles only what is missing. */
export function shortLine(missing, lastParts) {
  const s = shortParts(missing, lastParts);
  return s.battles ? `${s.parts}: ${s.battles}.` : `${s.parts}.`;
}

/**
 * The hub's and the rewards' pill (#342): "Heron: 600 short, about 7 battles" for the cheapest unit that is for sale (not owned, not locked
 * by rank) and out of reach; null when there is none or the player can pay it.
 */
export function shortOffer(state, table = unitTable()) {
  const { player } = state;
  if (!player) return null;
  const cat = catalogOf(state.catalog), row = rowOf(player);
  const sale = table.map((u) => tileOf(u, player, cat, row)).filter((t) => t?.status === 'buy');
  if (!sale.length) return null;
  const cheapest = sale.reduce((a, b) => (b.price < a.price ? b : a));
  const missing = cheapest.price - player.parts;
  if (missing <= 0) return null;
  const s = shortParts(missing, player.lastParts);
  return { kind: cheapest.kind, name: cheapest.name, missing, text: `${cheapest.name}: ${s.parts}${s.battles ? `, ${s.battles}` : ''}` };
}

/** Everything the page draws. */
export function view(state, local, table = unitTable(), { rules = RULES, kinds = KINDS } = {}) {
  const { player } = state;
  if (!player) return { empty: true };
  const unit = table.find((x) => x.kind === local.kind);
  if (!unit) return { empty: true };
  const tile = tileOf(unit, player, catalogOf(state.catalog), rowOf(player)) ?? { kind: unit.kind, status: 'locked', rank: RANKS.length }; // a unit that is neither given nor sold: nothing to buy
  const words = adviceOf(unit.kind, { rules, kinds }) ?? {};
  const button = buttonOf(state, tile);
  return {
    empty: false, kind: unit.kind, tab: local.tab === 'field' ? 'field' : 'numbers',
    name: unit.name, level: LEVEL_NAMES[unit.level] ?? '', bars: LEVEL_BARS[unit.level] ?? 0, role: unit.role, draft: words.draft ?? null,
    placed: tile.status === 'placed', status: tile.status,
    numbers: numbersOf(unit.kind, { rules, kinds }), plus: words.plus ?? null, minus: words.minus ?? null, building: buildingLine(unit, { rules, kinds }),
    field: FIELD.map((f) => ({ ...f, text: words[f.id] ?? null })).filter((f) => f.text),
    button, short: button?.mode === 'short' ? shortLine(button.short, player.lastParts) : null,
    offline: state.conn !== 'online',
  };
}

/**
 * What a tap does. `what`: {tab: id} | {button: 'main'} | {buy: 'yes'} (the question's answer).
 * Returns null (nothing happens) or {local?, ask?: route, buy?: kind, say?, click?: 'dull'}:
 *   ask   open the question before buying (J04k)
 *   buy   buy it now (actions.buy; a second one while it runs sends nothing: the store's `busy`)
 */
export function tap(state, local, what, table = unitTable()) {
  const v = view(state, local, table);
  if (v.empty) return null;
  if (what.tab) return what.tab === v.tab || !TABS.some((t) => t.id === what.tab) ? null : { local: { ...local, tab: what.tab } };
  const did = v.button && press(state, v.button, what);
  return did ? { ...did, ...(did.buy && { buy: v.kind }) } : null;
}

/** What a tap on the plate `b` (buttonOf) or the question's answer does: as tap, `buy` true. */
export function press(state, b, what) {
  const offline = state.conn !== 'online', server = state.conn === 'maintenance' ? 'maintenance' : 'offline';
  if (what.button === 'main') {
    if (b.mode === 'locked') return null; // a plate, not a button
    if (b.mode === 'short') return { click: 'dull' }; // the button does nothing but a dull click (J04l)
    if (b.busy) return null;
    if (offline) return { click: 'dull', say: server };
    return { ask: 'unit_buy' };
  }
  if (what.buy === 'yes') {
    if (b.mode !== 'buy' || b.busy) return null; // bought in the meantime, or already on its way: once
    return offline ? { say: server } : { buy: true };
  }
  return null;
}

/** What the question before buying says (J04k): {title, text, price, left}, null when the unit cannot be bought now. */
export function question(state, kind, table = unitTable()) {
  const v = view(state, { kind }, table);
  if (v.empty || v.button?.mode !== 'buy') return null;
  const price = catalogOf(state.catalog).price(kind) ?? 0;
  const left = state.player.parts - price;
  return { title: `Buy the ${v.name}?`, text: `${grouped(price)} parts. You keep ${grouped(left)}. The ${v.name} is yours for good; it is not in your loadout yet.`, price, left, label: `Buy \u00b7 ${grouped(price)}` };
}

/**
 * What the page does after an answer to unit.buy (or look.buy, `what` 'camo'): null when nothing went wrong, else {say, resync}. Only a refusal the server sent says
 * "Nothing was paid"; no answer in time, or a connection that dropped while it was asked, may have bought it: `resync` asks player.get.
 * (Before asking, the page itself stops a purchase without a connection, so an 'offline' answer is one that dropped on the way.)
 */
export function afterBuy(answer, what = 'unit') {
  if (answer.ok || answer.error === 'owned' || answer.error === 'busy') return null; // owned: the first of two asks bought it
  if (answer.error === 'timeout' || answer.error === 'offline') return { say: SAY.unsure, resync: true };
  if (answer.error === 'parts') return { say: SAY.parts };
  if (answer.error === 'locked') return { say: SAY.locked(answer.rank ?? RANKS.length, what) };
  if (answer.error === 'maintenance') return { say: SAY.maintenance };
  return { say: SAY.failed };
}
