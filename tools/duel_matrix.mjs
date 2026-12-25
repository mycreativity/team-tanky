#!/usr/bin/env node
// The equal-money duel matrix (issue #170, part of #159; wiki Research-2026-12-12-unit-balance, "Results (#170)"): every pair of fighting kinds
// fights in the real sim (createMatch, stepMatch, orderAttack) as two groups bought with the same money, with no bot strategy. Each unit that has
// no live target is ordered onto the nearest enemy (tools/balance.mjs fight does the same). A fight ends when a side has no unit left, or after
// MAX_TIME (a draw).
//
//   node tools/duel_matrix.mjs [seeds] [--budget 900000] [--arenas fixture,valley_01] [--kinds light,heavy,...] [--json <file>]
//   node tools/duel_matrix.mjs --badger [seeds] [--badgers 4] [--arenas fixture] [--kinds buggy,mortar,lynx,light]
//                                 the Badger trial (#345, badgerTrial): powered Badgers against the same money of one kind
//   node tools/duel_matrix.mjs --siege [seeds] [--arenas fixture,valley_01,valley_02]
//                                 the siege trial (#345, siegeTrial): Herons (with a Hare) and Rhinos against four Badgers, Herons against a holding Bison line
//
// Seeds default 10 (30 for the wiki's final table). The budget buys as many units of a kind as fit (at most one unit's price is left over:
// 900K is 9 Jackals, 4 Bisons at 220K, 15 Hares, 11 Beetles, 10 Lynxes, 4 Herons, 3 Rhinos, 7 Vipers); a pair where that leaves a side more
// than PAIR_SLACK unspent (the Heron's 100K) fights for an amount near it that both prices fit (pairBudget, #345). The unit caps of a match (RULES.unitCap,
// KINDS max) do not apply: this measures what the money buys, not what a player may field at once.
//
// Arenas: the open fixture (tools/level_fixture.js: flat grass, no trees), the groups on its centre line; and each level of ARENA_LEVELS on the
// drivable route between its two bases (navpath.js findNavPath, the Jackal's profile), at 35, 50 or 65 % of the route's length (by seed), the two
// groups GAP_M apart along the route's direction there (beyond every direct-fire range), trees, hills and water included. A group stands in
// rows of at most ROW units across the axis, facing the enemy; every unit up to JITTER m off its spot (seeded) and moved to the nearest drivable
// cell of the route's region. The sides swap ends on odd seeds (and the first in match.tanks, who fires first in a step, swaps too).
//
// The table: a cell is the row kind's win % against the column kind; W when it wins by at least MARGIN points more than it loses, L when it loses
// by that much, = between. The checks (`checks`) are the goal of #170: no kind beats every other kind; every kind beats at least one (but OPEN_LOSERS); the Lynx
// loses to the Bison and to the Jackal; armour matters (an MG does at most a quarter to heavy armour). They run on the whole matrix and again on
// CORE alone (the five kinds of the proposal), so the loop compares with the wiki's tables before the newer kinds came.
// The Heron, the Rhino and the Viper are in the matrix too. #345 turned the Heron's and the Rhino's spec lines (wiki Spec-2026-12-17-heron-and-rhino-design)
// into checks (`roleChecks`, every arena): the Heron wins at most half of its fights against any kind, the Rhino loses to Hares, Jackals, Lynxes and
// Bisons; and on the fixture every kind of FIGHTERS beats at least two (`twoWins`). The Heron and the Rhino (OPEN_LOSERS) are exempt from #170's
// "beats at least one" (see OPEN_LOSERS); the Heron-Rhino pair is left out of the Heron's check (HERON_EXEMPT_PAIRS). The Viper's goal is still a note (`roleNotes`). Equal money: `pairBudget` (#345).
// The Scorpion, the Mantis and the Kestrel do not duel (their trials: tools/balance.mjs). The Badger and siege trials: `badgerTrial`, `siegeTrial` (#345).

