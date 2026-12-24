// The Armadillo's trial fights (issue #431; wiki Spec-2026-12-23-armadillo-design, "Trial fights to pass"), in the real sim on the live level, seeded, half of them
// with the sides changed over. The goals were written down before the first run.
//   node tools/armadillo_trials.mjs [hold|answer|attack|road|hq|enemyhq|pass|column|all|duels] [seeds, default 40] [first seed, default 1] [only, e.g. light,heavy]
//   hold     three (210K) or four (280K) stand dug in and get no orders; the enemy comes for about the same money (the money is printed: whole units)
//   answer   four dug in against what a player should answer with: Beetles or a Heron with a Hare that spots, one Bison, two Bisons, a Rhino, a Scorpion, Kestrels
//   attack   both sides attack each other (duel_matrix.mjs duel): it must drive, dig and fire
//   road     three on the road, ordered past, meet the enemy: helpless while they drive
//   hq       a row before its own HQ: four Armadillos and two Jackals, or five Jackals, against the same attackers for 120 s
//   enemyhq  four from 40 m at an enemy HQ with only its launcher, and three Jackals to compare
//   pass     the enemy is ordered at the HQ past three dug in at the middle crossing: who comes nearer than its own range + 5 m
//   duels    whole matches between two computers, both with a loadout of six; `none`, `one` (side seed % 2 has the Armadillo in the Gecko's place) and `both` (not in `all`)
//   column   five own Bisons ordered through a dug-in row of four, through four idle Jackals, and with nobody there
// P='{"hp":80,"row":{"light":1}}' changes RULES.picket and its row of the damage table for one run.

import { pathToFileURL } from 'node:url';
import { buildNavGrid, nearestDrivable } from '../src/world/navgrid.js';
import { createTank } from '../src/sim/drive.js';
import { baseOf, createMatch, drainEvents, orderMove, stepMatch } from '../src/sim/match.js';
import { orderAttack } from '../src/sim/combat.js';
import { orderDeploy } from '../src/sim/deploy.js';
import { orderDrone } from '../src/sim/uav.js';
import { hqOf } from '../src/sim/structures.js';
import { hqGap } from '../src/sim/hq.js';
import { mulberry32 } from '../src/sim/rng.js';
import { RULES } from '../src/sim/rules.js';
import { DEFAULT_LEVEL } from '../src/net/levels.js';
import { createBot, createBotDriver } from '../src/sim/bot.js';
import { NAME, countFor, duel, levelArena } from './duel_matrix.mjs';
import { GAP } from './balance.mjs';

const ID = 'picket', START = 90, SPOTTER = 62, THINK = 0.5; // metres to the enemy at the start, to its spotter; seconds between two orders of a player
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const live = (m, s) => m.tanks.filter((t) => t.side === s && t.hp > 0);
const nearest = (t, list) => list.reduce((b, o) => (b && dist(b, t) <= dist(o, t) ? b : o), null);
const money = (spec) => spec.reduce((s, [k, n]) => s + n * RULES.cost[k], 0);
const say = (spec) => spec.map(([k, n]) => `${n} ${NAME[k] ?? k}`).join(' + ');
const newMatch = (arena, seed, mode = 'sandbox') => { const m = createMatch(arena.level, buildNavGrid(arena.level), { mode, seed }); m.tanks = []; return m; };

function put(m, arena, side, kind, x, z, heading, dug) {
  const p = nearestDrivable(m.nav, x, z, 30, arena.region ?? 0) ?? { x, z }, t = createTank({ id: m.nextId++, side, kind, x: p.x, z: p.z, heading });
  if (dug) { t.deploy = 2; t.unfold = 1; }
  m.tanks.push(t);
  return t;
}
/** `n` of `kind` in rows of five round (cx, cz), facing (fx, fz). */
function group(m, arena, side, kind, n, cx, cz, fx, fz, jitter, dug = false, gap = GAP[kind] ?? 9) {
  return Array.from({ length: n }, (_, i) => {
    const row = Math.floor(i / 5), inRow = Math.min(5, n - row * 5), a = (i % 5 - (inRow - 1) / 2) * gap, b = row * gap;
    return put(m, arena, side, kind, cx - fz * a - fx * b + jitter() * 2 - 1, cz + fx * a - fz * b + jitter() * 2 - 1, Math.atan2(fz, fx), dug);
  });
}
/** Every unit of `mine` that can fire at one of `foes`, or at `last`, is ordered at the nearest. */
function hunt(m, side, mine, foes, last = null) {
  for (const t of mine) {
    if (t.hp <= 0) continue;
    const f = nearest(t, foes) ?? last;
    if (!f || t.target === f.id || (t.target !== null && foes.some((o) => o.id === t.target))) continue;
    orderAttack(m, side, [t.id], f.id);
  }
}

