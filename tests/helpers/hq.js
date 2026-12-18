// HQs for tests. A duel places both HQs on the base sites itself (match.js placeStartHq, issue #294); hqMatch keeps the
// older tests' geometry: a finished HQ `back` metres behind the start point, so the start units stand clear of it.
import { STRUCTURES, addStructure, damageStructure, footprint, frontDir, hqOf, orderBuild, structureMaxHp } from '../../src/sim/structures.js';
import { baseOf, createMatch, stepMatch } from '../../src/sim/match.js';
import { nextSerial } from '../../src/sim/unit_numbers.js';
import { updatePower } from '../../src/sim/power.js';
import { RULES } from '../../src/sim/rules.js';

// Most tests are not about power: with this helper an HQ feeds all a test gives. tests/power.test.js sets the real number back.
export const REAL_HQ_POWER = RULES.power.hq;
RULES.power.hq = 100;

export { hqOf };

/** Works the power out again with building `s` in it (power is a sum per side since #294: no cable to lay); returns `s`. */
export function link(match, s) {
  updatePower(match);
  return s;
}

/**
 * A finished building of `kind` for `side` with its centre at (x, z) (snapped), front `dir` (default: towards the enemy's start).
 * No placing rule is checked and nothing is paid; its 'placed' event and its count in the statistics are dropped.
 */
export function giveBuilding(match, side, kind, x, z, dir = frontDir(match.level, side)) {
  const from = match.events.length, builtBy = { ...match.stats[side].builtBy };
  const s = addStructure(match, side, kind, footprint(match.level, kind, x, z, dir), { cost: 0, buildTime: 1 });
  s.built = 1; s.hp = structureMaxHp(s);
  match.events.length = from;
  match.stats[side].builtBy = builtBy;
  return link(match, s);
}

/** A finished HQ for `side` `back` metres behind its start point, as the old base buildings stood; returns it. */
export function giveHq(match, side, { back = 16, dir = frontDir(match.level, side) } = {}) {
  const base = baseOf(match.level, side), h = dir * Math.PI / 2;
  return giveBuilding(match, side, 'hq', base.x - Math.cos(h) * back, base.z - Math.sin(h) * back, dir);
}

/** createMatch without its own start HQs, both sides with a finished HQ `back` metres behind the start point (giveHq; hqs: false: none). The start units keep ids from 1. */
export function hqMatch(level, nav, { hqs = true, back, ...opts } = {}) {
  const match = createMatch(level, nav, { ...opts, startHq: false });
  match.serials = [0, 0];
  match.tanks.forEach((t, i) => { t.id = i + 1; t.serial = nextSerial(match, t.side); });
  match.nextId = match.tanks.length + 1;
  if (hqs && STRUCTURES.hq) for (const side of [0, 1]) giveHq(match, side, { back });
  return match;
}

/** One match step (every unfinished building rises by itself since #294; the name stays for the older tests). */
export function stepRising(match) {
  stepMatch(match);
}

/** The HQ of `side` falls (its whole health as damage, by unit `by`); returns the ruin. */
export function killHq(match, side, by = null) {
  const hq = hqOf(match, side);
  damageStructure(match, hq, hq.hp, by);
  return hq;
}

/** Both sides' HQs, [side 0's, side 1's]. */
export const hqsOf = (match) => [hqOf(match, 0), hqOf(match, 1)];

/** The point `ahead` metres before the centre of building `b`, `across` metres to its right (its local frame: u, v). */
export function beside(b, ahead, across = 0) {
  const c = Math.cos(b.heading), s = Math.sin(b.heading);
  return { x: b.x + c * ahead - s * across, z: b.z + s * ahead + c * across };
}

/** A building ordered, placed and paid at once: structures.js orderBuild; its result. */
export const orderPlace = (match, side, kind, x, z, dir = 0) => orderBuild(match, side, kind, x, z, dir);
