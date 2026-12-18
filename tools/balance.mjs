#!/usr/bin/env node
// Measures the balance between the light and the heavy tank (polish task 19): seeded fights in
// the real sim (createMatch, stepMatch, orderAttack), with no bot strategy. Each fighting tank
// that has no live target is ordered onto the nearest enemy; a group that holds (the heavies
// of `far`) gets no orders and fires at what comes in range.
//
//   node tools/balance.mjs [seeds]           default 40 seeds per case (at 20 a win share swings by about 10 points)
//   node tools/balance.mjs [seeds] --baseline <file.json>
//                                            before and after (issue #57): when <file.json> does not exist, the run's
//                                            table is written to it (the baseline); when it does, each row also shows the
//                                            change against it (win 0, win 1, draw in points, length in seconds). Take the
//                                            baseline, change RULES, run again with the same file and seed count.
//   node tools/balance.mjs --bat [seeds]     the Bat's trial (issue #264, BAT_ROWS): attacks on a turret point with and without a Bat, default 20;
//                                            --quiet: also the Bat rows with a Bat that never charges (BAT_QUIET); --no-focus: the attackers
//                                            keep their turret when a guard comes in range
//   node tools/balance.mjs --bots [seeds] [--no-artillery]    bot against bot duels on the three islands, default 8;
//                                            --no-artillery: bots without the Scorpion (createBot `artillery: false`, story 01)
//                                            --level <name[,name]>: these levels instead (also one that is not in the choice yet)
//                                            --no-heron-rhino: bots that never buy a Heron or a Rhino (createBot `heronRhino: false`)
//   node tools/balance.mjs --drones [seeds]  the Kestrel's trial (issue #263, DRONE_CASES): one Kestrel against a target that stands still
//                                            110 m away, alone or with Hares or a Mantis beside it; default 24 seeds per case
//                                            --tank-works-2: a finished Tank Works is level 2 at once (until #249 adds the upgrade)
//                                            --swap: side 0 takes the massif base (swapBases), to tell the base's share from the side index's
//                                            --from <seed>: the first seed (default 1), to spread a long run over processes
//
// Cases (CASES): the three equal-money set-ups of the brief (5 light against 2 heavy, 500K
// against 500K, 50 m, 25 m and 70 m apart, the heavies holding at 70 m), 1-on-1 for each pair
// of kinds at 50 m, and 3 light + 1 heavy against the same mix at 50 m. The groups stand in
// lines across the axis between them, facing each other. Each case runs on the open fixture
// (flat grass, no trees: tools/level_fixture.js) and on island_01's open ground round
// the old big capture spot (flat to 0.8 m over 100 x 30 m, no trees, no blocked ground). Per
// seed the sides swap ends (odd seeds: side 0 east) and every tank stands up to JITTER metres
// off its spot, so the seeds differ in more than the hit rolls. A fight ends when a side has no
// tank left, or after MAX_TIME (a draw).
//
// The table: win % per side (and draws: both gone in the same step, or MAX_TIME), the value left (the price of each surviving tank
// times its health share, mean over the seeds) per side, the mean fight length, and the
// shortest life of a tank that died (seconds from the first shot of the fight).
//
// --bots: whole duels bot against bot (createBot, as tests/bot.test.js steps them) on each level
// of the level choice: wins per side, the end reasons, the mean length and the tanks each side
// bought by kind (light / heavy / salvage / Beetle / Lynx / Scorpion / Mantis / Viper / Bat), the Scorpion volleys fired, the money each side salvaged (mean per duel) and how many
// HQs fell (both sides, all duels); also the win share per side, the base-kill share (duels won by destroying the base, reason 'base') and the median length.
// Match rules in these duels (story 11): a side whose HQ and every Workshop are down loses (reason 'base'); both at once is a draw; at
// RULES.matchTime (15 min) the side whose vital buildings (HQ and Workshops) took more damage loses ('damage'; equal: no winner).
// Salvage tanks tow wrecks home for money; the HQ has a rocket defence (RULES.hq.defence).

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadLevelFromDisk } from '../server/level_fs.js';
import { buildNavGrid } from '../src/world/navgrid.js';
import { SIM_DT, createTank } from '../src/sim/drive.js';
import { createMatch, drainEvents, orderBlackout, orderMove, stepMatch } from '../src/sim/match.js';
import { orderAttack } from '../src/sim/combat.js';
import { orderDeploy } from '../src/sim/artillery.js';
import { isAmbush, isManual } from '../src/sim/kinds.js';
import { orderDrone, readyOf } from '../src/sim/uav.js';
import { seesTank } from '../src/sim/vision.js';
import { RULES } from '../src/sim/rules.js';
import { mulberry32 } from '../src/sim/rng.js';
import { createBot, createBotDriver } from '../src/sim/bot.js';
import { BEHIND, NEAR, PUSH, STAND, aimAt } from '../src/sim/bot_jammer.js';
import { addStructure, footprint, structureMaxHp } from '../src/sim/structures.js';
import { joinCable, startCable } from '../src/sim/power.js';
import { LEVELS } from '../src/net/levels.js';
import { fixtureLevel } from './level_fixture.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MAX_TIME = 180; // seconds before a fight counts as a draw
const JITTER = 2; // metres a tank stands off its spot at most
const GAP = { light: 8, heavy: 10, buggy: 6, mortar: 8, lynx: 9, artillery: 10, howitzer: 11, breaker: 12, atgm: 9, jammer: 10 }; // metres between neighbours in a line