/** `n` dug in (side 1) without orders; `spec` [[kind, count]] comes from START m; a Hare stands off as a spotter, a Scorpion deploys, a Kestrel sends its drones. */
export function hold(arena, n, spec, seed, limit = 240) {
  const m = newMatch(arena, seed), j = mulberry32(seed * 7919 + 53), s = arena.spots[seed % arena.spots.length], d = seed % 2 ? -1 : 1, fx = d * s.dx, fz = d * s.dz;
  group(m, arena, 1, ID, n, s.x, s.z, fx, fz, j, true);
  let back = 0;
  const spots = spec.some(([k]) => ['mortar', 'howitzer', 'artillery'].includes(k)), att = [];
  for (const [kind, count] of spec) {
    const off = kind === 'buggy' && spots ? SPOTTER : kind === 'artillery' || kind === 'uav' ? 78 : START + back;
    const g = group(m, arena, 0, kind, count, s.x + fx * off, s.z + fz * off, -fx, -fz, j);
    if (kind === 'artillery') orderDeploy(m, 0, g.map((t) => t.id), true);
    if (off !== SPOTTER) { back += 9; if (kind !== 'artillery' && kind !== 'uav') att.push(...g); }
  }
  let next = 0;
  while (live(m, 0).length && live(m, 1).length && m.time < limit) {
    if (m.time >= next) {
      next = m.time + THINK;
      const foes = live(m, 1);
      hunt(m, 0, att, foes);
      if (m.tanks.some((t) => t.kind === 'uav' && t.aboard > 0)) orderDrone(m, 0, { x: foes[0].x, z: foes[0].z, target: foes[0].id });
    }
    stepMatch(m); drainEvents(m);
  }
  const a = live(m, 0).length, b = live(m, 1).length;
  return { winner: b && !a ? 1 : a && !b ? 0 : null, time: m.time, left: [a, b] };
}

/** Three driving past the enemy, which stands at the side of their road 40 m on: {winner}. */
export function road(arena, kind, count, seed) {
  const m = newMatch(arena, seed), j = mulberry32(seed * 7919 + 61), s = arena.spots[seed % arena.spots.length], d = seed % 2 ? -1 : 1, fx = d * s.dx, fz = d * s.dz;
  const mine = group(m, arena, 1, ID, 3, s.x - fx * 30, s.z - fz * 30, fx, fz, j), foes = group(m, arena, 0, kind, count, s.x + fx * 40, s.z + fz * 40, -fx, -fz, j);
  orderMove(m, 1, mine.map((t) => t.id), s.x + fx * 90, s.z + fz * 90);
  while (live(m, 0).length && live(m, 1).length && m.time < 120) { hunt(m, 0, foes, live(m, 1)); stepMatch(m); drainEvents(m); }
  const a = live(m, 0).length, b = live(m, 1).length;
  return { winner: b && !a ? 1 : a && !b ? 0 : null };
}

/** `def` stands before its own HQ, `att` comes from 100 m, first at the units, then at the HQ, for `secs`: {hq: health it lost, row: seconds until the last Armadillo fell or null} */
export function atHome(arena, def, att, seed, secs = 120) {
  const m = newMatch(arena, seed, 'duel'), j = mulberry32(seed * 7919 + 91), side = seed % 2, a = baseOf(arena.level, 1 - side), d = baseOf(arena.level, side), l = dist(a, d), fx = (a.x - d.x) / l, fz = (a.z - d.z) / l;
  const hq = hqOf(m, side), full = hq.hp, D = [], A = [];
  hq.seen[1 - side] = true;
  let back = 0, row = null;
  for (const [k, n] of def) { D.push(...group(m, arena, side, k, n, d.x + fx * (30 - back), d.z + fz * (30 - back), fx, fz, j, k === ID)); back += 10; }
  back = 0;
  for (const [k, n] of att) { A.push(...group(m, arena, 1 - side, k, n, d.x + fx * (100 + back), d.z + fz * (100 + back), -fx, -fz, j)); back += 8; }
  while (m.time < secs && hq.hp > 0 && A.some((t) => t.hp > 0)) {
    hunt(m, 1 - side, A, D.filter((t) => t.hp > 0), hq);
    stepMatch(m); drainEvents(m);
    if (row === null && D.some((t) => t.kind === ID) && !D.some((t) => t.kind === ID && t.hp > 0)) row = m.time;
  }
  return { hq: full - Math.max(0, hq.hp), row, fell: hq.hp <= 0 };
}