import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadLevelFromDisk } from '../server/level_fs.js';
import { buildNavGrid, nearestDrivable, regionAt } from '../src/world/navgrid.js';
import { findNavPath } from '../src/sim/navpath.js';
import { createTank } from '../src/sim/drive.js';
import { baseOf, createMatch, drainEvents, stepMatch } from '../src/sim/match.js';
import { orderAttack } from '../src/sim/combat.js';
import { addStructure, footprint, structureMaxHp } from '../src/sim/structures.js';
import { updatePower } from '../src/sim/power.js';
import { RULES } from '../src/sim/rules.js';
import { mulberry32 } from '../src/sim/rng.js';
import { fixtureLevel } from './level_fixture.js';
import { GAP } from './balance.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const MAX_TIME = 240; // seconds before a fight counts as a draw
const JITTER = 2; // metres a unit stands off its spot at most
const GAP_M = 80; // metres between the two groups
const ROW = 5; // units across in a row at most
const MARGIN = 10; // win-share points for W / L
const SPACING = GAP; // metres between neighbours in a row (tools/balance.mjs)
export const KINDS_IN = ['light', 'heavy', 'buggy', 'mortar', 'lynx', 'howitzer', 'breaker', 'atgm', 'laser', 'raider', 'picket'];
export const CORE = ['light', 'heavy', 'buggy', 'mortar', 'lynx'];
export const NAME = { light: 'Jackal', heavy: 'Bison', buggy: 'Hare', mortar: 'Beetle', lynx: 'Lynx', howitzer: 'Heron', breaker: 'Rhino', atgm: 'Viper', laser: 'Gecko', raider: 'Fox', picket: 'Armadillo', superheavy: 'Bear' };
export const ARENA_LEVELS = ['valley_01', 'valley_02', 'valley_03', 'valley_04', 'valley_05', 'island_01', 'island_02', 'island_03'];

/** How many units of `kind` `budget` buys. */
export const countFor = (kind, budget) => Math.max(1, Math.floor(budget / RULES.cost[kind]));
/** The money `budget` leaves over when it buys whole units of `kind`. */
export const leftOver = (kind, budget) => budget - countFor(kind, budget) * RULES.cost[kind];

/**
 * The money both sides of a pair get (#345): `budget` when it leaves neither side more than PAIR_SLACK of it unspent; else the amount
 * nearest `budget` (10K steps, from 8/9 to 4/3 of it; the lower one when two are as near) that leaves neither side more than PAIR_SLACK.
 * At 900K only the Heron's pairs move (4 Herons leave 100K; the 7 Vipers' 60K stays within the slack): against the Jackal, the Hare, the
 * Beetle, the Lynx and the Viper 860K (4 Herons, 800K spent on both sides but for the Hare's 840K and the Viper's 840K), the Rhino 1.2M
 * (6 Herons against 4 Rhinos). The Bison's pair keeps 900K (no amount in the window fits both: 4 Herons, 800K, against 4 Bisons, 880K),
 * and so does every pair without the Heron, so #170's cells do not change.
 * Falls back to `budget` when no amount in the window fits.
 */
export const PAIR_SLACK = 0.07;
export function pairBudget(a, b, budget = 900000) {
  const fits = (m) => Math.max(leftOver(a, m), leftOver(b, m)) <= PAIR_SLACK * budget;
  if (fits(budget)) return budget;
  for (let step = 10000; step <= budget / 3; step += 10000) {
    if (budget - step >= (budget * 8) / 9 && fits(budget - step)) return budget - step;
    if (fits(budget + step)) return budget + step;
  }
  return budget;
}

/** The open fixture as an arena: the groups on its centre line round (240, 141), along x. */
export function fixtureArena() {
  return { name: 'fixture', level: fixtureLevel(), spots: [{ x: 240, z: 141, dx: 1, dz: 0 }] };
}

/** A level as an arena: three spots on the route between its bases (35, 50, 65 %), each with the route's direction there. Null when it has no route. */
export async function levelArena(name) {
  const level = await loadLevelFromDisk(ROOT, name), nav = buildNavGrid(level);
  const a = baseOf(level, 0), b = baseOf(level, 1);
  const route = findNavPath(nav, a, b);
  if (!route) return null;
  const pts = route.points, cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z));
  const at = (s) => { // the point s metres along, and the direction over 20 m round it
    const p = (d) => {
      d = Math.min(cum.at(-1), Math.max(0, d));
      let i = 1;
      while (i < pts.length - 1 && cum[i] < d) i++;
      const f = (d - cum[i - 1]) / Math.max(1e-9, cum[i] - cum[i - 1]);
      return { x: pts[i - 1].x + (pts[i].x - pts[i - 1].x) * f, z: pts[i - 1].z + (pts[i].z - pts[i - 1].z) * f };
    };
    const c = p(s), u = p(s - 10), v = p(s + 10), l = Math.hypot(v.x - u.x, v.z - u.z) || 1;
    return { x: c.x, z: c.z, dx: (v.x - u.x) / l, dz: (v.z - u.z) / l };
  };
  const region = regionAt(nav, a.x, a.z);
  return { name, level, region, length: cum.at(-1), spots: [0.35, 0.5, 0.65].map((f) => at(f * cum.at(-1))) };
}

/** The arenas by name ('fixture' or a level); a level without a route is left out (with a note on stderr). */
export async function arenasFor(names) {
  const out = [];
  for (const n of names) {
    if (n === 'fixture') { out.push(fixtureArena()); continue; }
    const a = await levelArena(n);
    if (a) out.push(a); else console.error(`(${n}: no drivable route between its bases, left out)`);
  }
  return out;
}