/**
 * side: [kinds], d: metres between the two lines, hold: the heavies of side 1 hold (no orders), still: kinds of side 0 that get no orders,
 * ambush: side 0's Vipers start set up (deploy 2, unfold 1) and get no orders; they fire by themselves at what comes (issue #262).
 */
export const CASES = [
  { name: '5L v 2H, 50 m', sides: [lights(5), heavies(2)], d: 50 },
  { name: '5L v 2H, 25 m', sides: [lights(5), heavies(2)], d: 25 },
  { name: '5L v 2H, 70 m, H hold', sides: [lights(5), heavies(2)], d: 70, hold: true },
  { name: '1L v 1L, 50 m', sides: [lights(1), lights(1)], d: 50 },
  { name: '1H v 1H, 50 m', sides: [heavies(1), heavies(1)], d: 50 },
  { name: '1L v 1H, 50 m', sides: [lights(1), heavies(1)], d: 50 },
  { name: '1B v 1L, 50 m', sides: [['buggy'], lights(1)], d: 50 },
  { name: '2B v 1L, 50 m', sides: [['buggy', 'buggy'], lights(1)], d: 50 },
  // Every unit that can shoot is in a fight (issue #256). The Beetle (mortar) and the Lynx fight like the rest. The Scorpion has no
  // attack order: it is ordered to deploy and fires by itself (autoAim). Alone it is blind (vision 30 m, minRange 40 m), so a Hare
  // stands beside it as its spotter (vision 85 m, `still`: it gets no orders); the sides start 100 m apart, so the enemy has to
  // cross 60 m of its fire, and a tank that closes under 40 m is out of its reach.
  { name: '1 Beetle v 1L, 50 m', sides: [['mortar'], lights(1)], d: 50 },
  { name: '1 Beetle v 1H, 50 m', sides: [['mortar'], heavies(1)], d: 50 },
  { name: '1 Lynx v 1L, 50 m', sides: [['lynx'], lights(1)], d: 50 },
  { name: '1 Lynx v 1H, 50 m', sides: [['lynx'], heavies(1)], d: 50 },
  { name: '1 Lynx v 1 Beetle, 50 m', sides: [['lynx'], ['mortar']], d: 50 },
  { name: '1 Scorpion + Hare v 1L, 100 m', sides: [['artillery', 'buggy'], lights(1)], d: 100, still: ['buggy'] },
  { name: '1 Scorpion + Hare v 1H, 100 m', sides: [['artillery', 'buggy'], heavies(1)], d: 100, still: ['buggy'] },
  // The Heron (#179; wiki Spec-2026-12-17-heron-and-rhino-design: at equal money on open ground it wins at most half of its fights against any
  // other unit). Alone it sees 35 m, just past its minRange 30 m, so with a Hare spotter (`still`) as the Scorpion; the money includes the Hare.
  // The Rhino (#180: at equal money on open ground it loses to Hares, Jackals, Lynxes and Bisons): 400K against about 400K.
  { name: '1 Heron v 2L, 100 m', sides: [['howitzer'], lights(2)], d: 100 },
  { name: '1 Heron + Hare v 2L + Hare, 100 m', sides: [['howitzer', 'buggy'], [...lights(2), 'buggy']], d: 100, still: ['buggy'] },
  { name: '1 Heron + Hare v 1H, 100 m', sides: [['howitzer', 'buggy'], heavies(1)], d: 100, still: ['buggy'] },
  { name: '1 Heron + Hare v 3 Lynx, 100 m', sides: [['howitzer', 'buggy'], ['lynx', 'lynx', 'lynx']], d: 100, still: ['buggy'] },
  { name: '1 Heron + Hare v 4B, 100 m', sides: [['howitzer', 'buggy'], ['buggy', 'buggy', 'buggy', 'buggy']], d: 100, still: ['buggy'] },
  { name: '1 Heron + Hare v 3 Beetle, 100 m', sides: [['howitzer', 'buggy'], ['mortar', 'mortar', 'mortar']], d: 100, still: ['buggy'] },
  { name: '1 Rhino v 4L, 50 m', sides: [['breaker'], lights(4)], d: 50 },
  { name: '1 Rhino v 7B, 50 m', sides: [['breaker'], Array(7).fill('buggy')], d: 50 },
  { name: '1 Rhino v 4 Lynx, 50 m', sides: [['breaker'], Array(4).fill('lynx')], d: 50 },
  { name: '1 Rhino v 5 Beetle, 50 m', sides: [['breaker'], Array(5).fill('mortar')], d: 50 },
  { name: '1 Rhino v 2H, 50 m', sides: [['breaker'], heavies(2)], d: 50 },
  { name: '1 Rhino v 2 Heron, 50 m', sides: [['breaker'], ['howitzer', 'howitzer']], d: 50 },
  // The Viper (issue #262; wiki Spec-2026-12-17-viper-and-kestrel-design, "Trial fights"): four (480K) against about the same money. "Ambush":
  // set up and hidden, the enemy drives at them from 90 m; "open": both sides get their orders at 60 m, the Vipers set up once they stand.
  { name: '4 Vipers v 2H, ambush 90 m', sides: [vipers(4), heavies(2)], d: 90, ambush: true },
  { name: '4 Vipers v 2H, 60 m', sides: [vipers(4), heavies(2)], d: 60 },
  { name: '4 Vipers v 5L, ambush 90 m', sides: [vipers(4), lights(5)], d: 90, ambush: true },
  { name: '4 Vipers v 5 Lynx, ambush 90 m', sides: [vipers(4), Array(5).fill('lynx')], d: 90, ambush: true },
  { name: '4 Vipers v 8B, ambush 90 m', sides: [vipers(4), Array(8).fill('buggy')], d: 90, ambush: true },
  { name: '4 Vipers v 6 Beetles, 60 m', sides: [vipers(4), Array(6).fill('mortar')], d: 60 },
  { name: '3L1H v 3L1H, 50 m', sides: [[...lights(3), 'heavy'], [...lights(3), 'heavy']], d: 50 },
];