/** `n` of `kind` from 40 m at an enemy HQ with only its launcher, until they are dead or 300 s: the share of its health it keeps. */
export function enemyHq(arena, kind, n, seed) {
  const m = newMatch(arena, seed, 'duel'), side = seed % 2, a = hqOf(m, side), e = hqOf(m, 1 - side), full = e.hp, d = dist(a, e), fx = (e.x - a.x) / d, fz = (e.z - a.z) / d;
  const mine = group(m, arena, side, kind, n, e.x - fx * 40, e.z - fz * 40, fx, fz, mulberry32(seed));
  while (mine.some((t) => t.hp > 0) && e.hp > 0 && m.time < 300) { for (const t of mine) if (t.hp > 0 && t.target !== e.id) orderAttack(m, side, [t.id], e.id); stepMatch(m); drainEvents(m); }
  return { keeps: Math.max(0, e.hp) / full, left: mine.filter((t) => t.hp > 0).length };
}

/** Three dug in at the middle crossing, the enemy ordered at the HQ behind them: how many come within reach of it. */
export function pass(arena, kind, count, seed) {
  const m = newMatch(arena, seed, 'duel'), j = mulberry32(seed * 7919 + 71), s = arena.spots[1], def = seed % 2, att = 1 - def, a = baseOf(arena.level, att), hq = hqOf(m, def);
  const sgn = (a.x - s.x) * s.dx + (a.z - s.z) * s.dz > 0 ? 1 : -1, fx = sgn * s.dx, fz = sgn * s.dz, got = new Set();
  hq.seen[att] = true;
  const own = group(m, arena, def, ID, 3, s.x, s.z, fx, fz, j, true, 12), foes = group(m, arena, att, kind, count, s.x + fx * 55, s.z + fz * 55, -fx, -fz, j);
  while (foes.some((t) => t.hp > 0 && !got.has(t.id)) && m.time < 120) {
    for (const t of foes) if (t.hp > 0 && t.target !== hq.id) orderAttack(m, att, [t.id], hq.id);
    stepMatch(m); drainEvents(m);
    for (const t of foes) if (t.hp > 0 && hqGap(hq, t.x, t.z) < RULES[kind].range + 5) got.add(t.id);
  }
  return { past: got.size, own: own.filter((t) => t.hp > 0).length };
}

/** Five own Bisons ordered 80 m on, through a row of four of kind `row` (Armadillos dug in), or none: {time until all stand there (null: not in 120 s)} */
export function column(arena, row, seed) {
  const m = newMatch(arena, seed), j = mulberry32(seed * 7919 + 31), s = arena.spots[seed % arena.spots.length], d = seed % 2 ? -1 : 1, fx = d * s.dx, fz = d * s.dz;
  const own = row ? group(m, arena, 0, row, 4, s.x, s.z, fx, fz, j, row === ID, 8) : [];
  const bisons = group(m, arena, 0, 'heavy', 5, s.x - fx * 40, s.z - fz * 40, fx, fz, j), ids = bisons.map((t) => t.id);
  orderMove(m, 0, ids, s.x + fx * 40, s.z + fz * 40);
  while (m.time < 120 && bisons.some((t) => t.path || t.speed > 0 || m.time < 1)) { stepMatch(m); drainEvents(m); }
  return { time: m.time, there: bisons.filter((t) => (t.x - s.x) * fx + (t.z - s.z) * fz > 15).length, moved: row && own.some((t) => t.deploy !== 2) };
}

const ALIKE = { light: [210, 3], lynx: [210, 3], buggy: [210, 3], laser: [210, 3], raider: [210, 3], mortar: [210, 3], atgm: [280, 4] };
const ANSWERS = [[['mortar', 2], ['buggy', 1]], [['mortar', 3], ['buggy', 1]], [['howitzer', 1], ['buggy', 1]], [['heavy', 1]], [['heavy', 1], ['buggy', 1]], [['heavy', 2]], [['breaker', 1]], [['artillery', 1], ['buggy', 1]], [['uav', 1], ['buggy', 1]], [['raider', 4]], [['light', 3]], [['light', 2], ['mortar', 1]]];

