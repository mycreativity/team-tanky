// The unit page (J04e to J04i, S3; #277, #427, #487), without DOM: a unit on the lift with its numbers, its field advice and one plate: PUT IN LOADOUT, or
// where it unlocks. view(state, local, table) says what is drawn; tap(state, local, what, table) says what a tap does. The screen
// draws and calls.
//
//   local   {kind, tab: 'numbers' | 'field'}: the unit shown and the tab
//   table   the loadout's unit table (screens/loadout/model.js unitTable): the kinds of src/sim/kinds.js, or made-up ones in debug states
//
// The numbers are worked out from RULES each time a view is made, so a changed rule shows without another change: five values as bars
// against the best unit (the range against the best direct range: the Scorpion's rockets are not direct fire), the building, the price
// and the build time in the battle. Whether a unit is owned, in the loadout or locked is the loadout's own rule (tileOf), so the
// tile and the page never disagree.

import { KINDS, isBeam, isStrike } from '../../../sim/kinds.js';
import { RULES, stripLength } from '../../../sim/rules.js';
import { GROUND_SPEED } from '../../../world/level.js';
import { structureName, unitName } from '../../../ui/names.js';
import { unitTable, catalogOf, tileOf, rowOf, LEVEL_NAMES, LEVEL_BARS } from '../loadout/model.js';
import { adviceOf, figure } from '../../data/advice.js';
import { RANKS, rankInfo } from '../../data/ranks.js';
import { grouped } from '../../ui/dom.js';
import { OLD_WORDS, whyNot } from '../../switches.js';

export const TABS = Object.freeze([{ id: 'numbers', label: 'Numbers' }, { id: 'field', label: 'In the field' }]);
export const FIELD = Object.freeze([{ id: 'how', title: 'How to use it' }, { id: 'good', title: 'Good with' }, { id: 'watch', title: 'Watch out' }]);
export const ROWS = Object.freeze(['health', 'damage', 'range', 'speed', 'sight']);
export const ROW_NAMES = Object.freeze({ health: 'Health', damage: 'Damage', range: 'Range', speed: 'Speed', sight: 'Sight' });
const KMH = 3.6;
const VOLLEY_S = 10; // a reload this long: the damage is told per volley ("120 / 20 s"), a per-second figure would mean nothing
export const SAY = Object.freeze({
  offline: 'No connection. This needs the server.', maintenance: 'Back in a moment. We are working on the game.', old: OLD_WORDS,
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

/**
 * The one plate (#487): PUT IN LOADOUT for a unit that is the player's and not in the loadout, where it unlocks for one that is not; null for a unit in the loadout.
 * {mode: 'put' | 'locked', label, tone, off, lock}. `off`: grey, a tap says why.
 */
export function buttonOf(state, tile) {
  if (tile.status === 'placed') return null; // out of the loadout is the loadout's (#427)
  if (tile.status === 'own') return { mode: 'put', label: 'Put in loadout', tone: 'yellow', off: state.conn !== 'online' };
  return { mode: 'locked', label: `Unlocks at ${tile.points ? `${grouped(tile.points)} RP` : rankInfo(tile.rank).name}`, tone: 'steel', lock: true, rank: tile.rank };
}

/** Everything the page draws. */
export function view(state, local, table = unitTable(), { rules = RULES, kinds = KINDS } = {}) {
  const { player } = state;
  if (!player) return { empty: true };
  const unit = table.find((x) => x.kind === local.kind);
  if (!unit) return { empty: true };
  const tile = tileOf(unit, player, catalogOf(state.catalog), rowOf(player)) ?? { kind: unit.kind, status: 'locked', rank: RANKS.length }; // a unit that nothing gives
  const words = adviceOf(unit.kind, { rules, kinds }) ?? {};
  const button = buttonOf(state, tile);
  return {
    empty: false, kind: unit.kind, tab: local.tab === 'field' ? 'field' : 'numbers',
    name: unit.name, level: LEVEL_NAMES[unit.level] ?? '', bars: LEVEL_BARS[unit.level] ?? 0, role: unit.role, draft: words.draft ?? null,
    placed: tile.status === 'placed', status: tile.status,
    numbers: numbersOf(unit.kind, { rules, kinds }), plus: words.plus ?? null, minus: words.minus ?? null, building: buildingLine(unit, { rules, kinds }),
    field: FIELD.map((f) => ({ ...f, text: words[f.id] ?? null })).filter((f) => f.text),
    button,
    offline: state.conn !== 'online',
  };
}

/** What a tap does. `what`: {tab: id} | {button: 'main'}. Null (nothing happens) or {local?, put?: kind, say?}. */
export function tap(state, local, what, table = unitTable()) {
  const v = view(state, local, table);
  if (v.empty) return null;
  if (what.tab) return what.tab === v.tab || !TABS.some((t) => t.id === what.tab) ? null : { local: { ...local, tab: what.tab } };
  if (what.button !== 'main' || v.button?.mode !== 'put') return null; // where it unlocks is a plate, not a button
  return v.button.off ? { say: whyNot(state.conn) } : { put: v.kind };
}