/**
 * The Kestrel's trial (issue #263; wiki Spec-2026-12-17-viper-and-kestrel-design, "Trial fights"): one Kestrel, its rack open, against
 * `target` standing still `d` m away, with `guards` beside it ([kind, metres across the axis, metres along it towards the Kestrel]); nobody
 * on side 1 gets an order (Hares and a Mantis shoot drones by themselves). With `spotter` a Hare of side 0 stands still SPOT m short of the
 * target and sees it (out of every gun's reach); without, the Kestrel keeps a watch drone WATCH_OFF m short of the target while it does not
 * see it. It sends a strike whenever it sees the target and has a drone ready, as a player would. A trial ends when the target is destroyed or
 * after `time` s.
 */
const SPOT = 70; // metres: a Hare sees 85 m, every gun of these targets reaches less than 30 m
const WATCH_OFF = 30; // metres: within a drone's sight (RULES.uav.droneSight 35), beyond a Hare's reach (RULES.buggy.droneReach 25)
export const DRONE_CASES = [
  { name: 'Kestrel v Beetle, 110 m', target: 'mortar', d: 110, spotter: true },
  { name: 'Kestrel v Mule, 110 m', target: 'salvage', d: 110, spotter: true },
  { name: 'Kestrel v Scorpion, 110 m', target: 'artillery', d: 110, spotter: true },
  { name: 'Kestrel v Bison, 110 m', target: 'heavy', d: 110, spotter: true, time: 400 },
  { name: 'Kestrel v Mule with 1 Hare, 110 m', target: 'salvage', d: 110, spotter: true, guards: [['buggy', 5, 0]] },
  { name: 'Kestrel v Mule with 2 Hares, 110 m', target: 'salvage', d: 110, spotter: true, guards: [['buggy', 5, 0], ['buggy', -5, 0]] },
  { name: 'Kestrel v Mule under a Mantis, 110 m', target: 'salvage', d: 110, spotter: true, guards: [['airdefence', 0, -12]] },
  { name: 'Kestrel v Mule, 110 m, its own watch drone', target: 'salvage', d: 110 },
  { name: 'Kestrel v Mule with 1 Hare, 110 m, its own watch drone', target: 'salvage', d: 110, guards: [['buggy', 5, 0]] },
];

/** One seeded Kestrel trial: {destroyed, time (of the kill, or the end), strikes (drones sent to strike), down (drones shot down)}. */
export function droneFight(arena, c, seed) {
  const m = createMatch(arena.level, buildNavGrid(arena.level), { mode: 'sandbox', seed });
  m.tanks = [];
  const add = (side, kind, x, z) => { const t = createTank({ id: m.nextId++, side, kind, x, z, heading: side ? Math.PI : 0 }); m.tanks.push(t); return t; };
  const k = add(0, 'uav', arena.x - c.d / 2, arena.z);
  k.deploy = 2; k.unfold = 1; // standing, its rack open
  const target = add(1, c.target, arena.x + c.d / 2, arena.z);
  for (const [kind, across, along] of c.guards ?? []) {
    const g = add(1, kind, target.x - along, target.z + across);
    if (kind === 'airdefence') { g.deploy = 2; g.unfold = 1; }
  }
  if (isManual(target.kind)) { target.deploy = 2; target.unfold = 1; }
  if (c.spotter) add(0, 'buggy', target.x - SPOT, target.z);
  let strikes = 0, down = 0, end = null;
  while (end === null && m.time < (c.time ?? 240)) {
    if (!m.droneOrders?.[0] && readyOf(m, k) > 0) {
      if (seesTank(m, 0, target)) orderDrone(m, 0, { target: target.id });
      else if (!m.drones.some((d) => d.side === 0 && d.mode === 'watch')) orderDrone(m, 0, { x: target.x - WATCH_OFF, z: target.z }); // short of it: out of a Hare's reach, the target within its sight
    }
    stepMatch(m);
    for (const e of drainEvents(m)) {
      if (e.type === 'droneLaunch' && e.mode === 'strike') strikes++;
      if (e.type === 'droneDown' && e.side === 0) down++;
      if (e.type === 'destroyed' && e.id === target.id) end = m.time;
    }
  }
  return { destroyed: end !== null, time: end ?? m.time, strikes, down };
}