/**
 * One seeded fight on `arena`: `kinds[0]` bought with the pair's money (pairBudget of `budget`) for side 0 against `kinds[1]` for side 1.
 * Returns {winner: 0 | 1 | null, time, left: [units alive 0, 1]}.
 */
export function duel(arena, kinds, seed, budget = 900000) {
  budget = pairBudget(kinds[0], kinds[1], budget);
  const nav = buildNavGrid(arena.level);
  const m = createMatch(arena.level, nav, { mode: 'sandbox', seed });
  const jitter = mulberry32(seed * 7919 + 17);
  const flip = seed % 2 === 1;
  const spot = arena.spots[seed % arena.spots.length];
  const region = arena.region ?? 0;
  m.tanks = [];
  for (const side of [0, 1]) {
    const kind = kinds[side], n = countFor(kind, budget), gap = SPACING[kind] ?? 9;
    const dir = (side === 0) !== flip ? -1 : 1; // side 0 behind the spot (against the route's direction) on even seeds
    const cx = spot.x + dir * spot.dx * GAP_M / 2, cz = spot.z + dir * spot.dz * GAP_M / 2;
    const heading = Math.atan2(-dir * spot.dz, -dir * spot.dx); // facing the other group (drive.js: a tank at heading h drives along (cos h, sin h))
    for (let i = 0; i < n; i++) {
      const row = Math.floor(i / ROW), inRow = Math.min(ROW, n - row * ROW), col = i % ROW;
      const across = (col - (inRow - 1) / 2) * gap, back = row * gap;
      let x = cx - spot.dz * across + dir * spot.dx * back + (jitter() * 2 - 1) * JITTER;
      let z = cz + spot.dx * across + dir * spot.dz * back + (jitter() * 2 - 1) * JITTER;
      const p = nearestDrivable(nav, x, z, 30, region);
      if (p) { x = p.x; z = p.z; }
      m.tanks.push(createTank({ id: m.nextId++, side, kind, x, z, heading }));
    }
  }
  if (flip) m.tanks.reverse();
  const live = (s) => m.tanks.filter((t) => t.side === s && t.hp > 0);
  while (live(0).length && live(1).length && m.time < MAX_TIME) {
    for (const t of m.tanks) {
      if (t.hp <= 0 || (t.target !== null && m.tanks.some((o) => o.id === t.target && o.hp > 0))) continue;
      let best = null, bd = Infinity;
      for (const o of m.tanks) {
        if (o.side === t.side || o.hp <= 0) continue;
        const d = Math.hypot(o.x - t.x, o.z - t.z);
        if (d < bd) { bd = d; best = o; }
      }
      if (best) orderAttack(m, t.side, [t.id], best.id);
    }
    stepMatch(m);
    drainEvents(m);
  }
  const left = [live(0).length, live(1).length];
  const winner = left[0] && !left[1] ? 0 : left[1] && !left[0] ? 1 : null;
  return { winner, time: m.time, left };
}

/** The matrix on `arena`: win[a][b] = a's win % against b over `seeds` (each pair fights once per seed, a as side 0). */
export function matrix(arena, kinds = KINDS_IN, seeds = 10, budget = 900000, onPair = null) {
  const win = Object.fromEntries(kinds.map((k) => [k, {}]));
  for (let i = 0; i < kinds.length; i++) for (let j = i + 1; j < kinds.length; j++) {
    const a = kinds[i], b = kinds[j];
    let wa = 0, wb = 0;
    for (let seed = 1; seed <= seeds; seed++) {
      const r = duel(arena, [a, b], seed, budget);
      if (r.winner === 0) wa++; else if (r.winner === 1) wb++;
    }
    win[a][b] = Math.round((100 * wa) / seeds);
    win[b][a] = Math.round((100 * wb) / seeds);
    onPair?.(a, b, win[a][b], win[b][a]);
  }
  return win;
}

/** The Plants that feed `n` turrets (#501: a Plant feeds two); they are part of what the turrets cost. */
const plantsFor = (n) => Math.ceil(n * RULES.power.use / RULES.power.plant);

/**
 * The Badger trial (#345): `badgers` powered Badgers (RULES.structure.gunTurret, a Plant far behind them so the power suffices) stand in a row
 * across the centre line of `arena`, finished, at full health; `kind` bought with the same money (badgers x the Badger's cost; whole units)
 * starts GAP_M metres away, knows where they stand (they count as seen) and is ordered onto the nearest live Badger, every unit without a
 * live target again each step. The attackers win when every Badger is a ruin, the Badgers when no attacker is left; a draw after MAX_TIME.
 * The point faces the other way on odd seeds. Returns {winner: 'attack' | 'badger' | null, time, badgersLeft, unitsLeft, n}.
 */
