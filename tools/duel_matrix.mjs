#!/usr/bin/env node
// The equal-money duel matrix (issue #170, part of #159; wiki Research-2026-12-12-unit-balance, "Results (#170)"): every pair of fighting kinds
// fights in the real sim (createMatch, stepMatch, orderAttack) as two groups bought with the same money, with no bot strategy. Each unit that has
// no live target is ordered onto the nearest enemy (tools/balance.mjs fight does the same). A fight ends when a side has no unit left, or after
// MAX_TIME (a draw).
//
//   node tools/duel_matrix.mjs [seeds] [--budget 900000] [--arenas fixture,valley_01] [--kinds light,heavy,...] [--json <file>]
//
// Seeds default 10 (30 for the wiki's final table). The budget buys as many units of a kind as fit (at most one unit's price is left over:
// 900K is 9 Jackals, 4 Bisons at 220K, 15 Hares, 11 Beetles, 10 Lynxes, 4 Herons, 3 Rhinos, 7 Vipers). The unit caps of a match (RULES.unitCap,
// KINDS max) do not apply: this measures what the money buys, not what a player may field at once.
//
// Arenas: the open fixture (tools/level_fixture.js: flat grass, no trees), the groups on its centre line; and each level of ARENA_LEVELS on the
// drivable route between its two bases (navpath.js findNavPath, the Jackal's profile), at 35, 50 or 65 % of the route's length (by seed), the two
// groups GAP_M apart along the route's direction there (beyond every direct-fire range), trees, hills and water included. A group stands in
// rows of at most ROW units across the axis, facing the enemy; every unit up to JITTER m off its spot (seeded) and moved to the nearest drivable
// cell of the route's region. The sides swap ends on odd seeds (and the first in match.tanks, who fires first in a step, swaps too).
//
// The table: a cell is the row kind's win % against the column kind; W when it wins by at least MARGIN points more than it loses, L when it loses
// by that much, = between. The checks (`checks`) are the goal of #170: no kind beats every other kind; every kind beats at least one; the Lynx
// loses to the Bison and to the Jackal; armour matters (an MG does at most a quarter to heavy armour). They run on the whole matrix and again on
// CORE alone (the five kinds of the proposal), so the loop compares with the wiki's tables before the newer kinds came.
// The Heron, the Rhino and the Viper are in the matrix too: their own goals (wiki Spec-2026-12-17-heron-and-rhino-design, viper-and-kestrel-design)
// are a won share against named kinds, reported by `roleNotes`, not a check. The Scorpion, the Mantis and the Kestrel do not duel (their trials:
// tools/balance.mjs).

import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadLevelFromDisk } from '../server/level_fs.js';
import { buildNavGrid, nearestDrivable, regionAt } from '../src/world/navgrid.js';
import { findNavPath } from '../src/sim/navpath.js';
import { createTank } from '../src/sim/drive.js';
import { baseOf, createMatch, drainEvents, stepMatch } from '../src/sim/match.js';
import { orderAttack } from '../src/sim/combat.js';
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
export const KINDS_IN = ['light', 'heavy', 'buggy', 'mortar', 'lynx', 'howitzer', 'breaker', 'atgm'];
export const CORE = ['light', 'heavy', 'buggy', 'mortar', 'lynx'];
export const NAME = { light: 'Jackal', heavy: 'Bison', buggy: 'Hare', mortar: 'Beetle', lynx: 'Lynx', howitzer: 'Heron', breaker: 'Rhino', atgm: 'Viper' };
export const ARENA_LEVELS = ['valley_01', 'valley_02', 'island_01', 'island_02', 'island_03'];

/** How many units of `kind` `budget` buys. */
export const countFor = (kind, budget) => Math.max(1, Math.floor(budget / RULES.cost[kind]));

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
 * One seeded fight on `arena`: `kinds[0]` bought with `budget` for side 0 against `kinds[1]` for side 1.
 * Returns {winner: 0 | 1 | null, time, left: [units alive 0, 1]}.
 */
export function duel(arena, kinds, seed, budget = 900000) {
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

/** Whether `a` beats `b` in `win` (wins at least MARGIN points more often than it loses). */
export const beats = (win, a, b) => win[a][b] - win[b][a] >= MARGIN;

/** The checks of #170 on one matrix: a list of failures (empty: pass). */
export function checks(win, kinds = Object.keys(win)) {
  const fail = [];
  for (const a of kinds) if (kinds.every((b) => b === a || beats(win, a, b))) fail.push(`${NAME[a]} beats every other kind`);
  for (const a of kinds) if (!kinds.some((b) => b !== a && beats(win, a, b))) fail.push(`${NAME[a]} beats no kind`);
  if (kinds.includes('lynx') && kinds.includes('heavy') && !beats(win, 'heavy', 'lynx')) fail.push('the Lynx does not lose to the Bison');
  if (kinds.includes('lynx') && kinds.includes('light') && !beats(win, 'light', 'lynx')) fail.push('the Lynx does not lose to the Jackal');
  if (RULES.damageTable.mg.heavy > 0.25) fail.push(`an MG does ${RULES.damageTable.mg.heavy} to heavy armour (at most 0.25)`);
  return fail;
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

async function main() {
  const argv = process.argv.slice(2);
  const seeds = Number(argv.find((a, i) => /^\d+$/.test(a) && !argv[i - 1]?.startsWith('--'))) || 10;
  const budget = Number(argAfter(argv, '--budget')) || 900000;
  const kinds = argAfter(argv, '--kinds')?.split(',') ?? KINDS_IN;
  const names = argAfter(argv, '--arenas')?.split(',') ?? ['fixture', ...ARENA_LEVELS];
  const jsonFile = argAfter(argv, '--json');
  const out = { seeds, budget, kinds, arenas: {} };
  console.log(`seeds ${seeds}, budget ${budget / 1000}K: ${kinds.map((k) => `${countFor(k, budget)} ${NAME[k]}`).join(', ')}`);
  for (const arena of await arenasFor(names)) {
    const t0 = performance.now();
    const win = matrix(arena, kinds, seeds, budget);
    const fail = checks(win, kinds), core = CORE.filter((k) => kinds.includes(k)), coreFail = checks(win, core);
    out.arenas[arena.name] = { win, fail, coreFail };
    console.log(`\n**${arena.name}**${arena.length ? ` (route ${arena.length.toFixed(0)} m)` : ''}\n\n${table(win, kinds)}\n\nchecks: ${fail.length ? fail.join('; ') : 'pass'}`);
    if (core.length < kinds.length) console.log(`checks on the five of the proposal alone (${core.map((k) => NAME[k]).join(', ')}): ${coreFail.length ? coreFail.join('; ') : 'pass'}`);
    for (const n of roleNotes(win, kinds)) console.log(`- ${n}`);
    console.log(`(${((performance.now() - t0) / 1000).toFixed(0)} s)`);
  }
  if (jsonFile) fs.writeFileSync(jsonFile, `${JSON.stringify(out, null, 1)}\n`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