/** `seeds` Kestrel trials of `c`: {destroyed %, time (mean of the kills, s), strikes and down (means)}. */
export function droneMeasure(arena, c, seeds) {
  let kills = 0, time = 0, strikes = 0, down = 0;
  for (let seed = 1; seed <= seeds; seed++) {
    const r = droneFight(arena, c, seed);
    if (r.destroyed) { kills++; time += r.time; }
    strikes += r.strikes; down += r.down;
  }
  return { destroyed: Math.round((100 * kills) / seeds), time: kills ? time / kills : null, strikes: strikes / seeds, down: down / seeds };
}

function lights(n) { return Array(n).fill('light'); }
function heavies(n) { return Array(n).fill('heavy'); }
function vipers(n) { return Array(n).fill('atgm'); }

/** The open fixture and island_01's open ground: {name, level, x, z} with (x, z) the middle. */
export async function arenas() {
  return [
    { name: 'fixture', level: fixtureLevel(), x: 240, z: 141 },
    { name: 'island_01', level: await loadLevelFromDisk(ROOT, 'island_01'), x: 555, z: 300 },
  ];
}

/**
 * One seeded fight of `c` on `arena`. Returns {winner: 0 | 1 | null, value: [left 0, left 1],
 * time, firstDeath} (firstDeath: seconds from the first shot to the first tank destroyed, or null).
 */
export function fight(arena, c, seed) {
  const m = createMatch(arena.level, buildNavGrid(arena.level), { mode: 'sandbox', seed });
  const jitter = mulberry32(seed * 7919 + 13);
  const flip = seed % 2 === 1;
  m.tanks = [];
  for (const side of [0, 1]) {
    const dir = (side === 0) !== flip ? -1 : 1; // side 0 west on even seeds
    const kinds = c.sides[side];
    let y = -kinds.reduce((s, k) => s + GAP[k], -GAP[kinds[0]]) / 2;
    for (const kind of kinds) {
      const x = arena.x + dir * c.d / 2 + (jitter() * 2 - 1) * JITTER;
      const z = arena.z + y + (jitter() * 2 - 1) * JITTER;
      m.tanks.push(createTank({ id: m.nextId++, side, kind, x, z, heading: dir < 0 ? 0 : Math.PI }));
      y += GAP[kind];
    }
  }
  if (flip) m.tanks.reverse(); // the first in match.tanks fires first in a step: that swaps too
  for (const t of m.tanks) if (isManual(t.kind)) orderDeploy(m, t.side, [t.id], true); // the Scorpion unfolds at once and picks its own targets
  if (c.ambush) for (const t of m.tanks) if (t.side === 0 && isAmbush(t.kind)) { t.deploy = 2; t.unfold = 1; } // set up already: hidden, ready
  const holds = (t) => (c.hold && t.side === 1 && t.kind === 'heavy') || (t.side === 0 && (c.still?.includes(t.kind) || (c.ambush && isAmbush(t.kind))));
  let firstShot = null, firstDeath = null;
  const live = (s) => m.tanks.filter((t) => t.side === s && t.hp > 0);
  while (live(0).length && live(1).length && m.time < MAX_TIME) {
    for (const t of m.tanks) {
      if (t.hp <= 0 || isManual(t.kind) || holds(t) || (t.target !== null && m.tanks.some((o) => o.id === t.target && o.hp > 0))) continue;
      let best = null, bd = Infinity;
      for (const o of m.tanks) {
        if (o.side === t.side || o.hp <= 0) continue;
        const d = Math.hypot(o.x - t.x, o.z - t.z);
        if (d < bd) { bd = d; best = o; }
      }
      if (best) orderAttack(m, t.side, [t.id], best.id);
    }
    stepMatch(m);
    for (const e of drainEvents(m)) {
      if (e.type === 'shot' && firstShot === null) firstShot = m.time;
      if (e.type === 'destroyed' && firstDeath === null) firstDeath = m.time - (firstShot ?? 0);
    }
  }
  const value = [0, 1].map((s) => live(s).reduce((v, t) => v + RULES.cost[t.kind] * t.hp / RULES[t.kind].hp, 0));
  const winner = live(0).length && !live(1).length ? 0 : live(1).length && !live(0).length ? 1 : null;
  return { winner, value, time: m.time, firstDeath };
}

/** `seeds` fights of `c` on `arena`: {win: [% 0, % 1], draw %, value: [mean 0, mean 1], time, firstDeath}. */
export function measure(arena, c, seeds) {
  const win = [0, 0], value = [0, 0];
  let draw = 0, time = 0, firstDeath = Infinity;
  for (let seed = 1; seed <= seeds; seed++) {
    const r = fight(arena, c, seed);
    if (r.winner === null) draw++; else win[r.winner]++;
    value[0] += r.value[0]; value[1] += r.value[1];
    time += r.time;
    if (r.firstDeath !== null) firstDeath = Math.min(firstDeath, r.firstDeath);
  }
  const pct = (n) => Math.round((100 * n) / seeds);
  return { win: win.map(pct), draw: pct(draw), value: value.map((v) => Math.round(v / seeds)), time: time / seeds, firstDeath };
}

/** `level` with the two sides' bases changed over: side 0 starts at the massif base, side 1 at the bay base; the ground, props and scrap stay. */
export function swapBases(level) {
  return {
    ...level,
    bases: level.bases.map((b) => ({ ...b, kind: b.kind === 'bay' ? 'massif' : 'bay' })), // match.js baseOf: side 0's is the 'bay'
  };
}