export function badgerTrial(arena, kind, seed, badgers = 4) {
  const nav = buildNavGrid(arena.level);
  const m = createMatch(arena.level, nav, { mode: 'sandbox', seed });
  const jitter = mulberry32(seed * 7919 + 29);
  const spot = arena.spots[seed % arena.spots.length], region = arena.region ?? 0;
  const dir = seed % 2 ? -1 : 1; // the Badgers stand on this side of the spot, along the route
  const quarter = (dx, dz) => (Math.abs(dx) >= Math.abs(dz) ? (dx >= 0 ? 0 : 2) : dz >= 0 ? 1 : 3); // footprint dir facing (dx, dz)
  const face = quarter(-dir * spot.dx, -dir * spot.dz);
  m.tanks = [];
  const place = (kindS, x, z) => {
    const p = nearestDrivable(nav, x, z, 30, region) ?? { x, z };
    const b = addStructure(m, 1, kindS, footprint(m.level, kindS, p.x, p.z, face), { cost: 0, buildTime: 1 });
    b.built = 1; b.hp = structureMaxHp(b); b.seen = [true, true];
    return b;
  };
  const bx = spot.x + dir * spot.dx * GAP_M / 2, bz = spot.z + dir * spot.dz * GAP_M / 2;
  const row = [];
  for (let i = 0; i < badgers; i++) {
    const across = (i - (badgers - 1) / 2) * 12;
    row.push(place('gunTurret', bx - spot.dz * across, bz + spot.dx * across));
  }
  for (let i = 0; i < plantsFor(badgers); i++) place('plant', bx + dir * spot.dx * (40 + 12 * i), bz + dir * spot.dz * (40 + 12 * i)); // power for all of them (#501: a Plant feeds two)
  updatePower(m);
  const n = countFor(kind, badgers * RULES.structure.gunTurret.cost + plantsFor(badgers) * RULES.structure.plant.cost), gap = SPACING[kind] ?? 9;
  const cx = spot.x - dir * spot.dx * GAP_M / 2, cz = spot.z - dir * spot.dz * GAP_M / 2, heading = Math.atan2(dir * spot.dz, dir * spot.dx);
  for (let i = 0; i < n; i++) {
    const r = Math.floor(i / ROW), inRow = Math.min(ROW, n - r * ROW), col = i % ROW;
    const across = (col - (inRow - 1) / 2) * gap, back = r * gap;
    let x = cx - spot.dz * across - dir * spot.dx * back + (jitter() * 2 - 1) * JITTER;
    let z = cz + spot.dx * across - dir * spot.dz * back + (jitter() * 2 - 1) * JITTER;
    const p = nearestDrivable(nav, x, z, 30, region);
    if (p) { x = p.x; z = p.z; }
    m.tanks.push(createTank({ id: m.nextId++, side: 0, kind, x, z, heading }));
  }
  const alive = () => m.tanks.filter((t) => t.hp > 0), standing = () => row.filter((b) => !b.ruin && b.hp > 0);
  while (alive().length && standing().length && m.time < MAX_TIME) {
    for (const t of alive()) {
      if (t.target !== null && standing().some((b) => b.id === t.target)) continue;
      const best = standing().reduce((a, b) => (Math.hypot(b.x - t.x, b.z - t.z) < Math.hypot(a.x - t.x, a.z - t.z) ? b : a));
      orderAttack(m, 0, [t.id], best.id);
    }
    stepMatch(m);
    drainEvents(m);
  }
  const unitsLeft = alive().length, badgersLeft = standing().length;
  return { winner: !badgersLeft ? 'attack' : !unitsLeft ? 'badger' : null, time: m.time, badgersLeft, unitsLeft, n };
}

/** Seconds a siege trial against a holding line of Bisons runs (#345). */
export const SIEGE_BISON_TIME = 120;
/** The money (K) of a siege trial: the siege side (the spotter included) and the target (four Badgers, or the same money of Bisons). */
export const SIEGE_MONEY = 600000;

/**
 * The siege trial (#345): what the Heron and the Rhino are FOR. `kind` (a Heron: bought with SIEGE_MONEY less one Hare that spots for it; a Rhino: the
 * money whole) starts GAP_M metres from `target`: 'badger', four powered Badgers (as badgerTrial), or 'bison', a line of Bisons bought with
 * SIEGE_MONEY that get no orders and fire only at what comes in range (tools/balance.mjs "H hold"). The Hare stands 20 m in front of the Herons and
 * gets no orders either; the Herons and the Rhinos are ordered onto the nearest live target, as in the duels. Badgers: the trial ends when they are
 * all ruins, no attacker is left, or after MAX_TIME; Bisons: after SIEGE_BISON_TIME too.
 * Returns {cleared, time (of the last target's fall, else the end), targetsLeft, targets, lost (siege units lost), n}.
 */