/** One whole match between two computers: {winner, time, reason, bought: [n, n] Armadillos, whole: the most dug in at once}. */
function whole(arena, seed, who) {
  const six = ['buggy', 'light', 'mortar', 'lynx', 'heavy', 'laser'], other = six.map((k) => (k === 'laser' ? ID : k));
  const loadouts = [0, 1].map((s) => (who === 'both' || (who === 'one' && s === seed % 2) ? other : six));
  const m = createMatch(arena.level, buildNavGrid(arena.level), { mode: 'duel', seed, loadouts }), drivers = [0, 1].map((s) => createBotDriver(createBot(s, { seed: seed * 31 + s })));
  const bought = [0, 0]; let most = 0;
  while (!m.result && m.time < RULES.matchTime + 1) {
    for (const d of drivers) d.step(m);
    stepMatch(m);
    for (const e of drainEvents(m)) if (e.type === 'queued' && e.kind === ID) bought[e.side]++;
    most = Math.max(most, m.tanks.filter((t) => t.kind === ID && t.deploy === 2 && t.hp > 0).length);
  }
  return { winner: m.result?.winner ?? null, time: m.time, reason: m.result?.reason ?? 'none', bought, most };
}

export async function main([what = 'all', count = '40', first = '1', only = ''] = []) {
  if (process.env.P) { const { row, ...rest } = JSON.parse(process.env.P); Object.assign(RULES[ID], rest); Object.assign(RULES.damageTable[ID], row); }
  const seeds = Array.from({ length: +count }, (_, i) => i + +first), on = (k) => what === 'all' || what === k, arena = await levelArena(DEFAULT_LEVEL);
  const want = only ? only.split(',') : null, pct = (r, w) => Math.round((100 * r.filter((x) => x.winner === w).length) / r.length), mean = (r, f) => r.reduce((a, x) => a + f(x), 0) / r.length;
  const out = (name, value, goal = '', ok = null) => console.log(`${ok === null ? '    ' : ok ? 'ok  ' : 'MISS'} ${name}: ${value}${goal && ` (goal: ${goal})`}`);
  if (on('hold')) for (const [kind, [budget, n]] of Object.entries(ALIKE)) {
    if (want && !want.includes(kind)) continue;
    const spec = [[kind, countFor(kind, (budget + 10) * 1000)]], r = seeds.map((s) => hold(arena, n, spec, s)), won = pct(r, 1);
    const [lo, hi] = { light: [50, 95], lynx: [50, 100], buggy: [70, 100], laser: [60, 100], raider: [40, 95] }[kind] ?? [];
    out(`hold ${n} (${n * 70}K) v ${say(spec)} (${money(spec) / 1000}K)`, `wins ${won} %, loses ${pct(r, 0)} %, ${mean(r, (x) => x.time).toFixed(0)} s, ${mean(r, (x) => x.left[1]).toFixed(1)} left`, lo === undefined ? '' : `${lo} to ${hi} %`, lo === undefined ? null : won >= lo && won <= hi);
  }
  if (on('answer')) for (const [i, spec] of ANSWERS.entries()) {
    if (want && !want.includes(String(i))) continue;
    const r = seeds.map((s) => hold(arena, 4, spec, s)), lost = pct(r, 0), t = mean(r, (x) => x.time), must = [1, 2, 4, 5].includes(i);
    out(`answer 4 (280K) v ${say(spec)} (${money(spec) / 1000}K)`, `the answer wins ${lost} %, loses ${pct(r, 1)} %, ${t.toFixed(0)} s, ${mean(r, (x) => x.left[0]).toFixed(1)} left`, must ? 'at least 80 %, in at most 90 s' : '', must ? lost >= 80 && t <= 90 : null);
  }
  if (on('attack')) for (const kind of ['light', 'heavy', 'buggy', 'mortar', 'lynx', 'atgm', 'laser', 'raider', 'howitzer', 'breaker']) {
    if (want && !want.includes(kind)) continue;
    const r = seeds.map((s) => duel(arena, [ID, kind], s, 420000)), won = pct(r, 0), max = { light: 40, heavy: 40, lynx: 50 }[kind];
    out(`attack ${kind === 'heavy' ? 440 : 420}K v ${NAME[kind]}`, `wins ${won} %, loses ${pct(r, 1)} %`, max ? `at most ${max} %` : '', max ? won <= max : null);
  }
  if (on('road')) for (const [kind, n] of [['light', 2], ['lynx', 2], ['buggy', 3], ['laser', 3], ['raider', 3]]) {
    const r = seeds.map((s) => road(arena, kind, n, s)), lost = pct(r, 0), min = { light: 80, lynx: 80 }[kind];
    out(`road 3 (210K) v ${n} ${NAME[kind]} (${n * RULES.cost[kind] / 1000}K)`, `loses ${lost} %, wins ${pct(r, 1)} %`, min ? `loses at least ${min} %` : '', min ? lost >= min : null);
  }
  if (on('hq')) for (const [name, att] of Object.entries({ mixed: [['heavy', 1], ['light', 2], ['mortar', 2], ['buggy', 1]], jackals: [['light', 6]], bisons: [['heavy', 3]], siege: [['howitzer', 1], ['light', 3], ['buggy', 1]] })) {
    if (want && !want.includes(name)) continue;
    const res = [[[ID, 4], ['light', 2]], [['light', 5]]].map((def) => [def, seeds.map((s) => atHome(arena, def, att, s))]);
    for (const [def, r] of res) {
      const rows = r.filter((x) => x.row !== null), own = def[0][0] === ID, broken = Math.round((100 * rows.length) / r.length), t = rows.length ? rows.reduce((a, x) => a + x.row, 0) / rows.length : 0;
      out(`hq ${say(def)} (${money(def) / 1000}K) v ${say(att)} (${money(att) / 1000}K)`, `the HQ loses ${mean(r, (x) => x.hq).toFixed(0)}, falls ${Math.round(100 * mean(r, (x) => +x.fell))} %${own ? `, the row is broken in ${broken} % after ${t.toFixed(0)} s` : ''}`,
        own && name !== 'jackals' ? 'broken in at least 70 %, within 75 s' : '', own && name !== 'jackals' ? broken >= 70 && t <= 75 : null);
    }
  }
  if (on('enemyhq')) for (const [kind, n] of [[ID, 4], ['light', 3]]) {
    const r = seeds.map((s) => enemyHq(arena, kind, n, s)), keeps = Math.round(100 * mean(r, (x) => x.keeps));
    out(`enemyhq ${n} ${NAME[kind]}`, `it keeps ${keeps} %, ${mean(r, (x) => x.left).toFixed(1)} left`, kind === ID ? 'at least 85 %' : '', kind === ID ? keeps >= 85 : null);
  }
  if (on('pass')) for (const [kind, n] of [['light', 2], ['lynx', 2], ['buggy', 3], ['laser', 3], ['heavy', 1]]) {
    const r = seeds.map((s) => pass(arena, kind, n, s));
    out(`pass 3 dug in v ${n} ${NAME[kind]}`, `${mean(r, (x) => x.past).toFixed(1)} of ${n} get past, ${mean(r, (x) => x.own).toFixed(1)} of 3 left`);
  }
  if (what === 'duels') for (const who of want ?? ['none', 'one', 'both']) {
    const r = seeds.map((s) => whole(arena, s, who)), t = r.map((x) => x.time).sort((a, b) => a - b), has = r.filter((x, i) => x.winner === seeds[i] % 2).length, why = {};
    for (const x of r) why[x.reason] = (why[x.reason] ?? 0) + 1;
    out(`duels ${who}`, `${who === 'one' ? `the side with it wins ${Math.round((100 * has) / r.length)} %, ` : ''}${(mean(r, (x) => x.time) / 60).toFixed(1)} min on average, median ${(t[t.length >> 1] / 60).toFixed(1)}, ${mean(r, (x) => x.bought[0] + x.bought[1]).toFixed(1)} bought a match, at most ${Math.max(...r.map((x) => x.most))} dug in at once, ${JSON.stringify(why)}`);
  }
  if (on('column')) {
    const [none, idle, dug] = [null, 'light', ID].map((row) => seeds.map((x) => column(arena, row, x))), all = (r) => `${mean(r, (x) => x.there).toFixed(1)} of 5 in ${mean(r, (x) => x.time).toFixed(0)} s`;
    out('column 5 Bisons through 4 dug in', `${all(dug)}; through four idle Jackals ${all(idle)}, with nobody there ${all(none)}`, 'at most half a Bison fewer than through idle Jackals', mean(dug, (x) => x.there) >= mean(idle, (x) => x.there) - 0.5);
  }
  console.log(`${seeds.length} fights each from seed ${first} on ${DEFAULT_LEVEL}; RULES.picket ${JSON.stringify(process.env.P ?? 'as they are')}`);
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main(process.argv.slice(2));