/**
 * `seeds` bot-against-bot duels (seeds `from` and on) on each of `names`, with `swap` on swapped bases (swapBases): one row
 * per level {name, seeds, swap, wins (by side index), draws, reasons, bought, salvaged, time, median, hqsDown}.
 */
export async function botDuels(seeds, names = LEVELS.map((l) => l.name), { artillery = true, heronRhino = true, tankWorks2 = false, swap = false, from = 1 } = {}) {
  const rows = [];
  for (const name of names) {
    const disk = await loadLevelFromDisk(ROOT, name), level = swap ? swapBases(disk) : disk;
    const wins = [0, 0], reasons = {}, salvaged = [0, 0], bought = [0, 1].map(() => ({ light: 0, heavy: 0, salvage: 0, buggy: 0, mortar: 0, lynx: 0, artillery: 0, howitzer: 0, breaker: 0, airdefence: 0, atgm: 0, jammer: 0, uav: 0 })), volleys = [0, 0];
    let time = 0, hqsDown = 0, draws = 0;
    const lengths = [];
    for (let seed = from; seed < from + seeds; seed++) {
      const m = createMatch(level, buildNavGrid(level), { mode: 'duel', seed });
      const drivers = [0, 1].map((s) => createBotDriver(createBot(s, { seed: seed * 31 + s, artillery, heronRhino })));
      while (!m.result && m.time < RULES.matchTime + 1) {
        for (const d of drivers) d.step(m);
        if (tankWorks2) for (const b of m.structures) if (b.kind === 'tankWorks' && b.built >= 1 && !b.ruin && (b.level ?? 1) < 2) b.level = 2; // until #249: the Rhino's level by hand
        stepMatch(m);
        for (const e of drainEvents(m)) {
          if (e.type === 'queued') bought[e.side][e.kind]++;
          if (e.type === 'salvaged') salvaged[e.side] += e.value;
        }
      }
      if (m.result?.winner === 0 || m.result?.winner === 1) wins[m.result.winner]++;
      else draws++;
      reasons[m.result?.reason ?? 'none'] = (reasons[m.result?.reason ?? 'none'] ?? 0) + 1;
      time += m.time;
      lengths.push(m.time);
      for (const s of [0, 1]) volleys[s] += m.stats[s].volleys ?? 0;
      hqsDown += m.stats.filter((s) => s.hqLostAt != null).length;
    }
    lengths.sort((a, b) => a - b);
    const median = seeds % 2 ? lengths[(seeds - 1) / 2] : (lengths[seeds / 2 - 1] + lengths[seeds / 2]) / 2;
    rows.push({ name, seeds, swap, wins, draws, reasons, bought, volleys, salvaged: salvaged.map((v) => Math.round(v / seeds)), time: time / seeds, median, hqsDown });
  }
  return rows;
}

export function botTable(rows) {
  const pct = (n, of) => `${Math.round((100 * n) / of)} %`;
  const b = (x) => `${x.light} / ${x.heavy} / ${x.salvage} / ${x.mortar} / ${x.lynx} / ${x.artillery} / ${x.howitzer} / ${x.breaker} / ${x.airdefence} / ${x.atgm} / ${x.jammer} / ${x.uav}`;
  return [
    '| level | wins 0 / 1 | win share 0 / 1 | draws | share of the decided 0 / 1 | reasons | base-kill share | HQs down | length s, mean / median | bought light / heavy / salvage / Beetle / Lynx / Scorpion / Heron / Rhino / Mantis / Viper / Bat / Kestrel, side 0 | side 1 | Scorpion volleys 0 / 1 | money salvaged per duel, side 0 / 1 |',
    '|---|---|---|---|---|---|---|---|---|---|---|---|---|---|',
    ...rows.map((r) => `| ${r.name}${r.swap ? ' (bases swapped)' : ''} | ${r.wins[0]} / ${r.wins[1]} | ${pct(r.wins[0], r.seeds)} / ${pct(r.wins[1], r.seeds)} | ${r.draws} | ${r.wins.map((w) => `${((100 * w) / Math.max(1, r.wins[0] + r.wins[1])).toFixed(1)} %`).join(' / ')} | ${Object.entries(r.reasons).map(([k, v]) => `${k} ${v}`).join(', ')} | ${pct(r.reasons.base ?? 0, r.seeds)} | ${r.hqsDown} | ${r.time.toFixed(0)} / ${r.median.toFixed(0)} | ${b(r.bought[0])} | ${b(r.bought[1])} | ${r.volleys[0]} / ${r.volleys[1]} | ${r.salvaged[0]} / ${r.salvaged[1]} |`),
  ].join('\n');
}