export function siegeTrial(arena, kind, target, seed) {
  const nav = buildNavGrid(arena.level);
  const m = createMatch(arena.level, nav, { mode: 'sandbox', seed });
  const jitter = mulberry32(seed * 7919 + 41);
  const spot = arena.spots[seed % arena.spots.length], region = arena.region ?? 0;
  const dir = seed % 2 ? -1 : 1; // the targets stand on this side of the spot, along the route
  const quarter = (dx, dz) => (Math.abs(dx) >= Math.abs(dz) ? (dx >= 0 ? 0 : 2) : dz >= 0 ? 1 : 3);
  const face = quarter(-dir * spot.dx, -dir * spot.dz);
  m.tanks = [];
  const bx = spot.x + dir * spot.dx * GAP_M / 2, bz = spot.z + dir * spot.dz * GAP_M / 2;
  const row = [], units = [];
  const spawn = (side, k, x, z, heading) => {
    const p = nearestDrivable(nav, x, z, 30, region);
    const t = createTank({ id: m.nextId++, side, kind: k, x: p?.x ?? x, z: p?.z ?? z, heading });
    m.tanks.push(t);
    return t;
  };
  const toward = Math.atan2(-dir * spot.dz, -dir * spot.dx); // from the targets towards the attackers
  if (target === 'badger') {
    const place = (kindS, x, z) => {
      const p = nearestDrivable(nav, x, z, 30, region) ?? { x, z };
      const b = addStructure(m, 1, kindS, footprint(m.level, kindS, p.x, p.z, face), { cost: 0, buildTime: 1 });
      b.built = 1; b.hp = structureMaxHp(b); b.seen = [true, true];
      return b;
    };
    for (let i = 0; i < 4; i++) { const across = (i - 1.5) * 12; row.push(place('gunTurret', bx - spot.dz * across, bz + spot.dx * across)); }
    for (let i = 0; i < plantsFor(4); i++) place('plant', bx + dir * spot.dx * (40 + 12 * i), bz + dir * spot.dz * (40 + 12 * i)); // power for all of them (#501: a Plant feeds two)
    updatePower(m);
  } else {
    const n = countFor('heavy', SIEGE_MONEY), gap = SPACING.heavy ?? 9;
    for (let i = 0; i < n; i++) { const across = (i - (n - 1) / 2) * gap; row.push(spawn(1, 'heavy', bx - spot.dz * across, bz + spot.dx * across, toward)); }
  }
  const spotter = kind === 'howitzer';
  const n = countFor(kind, SIEGE_MONEY - (spotter ? RULES.cost.buggy : 0)), gap = SPACING[kind] ?? 9;
  const cx = spot.x - dir * spot.dx * GAP_M / 2, cz = spot.z - dir * spot.dz * GAP_M / 2, heading = Math.atan2(dir * spot.dz, dir * spot.dx);
  for (let i = 0; i < n; i++) {
    const r = Math.floor(i / ROW), inRow = Math.min(ROW, n - r * ROW), col = i % ROW;
    const across = (col - (inRow - 1) / 2) * gap, back = r * gap;
    units.push(spawn(0, kind, cx - spot.dz * across - dir * spot.dx * back + (jitter() * 2 - 1) * JITTER, cz + spot.dx * across - dir * spot.dz * back + (jitter() * 2 - 1) * JITTER, heading));
  }
  const hare = spotter ? spawn(0, 'buggy', cx + dir * spot.dx * 20, cz + dir * spot.dz * 20, heading) : null;
  const gone = (b) => (b.ruin !== undefined ? b.ruin || b.hp <= 0 : b.hp <= 0);
  const standing = () => row.filter((b) => !gone(b)), alive = () => units.filter((t) => t.hp > 0);
  const limit = target === 'bison' ? SIEGE_BISON_TIME : MAX_TIME;
  let fell = null;
  while (alive().length && standing().length && m.time < limit) {
    for (const t of m.tanks) {
      if (t === hare || t.hp <= 0 || (target === 'bison' && t.side === 1)) continue;
      if (t.target !== null && standing().some((b) => b.id === t.target)) continue;
      const best = standing().reduce((a, b) => (Math.hypot(b.x - t.x, b.z - t.z) < Math.hypot(a.x - t.x, a.z - t.z) ? b : a));
      orderAttack(m, 0, [t.id], best.id);
    }
    stepMatch(m);
    drainEvents(m);
    if (!standing().length) fell = m.time;
  }
  return { cleared: !standing().length, time: fell ?? m.time, targetsLeft: standing().length, targets: row.length, lost: units.length - alive().length, n: units.length };
}

