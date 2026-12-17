// HQs for tests: the game starts without one, most rules need one standing.
import { STRUCTURES, addStructure, damageStructure, footprint, frontDir, hqOf, orderPlace as placeStep, placeTerms, rise, structureMaxHp } from '../../src/sim/structures.js';
import { baseOf, createMatch, stepMatch } from '../../src/sim/match.js';
import { createTank } from '../../src/sim/drive.js';
import { nextSerial } from '../../src/sim/unit_numbers.js';
import { gapOf, joinCable, startCable, updatePower } from '../../src/sim/power.js';
import { RULES } from '../../src/sim/rules.js';

// Most tests are not about power: with this helper an HQ feeds all a test gives. tests/power.test.js sets the real number back.
export const REAL_HQ_POWER = RULES.power.hq;
RULES.power.hq = 100;

export { hqOf };

/** Joins building `s` to the nearest other building of its side with a straight cable, if there is one; tells no event. */
export function link(match, s) {
  const near = match.structures.filter((o) => o !== s && o.side === s.side && !o.ruin).sort((a, b) => gapOf(a, s) - gapOf(b, s) || a.id - b.id)[0];
  if (near) {
    const from = match.events.length;
    joinCable(match, startCable(match, s.side, near.id, [{ x: near.x, z: near.z }, { x: s.x, z: s.z }]), s.id);
    match.events.length = from;
  }
  updatePower(match);
  return s;
}

/**
 * A finished building of `kind` for `side` with its centre at (x, z) (snapped), front `dir` (default: towards the enemy's start).
 * It is joined by cable to the side's nearest other one (link). No placing rule is checked and nothing is paid; its 'placed' event and its count in the statistics are dropped.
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

/** createMatch without the Mules of the start, both sides with a finished HQ `back` metres behind the start point (giveHq; hqs: false: none). The other start units keep ids from 1. */
export function hqMatch(level, nav, { hqs = true, back, ...opts } = {}) {
  const match = createMatch(level, nav, opts);
  match.tanks = match.tanks.filter((t) => t.kind !== 'salvage');
  match.serials = [0, 0];
  match.tanks.forEach((t, i) => { t.id = i + 1; t.serial = nextSerial(match, t.side); });
  match.nextId = match.tanks.length + 1;
  if (hqs && STRUCTURES.hq) for (const side of [0, 1]) giveHq(match, side, { back });
  return match;
}

/** One match step in which every unfinished building rises as if a Mule worked on it, for tests that are not about the Mules. */
export function stepRising(match) {
  for (const s of match.structures) if (!s.ruin && s.built < 1 && s.builder === null) rise(match, s);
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

/** A Mule for `side`, standing 12 m ahead of its start point (or at (x, z)); returns it. */
export function giveMule(match, side, at = null) {
  const b = baseOf(match.level, side), h = frontDir(match.level, side) * Math.PI / 2;
  const t = createTank({ id: match.nextId++, side, kind: 'salvage', x: at?.x ?? b.x + 12 * Math.cos(h), z: at?.z ?? b.z + 12 * Math.sin(h), heading: h });
  match.tanks.push(t);
  return t;
}

/** A building placed and paid at once, without a Mule: structures.js orderPlace (the step at the end of a Mule's way) on the terms of now; its result. */
export function orderPlace(match, side, kind, x, z, dir = 0) {
  const terms = Object.hasOwn(STRUCTURES, kind) ? placeTerms(match, side, kind) : null;
  const r = placeStep(match, side, kind, x, z, dir, terms);
  if (r.ok) match.money[side] -= terms.cost;
  return r;
}