// The Bat's trial (issue #264; wiki Spec-2026-12-17-viper-and-kestrel-design, "Trial fights"): a defended point of 3 Badgers and 2 Hornets
// (850K) with power (a Plant behind them, out of the circle), sometimes with two guards in front of them. The attacker (side 0) starts
// BAT_START m in front and buys about 600K with and without a Bat. Win: all five turrets destroyed within BAT_TIME s. Its armed units go for the
// nearest live turret, or a guard they see that is nearer, and turn to a guard they see in their range (as the bot's focus fire; `focus: false`: they keep their turret); its Bat follows behind them and charges on the turrets' middle once its units are
// near, by the computer's rules (bot_jammer.js: PUSH of armed worth within NEAR m of the aim, or three quarters of what still lives when less
// is left; it stands at reach - STAND m on the line from the aim through its units, BEHIND m behind them). The guards fight what they see; while
// a ring charges they go for the Bat: an attack when they see it, else a move to the ring's shimmer point (what a defender is told).
export const BAT_ROWS = [
  { name: '6 Jackals', units: lights(6) },
  { name: 'Bat, 4 Jackals, Hare', units: ['jammer', ...lights(4), 'buggy'] },
  { name: '2 Bisons, Jackal', units: [...heavies(2), 'light'] },
  { name: 'Bat, 2 Bisons, Hare', units: ['jammer', ...heavies(2), 'buggy'] },
];
/** The controls: the same armies with a Bat that never charges (what the blackout itself is worth, at the same money). */
export const BAT_QUIET = BAT_ROWS.filter((r) => r.units.includes('jammer')).map((r) => ({ ...r, name: `${r.name}, Bat quiet`, charge: false }));
export const BAT_GUARDS = [{ name: 'none', units: [] }, { name: '2 Jackals', units: lights(2) }, { name: '2 Beetles', units: ['mortar', 'mortar'] }];
export const BAT_TIME = 150; // seconds the attacker has
const BAT_START = 150; // metres from the turrets' middle to the attacker's line
const POINT = [['gunTurret', -6, -16], ['gunTurret', -6, 0], ['gunTurret', -6, 16], ['rocketTurret', 8, -9], ['rocketTurret', 8, 9]]; // metres from the point, x towards the defender
const ARMED = (t) => t.hp > 0 && RULES[t.kind].range > 0;
const worth = (units) => units.reduce((v, k) => v + RULES.cost[k], 0);