/** Whether `a` beats `b` in `win` (wins at least MARGIN points more often than it loses). */
export const beats = (win, a, b) => win[a][b] - win[b][a] >= MARGIN;

/**
 * The kinds exempt from #170's "every kind beats at least one" (#345, owner to decide): the Heron and the Rhino. The Heron's spec (wiki Spec-2026-12-17-heron-and-rhino-design)
 * has it win at most half of its fights against any kind in the open (HERON_MAX), so it cannot beat one (beats needs MARGIN points more wins
 * than losses) but through draws. The Rhino "loses to everything else at equal money": since the Heron's shell does x1.0 to heavy armour (#345, second
 * step: a Heron must hurt a holding Bison line) the Heron beats the Rhino, the only kind the Rhino ever beat, so it beats none (its job is the buildings: siegeTrial).
 * The Heron's own check: roleChecks.
 */
export const OPEN_LOSERS = ['howitzer', 'breaker'];

/** The checks of #170 on one matrix: a list of failures (empty: pass). The kinds of OPEN_LOSERS need not beat one (#345). */
export function checks(win, kinds = Object.keys(win)) {
  const fail = [];
  for (const a of kinds) if (kinds.every((b) => b === a || beats(win, a, b))) fail.push(`${NAME[a]} beats every other kind`);
  for (const a of kinds) if (!OPEN_LOSERS.includes(a) && !kinds.some((b) => b !== a && beats(win, a, b))) fail.push(`${NAME[a]} beats no kind`);
  if (kinds.includes('lynx') && kinds.includes('heavy') && !beats(win, 'heavy', 'lynx')) fail.push('the Lynx does not lose to the Bison');
  if (kinds.includes('lynx') && kinds.includes('light') && !beats(win, 'light', 'lynx')) fail.push('the Lynx does not lose to the Jackal');
  if (RULES.damageTable.mg.heavy > 0.25) fail.push(`an MG does ${RULES.damageTable.mg.heavy} to heavy armour (at most 0.25)`);
  return fail;
}

/** The Heron wins at most this share (%) of its fights against any kind (wiki Spec-2026-12-17-heron-and-rhino-design: "at most half"). */
export const HERON_MAX = 50;
/**
 * The pair left out of the Heron's role check (issue #345, owner's comment of 22 December 2026): Heron against Rhino is a duel of two siege units, not a
 * fight in the open of a Heron against a fighting kind. With the Heron's shell at x1.0 to heavy armour (what it needs against a holding Bison line) the
 * Heron wins it. The Armadillo (#431) stands still in the ground, and shells from above are its answer: that pair is meant to be the Heron's too. Every other pair stays under HERON_MAX.
 */
export const HERON_EXEMPT_PAIRS = ['breaker', 'picket'];
/** The kinds the Rhino loses to without escort (the same spec: "loses to Hares, Jackals, Lynxes and Bisons"). */
export const RHINO_LOSES_TO = ['buggy', 'light', 'lynx', 'heavy'];
/** The kinds that must each beat at least two others on the fixture (#345). The Heron and the Rhino are not among them: their spec has them lose in the open (the Heron at most half its fights, the Rhino to Hares, Jackals, Lynxes and Bisons). */
export const FIGHTERS = ['light', 'heavy', 'buggy', 'mortar', 'lynx', 'atgm', 'laser', 'raider', 'picket'];

/**
 * The role checks of #345 on one matrix (every arena): the Heron wins at most HERON_MAX % against every kind, and every kind of
 * RHINO_LOSES_TO beats the Rhino. A list of failures (empty: pass).
 */
export function roleChecks(win, kinds = Object.keys(win)) {
  const fail = [];
  if (kinds.includes('howitzer')) for (const b of kinds) if (b !== 'howitzer' && !HERON_EXEMPT_PAIRS.includes(b) && win.howitzer[b] > HERON_MAX) fail.push(`the Heron wins ${win.howitzer[b]} % against the ${NAME[b]} (at most ${HERON_MAX})`);
  if (kinds.includes('breaker')) for (const b of RHINO_LOSES_TO) if (kinds.includes(b) && !beats(win, b, 'breaker')) fail.push(`the Rhino does not lose to the ${NAME[b]} (${win.breaker[b]} / ${win[b].breaker} %)`);
  return fail;
}

/** The fixture check of #345: every kind of FIGHTERS in `kinds` beats at least two others. A list of failures (empty: pass). */
export function twoWins(win, kinds = Object.keys(win)) {
  return FIGHTERS.filter((a) => kinds.includes(a)).map((a) => [a, kinds.filter((b) => b !== a && beats(win, a, b)).length]).filter(([, n]) => n < 2)
    .map(([a, n]) => `${NAME[a]} beats ${n} kind${n === 1 ? '' : 's'} (at least 2)`);
}