/** One seeded fight of attacker row `row` against the point with guards `guard` (`onStep(match, turrets)` after each step, for a look inside; `focus`: see above): {win, time, damage (to the turrets), left, leftNoBat, bat: lives | null, charges, broken, pulses}. */
export function batFight(arena, row, guard, seed, { onStep = null, focus = true } = {}) {
  const m = createMatch(arena.level, buildNavGrid(arena.level), { mode: 'sandbox', seed, scrap: false });
  const jitter = mulberry32(seed * 7919 + 29);
  m.tanks = []; m.money = [1e9, 1e9];
  const px = arena.x + 40, pz = arena.z;
  const put = (kind, x, z) => { const b = addStructure(m, 1, kind, footprint(arena.level, kind, x, z, 0), { cost: 0, buildTime: 1 }); b.built = 1; b.hp = structureMaxHp(b); b.seen[0] = true; return b; }; // the attacker knows the point
  const plant = put('plant', px + 50, pz);
  const turrets = POINT.map(([kind, dx, dz]) => put(kind, px + dx, pz + dz));
  for (const t of turrets) joinCable(m, startCable(m, 1, plant.id, [{ x: plant.x, z: plant.z }, { x: t.x, z: t.z }]), t.id);
  const line = (side, kinds, x0, dir) => {
    let y = -kinds.reduce((v, k) => v + GAP[k], -GAP[kinds[0]]) / 2;
    for (const kind of kinds) {
      const back = kind === 'jammer' ? 12 : 0; // the Bat starts behind the line
      m.tanks.push(createTank({ id: m.nextId++, side, kind, x: x0 - dir * back + (jitter() * 2 - 1) * JITTER, z: pz + (kind === 'jammer' ? 0 : y) + (jitter() * 2 - 1) * JITTER, heading: dir > 0 ? 0 : Math.PI }));
      if (kind !== 'jammer') y += GAP[kind];
    }
  };
  line(0, row.units, px - BAT_START, 1);
  if (guard.units.length) line(1, guard.units, px - 22, -1);
  stepMatch(m); drainEvents(m); // power flows
  const bat = m.tanks.find((t) => t.kind === 'jammer') ?? null;
  const R = RULES.jammer;
  let charges = 0, broken = 0, pulses = 0, goal = null, movedAt = -Infinity;
  const enemies = (t) => m.tanks.filter((o) => o.side !== t.side && o.hp > 0);
  const nearest = (t, list) => { let best = null, bd = Infinity; for (const o of list) { const d = Math.hypot(o.x - t.x, o.z - t.z); if (d < bd) { bd = d; best = o; } } return best; };
  const liveTurrets = () => turrets.filter((b) => !b.ruin && b.hp > 0);
  while (liveTurrets().length && m.tanks.some((t) => t.side === 0 && ARMED(t)) && m.time < BAT_TIME) {
    const ring = (m.blackouts ?? []).find((b) => b.side === 0 && b.state === 'charge') ?? null;
    for (const t of m.tanks) {
      if (!ARMED(t)) continue;
      if (t.side === 1) { // a guard
        if (ring) {
          const b = m.tanks.find((o) => o.id === ring.bat);
          if (b && seesTank(m, 1, b)) { if (t.target !== b.id) orderAttack(m, 1, [t.id], b.id); }
          else if (!t.path || Math.hypot(t.dest?.x - ring.hx, t.dest?.z - ring.hz) > 4) { if (t.target === null || t.chaseGoal !== ring.id) { orderMove(m, 1, [t.id], ring.hx, ring.hz); t.chaseGoal = ring.id; } }
          continue;
        }
        if (t.target !== null && m.tanks.some((o) => o.id === t.target && o.hp > 0)) continue;
        const e = nearest(t, enemies(t).filter((o) => seesTank(m, 1, o)));
        if (e) orderAttack(m, 1, [t.id], e.id);
        continue;
      }
      if (t.target !== null && m.tanks.some((o) => o.id === t.target && o.hp > 0)) continue; // on a guard
      const live = liveTurrets(), g = nearest(t, enemies(t).filter((o) => seesTank(m, 0, o)));
      const onTurret = t.target !== null && live.some((b) => b.id === t.target);
      if (focus && g && Math.hypot(g.x - t.x, g.z - t.z) <= RULES[t.kind].range) { orderAttack(m, 0, [t.id], g.id); continue; } // a guard in range first (as the bot's focus fire)
      if (onTurret) continue;
      const b = nearest(t, live);
      const pick = g && (!b || Math.hypot(g.x - t.x, g.z - t.z) < Math.hypot(b.x - t.x, b.z - t.z)) ? g : b;
      if (pick) orderAttack(m, 0, [t.id], pick.id);
    }
    if (bat && bat.hp > 0 && !bat.charging && row.charge !== false) { // the attacker's Bat, by the computer's rules (`charge: false`: a Bat that stays quiet at the start, the control)
      const aim = aimAt(liveTurrets());
      let near = 0, follow = 0, all = 0, mx = 0, mz = 0;
      for (const t of m.tanks) {
        if (t.side !== 0 || !ARMED(t)) continue;
        const c = RULES.cost[t.kind], d = Math.hypot(t.x - aim.x, t.z - aim.z);
        all += c; mx += t.x * c; mz += t.z * c;
        if (d <= NEAR) near += c;
        follow += c;
      }
      if (near >= Math.min(PUSH, 0.75 * all) && !(bat.recharge > 0) && !bat.path && Math.hypot(bat.x - aim.x, bat.z - aim.z) <= R.reach - 0.5) orderBlackout(m, 0, bat.id, aim.x, aim.z);
      else if (follow > 0 && m.time - movedAt >= 1) {
        const cx = mx / follow, cz = mz / follow, d = Math.hypot(cx - aim.x, cz - aim.z) || 1, back = d >= R.reach - 1 ? d + BEHIND : Math.max(R.reach - STAND, Math.min(d + BEHIND, R.reach - 1)); // as bot_jammer.js
        const p = { x: aim.x + (cx - aim.x) / d * back, z: aim.z + (cz - aim.z) / d * back };
        if (Math.hypot(bat.x - p.x, bat.z - p.z) > 6 && (!goal || !bat.path || Math.hypot(goal.x - p.x, goal.z - p.z) > 8)) { orderMove(m, 0, [bat.id], p.x, p.z); goal = p; movedAt = m.time; }
      }
    }
    stepMatch(m);
    for (const e of drainEvents(m)) {
      if (e.type === 'blackoutCharge' && e.side === 0) charges++;
      if (e.type === 'blackoutPulse' && e.side === 0) pulses++;
      if (e.type === 'blackoutBroken' && e.side === 0 && e.hit) broken++;
    }
    onStep?.(m, turrets);
  }
  const val = (t) => RULES.cost[t.kind] * t.hp / RULES[t.kind].hp;
  const left = m.tanks.filter((t) => t.side === 0 && t.hp > 0).reduce((v, t) => v + val(t), 0);
  const damage = turrets.reduce((v, b) => v + structureMaxHp(b) - Math.max(0, b.hp), 0);
  return { win: liveTurrets().length === 0, time: m.time, damage, left, leftNoBat: left - (bat && bat.hp > 0 ? val(bat) : 0), bat: bat ? bat.hp > 0 : null, charges, broken, pulses };
}

/** `seeds` fights per row and guard: [{row, guard, money, win %, damage, left, leftNoBat (means), batLives %, charges, broken, pulses (sums)}]. */
export function batTrial(arena, seeds, rows = BAT_ROWS, guards = BAT_GUARDS, { focus = true } = {}) {
  const out = [];
  for (const guard of guards) {
    for (const row of rows) {
      const r = { row: row.name, guard: guard.name, money: worth(row.units), win: 0, damage: 0, left: 0, leftNoBat: 0, batLives: 0, charges: 0, broken: 0, pulses: 0, hasBat: row.units.includes('jammer') };
      for (let seed = 1; seed <= seeds; seed++) {
        const f = batFight(arena, row, guard, seed, { focus });
        r.win += f.win ? 1 : 0; r.damage += f.damage; r.left += f.left; r.leftNoBat += f.leftNoBat; r.batLives += f.bat ? 1 : 0;
        r.charges += f.charges; r.broken += f.broken; r.pulses += f.pulses;
      }
      r.win = Math.round(100 * r.win / seeds); r.damage = Math.round(r.damage / seeds); r.left = Math.round(r.left / seeds); r.leftNoBat = Math.round(r.leftNoBat / seeds); r.batLives = Math.round(100 * r.batLives / seeds);
      out.push(r);
    }
  }
  return out;
}

export function batTable(rows, seeds) {
  const k = (v) => `${Math.round(v / 1000)}K`;
  return [
    `The Bat's trial: 3 Badgers and 2 Hornets with power; win = all five destroyed within ${BAT_TIME} s; ${seeds} fights per row`,
    '| guard | attacker | money | won | turret damage | left | left without the Bat | Bat lives | charges / pulses / broken by a hit |',
    '|---|---|---|---|---|---|---|---|---|',
    ...rows.map((r) => `| ${r.guard} | ${r.row} | ${k(r.money)} | ${r.win} % | ${r.damage} | ${k(r.left)} | ${k(r.leftNoBat)} | ${r.hasBat ? `${r.batLives} %` : '-'} | ${r.hasBat ? `${r.charges} / ${r.pulses} / ${r.broken}` : '-'} |`),
  ].join('\n');
}

/** The value after `flag` in `argv`, or null. */
const argAfter = (argv, flag) => { const i = argv.indexOf(flag); return i >= 0 && i + 1 < argv.length ? argv[i + 1] : null; };

/** ` (+3)`: the change of `now` against `was` (rounded to `digits`), or '' without a baseline row. */
function delta(now, was, digits = 0) {
  if (was === undefined) return '';
  const d = Number((now - was).toFixed(digits));
  return ` (${d > 0 ? '+' : ''}${d.toFixed(digits)})`;
}

async function main() {
  const argv = process.argv.slice(2);
  if (argv[0] === '--bat') { // the Bat's trial (issue #264)
    const seeds = Number(argv[1]) || 20, arena = (await arenas())[0];
    const focus = !argv.includes('--no-focus');
    return console.log(`${focus ? '' : '(--no-focus: the attackers keep their turret target when a guard comes in range)\n'}${batTable(batTrial(arena, seeds, argv.includes('--quiet') ? [...BAT_ROWS, ...BAT_QUIET] : BAT_ROWS, BAT_GUARDS, { focus }), seeds)}`);
  }
  if (argv[0] === '--bots') {
    const names = argAfter(argv, '--level')?.split(',');
    return console.log(botTable(await botDuels(Number(argv[1]) || 8, names, { artillery: !argv.includes('--no-artillery'), heronRhino: !argv.includes('--no-heron-rhino'), tankWorks2: argv.includes('--tank-works-2'), swap: argv.includes('--swap'), from: Number(argAfter(argv, '--from')) || 1 })));
  }
  if (argv[0] === '--drones') {
    const seeds = Number(argv[1]) || 24, arena = (await arenas())[0];
    console.log(`seeds ${seeds}, ${arena.name}`);
    console.log('| case | destroyed % | time s | strikes | shot down |');
    console.log('|---|---|---|---|---|');
    for (const c of DRONE_CASES) {
      const r = droneMeasure(arena, c, seeds);
      console.log(`| ${c.name} | ${r.destroyed} | ${r.time === null ? '-' : r.time.toFixed(0)} | ${r.strikes.toFixed(1)} | ${r.down.toFixed(1)} |`);
    }
    return;
  }
  if (argv.includes('--baseline') && !argAfter(argv, '--baseline')) throw new Error('--baseline needs a file: node tools/balance.mjs [seeds] --baseline <file.json>');
  const baselineFile = argAfter(argv, '--baseline');
  const seeds = Number(argv.find((a, i) => /^\d+$/.test(a) && argv[i - 1] !== '--baseline')) || 40;
  const baseline = baselineFile && fs.existsSync(baselineFile) ? JSON.parse(fs.readFileSync(baselineFile, 'utf8')) : null;
  if (baseline && baseline.seeds !== seeds) console.log(`(the baseline has ${baseline.seeds} seeds, this run ${seeds}: the changes mix seed noise in)`);
  const t0 = performance.now();
  console.log(`seeds ${seeds}; win % side 0 / side 1 (draw), value left 0 / 1, mean length, quickest first death${baseline ? `; (change against ${baselineFile})` : ''}`);
  console.log('| arena | case | win 0 | win 1 | draw | left 0 | left 1 | length s | first death s |');
  console.log('|---|---|---|---|---|---|---|---|---|');
  const rows = {};
  for (const arena of await arenas()) {
    for (const c of CASES) {
      const r = measure(arena, c, seeds), key = `${arena.name} | ${c.name}`, b = baseline?.rows[key];
      rows[key] = { win: r.win, draw: r.draw, value: r.value, time: r.time, firstDeath: Number.isFinite(r.firstDeath) ? r.firstDeath : null };
      console.log(`| ${arena.name} | ${c.name} | ${r.win[0]}${delta(r.win[0], b?.win[0])} | ${r.win[1]}${delta(r.win[1], b?.win[1])} | ${r.draw}${delta(r.draw, b?.draw)} | ${r.value[0]} | ${r.value[1]} | ${r.time.toFixed(1)}${delta(r.time, b?.time, 1)} | ${Number.isFinite(r.firstDeath) ? r.firstDeath.toFixed(1) : '-'} |`);
    }
  }
  if (baselineFile && !baseline) {
    fs.writeFileSync(baselineFile, `${JSON.stringify({ seeds, rows }, null, 1)}\n`);
    console.log(`(baseline written to ${baselineFile})`);
  }
  console.log(`(${((performance.now() - t0) / 1000).toFixed(1)} s)`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