/** The roles of the newer kinds (their spec pages) against the matrix: lines of text. */
export function roleNotes(win, kinds = Object.keys(win)) {
  const notes = [];
  const others = (a) => kinds.filter((b) => b !== a);
  if (win.howitzer) {
    const best = others('howitzer').reduce((m, b) => (win.howitzer[b] > win.howitzer[m] ? b : m));
    notes.push(`Heron (spec: wins at most half against any kind in the open): at most ${win.howitzer[best]} % (against ${NAME[best]})`);
  }
  if (win.breaker) notes.push(`Rhino (spec: loses without escort): beats ${others('breaker').filter((b) => beats(win, 'breaker', b)).map((b) => NAME[b]).join(', ') || 'none'}`);
  if (win.atgm) notes.push(`Viper (spec: kills heavy armour): v Bison ${win.atgm.heavy ?? '-'} %, v Rhino ${win.atgm.breaker ?? '-'} %; beats ${others('atgm').filter((b) => beats(win, 'atgm', b)).map((b) => NAME[b]).join(', ') || 'none'}`);
  return notes;
}

/** The matrix as a markdown table. */
export function table(win, kinds = Object.keys(win)) {
  const cell = (a, b) => (a === b ? '-' : `${beats(win, a, b) ? 'W' : beats(win, b, a) ? 'L' : '='} ${win[a][b]}`);
  return [
    `| row vs column | ${kinds.map((k) => NAME[k]).join(' | ')} |`,
    `|---|${kinds.map(() => '---').join('|')}|`,
    ...kinds.map((a) => `| ${NAME[a]} | ${kinds.map((b) => cell(a, b)).join(' | ')} |`),
  ].join('\n');
}

const argAfter = (argv, flag) => { const i = argv.indexOf(flag); return i >= 0 && i + 1 < argv.length ? argv[i + 1] : null; };

/** The Badger trial over `seeds` on each arena for each attacking kind: lines of a markdown table. */
async function badgerTable(seeds, names, kinds, badgers) {
  const lines = [`${badgers} Badgers (${badgers * RULES.structure.gunTurret.cost / 1000}K) against the same money, ${seeds} seeds: the Badgers' win % / the attackers' / draws; mean Badgers left, mean attackers left`, '',
    '| arena | attacker | Badgers win | attackers win | draws | Badgers left | attackers left |', '|---|---|---|---|---|---|---|'];
  for (const arena of await arenasFor(names)) for (const kind of kinds) {
    let b = 0, a = 0, bl = 0, ul = 0, n = 0;
    for (let seed = 1; seed <= seeds; seed++) {
      const r = badgerTrial(arena, kind, seed, badgers);
      if (r.winner === 'badger') b++; else if (r.winner === 'attack') a++;
      bl += r.badgersLeft; ul += r.unitsLeft; n = r.n;
    }
    const pc = (v) => Math.round((100 * v) / seeds);
    lines.push(`| ${arena.name} | ${n} ${NAME[kind]} | ${pc(b)} % | ${pc(a)} % | ${pc(seeds - a - b)} % | ${(bl / seeds).toFixed(1)} | ${(ul / seeds).toFixed(1)} of ${n} |`);
  }
  return lines.join('\n');
}

/** The siege trial over `seeds` on each arena: lines of a markdown table and a one-line verdict per row. */
async function siegeTable(seeds, names) {
  const rows = [['howitzer', 'badger'], ['howitzer', 'bison'], ['breaker', 'badger']];
  const lines = [`Siege trial (#345), ${seeds} seeds, ${SIEGE_MONEY / 1000}K a side (Herons: with one Hare as spotter, in its price). Targets: four powered Badgers (240 s), or a holding line of ${countFor('heavy', SIEGE_MONEY)} Bisons (${SIEGE_BISON_TIME} s)`, '',
    '| arena | siege side | target | cleared | mean time of the last fall (cleared runs) | targets left | siege units lost |', '|---|---|---|---|---|---|---|'];
  const verdicts = [];
  for (const arena of await arenasFor(names)) for (const [kind, target] of rows) {
    let ok = 0, tt = 0, left = 0, lost = 0, n = 0, tg = 0;
    for (let seed = 1; seed <= seeds; seed++) {
      const r = siegeTrial(arena, kind, target, seed);
      if (r.cleared) { ok++; tt += r.time; }
      left += r.targetsLeft; lost += r.lost; n = r.n; tg = r.targets;
    }
    const clr = Math.round((100 * ok) / seeds);
    lines.push(`| ${arena.name} | ${n} ${NAME[kind]}${kind === 'howitzer' ? ' + Hare' : ''} | ${tg} ${target === 'badger' ? 'Badgers' : 'Bisons'} | ${clr} % | ${ok ? (tt / ok).toFixed(0) : '-'} s | ${(left / seeds).toFixed(1)} of ${tg} | ${(lost / seeds).toFixed(1)} of ${n} |`);
    verdicts.push(`- ${arena.name}: ${n} ${NAME[kind]} v ${target === 'badger' ? 'four Badgers' : 'a holding Bison line'}: ${clr >= 50 ? 'DOES' : 'does NOT'} clear it (${clr} %), ${ok ? `in ${(tt / ok).toFixed(0)} s, ` : ''}${(lost / seeds).toFixed(1)} of ${n} lost`);
  }
  return `${lines.join('\n')}\n\n${verdicts.join('\n')}`;
}

async function main() {
  const argv = process.argv.slice(2);
  if (argv.includes('--siege')) {
    const seeds = Number(argv.find((a) => /^\d+$/.test(a))) || 10;
    return console.log(await siegeTable(seeds, argAfter(argv, '--arenas')?.split(',') ?? ['fixture', 'valley_01', 'valley_02']));
  }
  if (argv.includes('--badger')) {
    const seeds = Number(argv.find((a) => /^\d+$/.test(a))) || 10;
    const names = argAfter(argv, '--arenas')?.split(',') ?? ['fixture'];
    const kinds = argAfter(argv, '--kinds')?.split(',') ?? ['buggy', 'mortar', 'lynx', 'light'];
    return console.log(await badgerTable(seeds, names, kinds, Number(argAfter(argv, '--badgers')) || 4));
  }
  const seeds = Number(argv.find((a, i) => /^\d+$/.test(a) && !argv[i - 1]?.startsWith('--'))) || 10;
  const budget = Number(argAfter(argv, '--budget')) || 900000;
  const kinds = argAfter(argv, '--kinds')?.split(',') ?? KINDS_IN;
  const names = argAfter(argv, '--arenas')?.split(',') ?? ['fixture', ...ARENA_LEVELS];
  const jsonFile = argAfter(argv, '--json');
  const out = { seeds, budget, kinds, arenas: {} };
  console.log(`seeds ${seeds}, budget ${budget / 1000}K: ${kinds.map((k) => `${countFor(k, budget)} ${NAME[k]}`).join(', ')}`);
  const moved = kinds.flatMap((a, i) => kinds.slice(i + 1).map((b) => [a, b, pairBudget(a, b, budget)])).filter(([, , m]) => m !== budget);
  if (moved.length) console.log(`pairs on their own money (pairBudget): ${moved.map(([a, b, m]) => `${NAME[a]} v ${NAME[b]} ${m / 1000}K (${countFor(a, m)} v ${countFor(b, m)})`).join(', ')}`);
  for (const arena of await arenasFor(names)) {
    const t0 = performance.now();
    const win = matrix(arena, kinds, seeds, budget);
    const fail = checks(win, kinds), core = CORE.filter((k) => kinds.includes(k)), coreFail = checks(win, core);
    const roleFail = roleChecks(win, kinds), twoFail = arena.name === 'fixture' ? twoWins(win, kinds) : [];
    out.arenas[arena.name] = { win, fail, coreFail, roleFail, twoFail };
    const exempt = OPEN_LOSERS.filter((k) => kinds.includes(k));
    console.log(`\n**${arena.name}**${arena.length ? ` (route ${arena.length.toFixed(0)} m)` : ''}\n\n${table(win, kinds)}\n\nchecks: ${fail.length ? fail.join('; ') : 'pass'}${exempt.length ? ` (exempt from "beats at least one", see OPEN_LOSERS: ${exempt.map((k) => NAME[k]).join(', ')})` : ''}`);
    console.log(`role checks (#345): ${roleFail.length ? roleFail.join('; ') : 'pass'}`);
    if (arena.name === 'fixture') console.log(`two wins each (#345: ${FIGHTERS.filter((k) => kinds.includes(k)).map((k) => NAME[k]).join(', ')}): ${twoFail.length ? twoFail.join('; ') : 'pass'}`);
    if (core.length < kinds.length) console.log(`checks on the five of the proposal alone (${core.map((k) => NAME[k]).join(', ')}): ${coreFail.length ? coreFail.join('; ') : 'pass'}`);
    for (const n of roleNotes(win, kinds)) console.log(`- ${n}`);
    console.log(`(${((performance.now() - t0) / 1000).toFixed(0)} s)`);
  }
  if (jsonFile) fs.writeFileSync(jsonFile, `${JSON.stringify(out, null, 1)}\n`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
