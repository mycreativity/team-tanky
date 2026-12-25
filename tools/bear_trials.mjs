// The Bear's trial fights (issue #433; wiki Spec-2026-12-23-bear-design, "Trial fights"), in the real sim on the live level, seeded, half of them with the sides changed over. The goals were
// written down before the first run.
//   node tools/bear_trials.mjs [fights|hq|opening|duels|all] [seeds, default 40] [first seed, default 1] [only: the numbers of the rows, e.g. 0,3]
//   fights   one Bear, the same Bear without its roof gun, and two Bisons in its place, against groups of about the same money; everyone goes for the nearest enemy
//   hq       a Bear, or the same money of Jackals or Bisons, from 65 m at an HQ with only its launcher, and with two Badgers
//   opening  the real game from 0:00: side A builds what a Bear needs, saves everything for it, then buys Lynxes; side B buys one kind and defends, or attacks at once
//   duels    whole matches between two computers with a loadout of six: `none`, `one` (side seed % 2 has the Bear in the Bison's place), `nobison` (that side has neither, to compare), `gecko` (the Bear in the Gecko's place), `both`, `plain` (nobody has a Bison or a Bear) (not in `all`)
// P='{"superheavy":{"hp":500},"roofGun":{"range":40},"cost":{"superheavy":380000}}' changes RULES for one run; NEEDS=none|plant|2plants the building it needs in `opening`.

import { pathToFileURL } from 'node:url';
import { buildNavGrid, nearestDrivable } from '../src/world/navgrid.js';
import { createTank } from '../src/sim/drive.js';
import { createMatch, drainEvents, orderBuy, stepMatch } from '../src/sim/match.js';
import { orderAttack } from '../src/sim/combat.js';
import { addStructure, extensionPlace, footprint, hqOf, orderBuild, structureMaxHp } from '../src/sim/structures.js';
import { updatePower } from '../src/sim/power.js';
import { mulberry32 } from '../src/sim/rng.js';
import { RULES } from '../src/sim/rules.js';
import { KINDS } from '../src/sim/kinds.js';
import { DEFAULT_LEVEL } from '../src/net/levels.js';
import { createBot, createBotDriver } from '../src/sim/bot.js';
import { NAME, levelArena } from './duel_matrix.mjs';

const ID = 'superheavy', APART = 80;
const parse = (g) => g.split('+').flatMap((p) => { const [, n, k] = p.trim().match(/^(\d+)?\s*(\w+)$/); return Array(+(n ?? 1)).fill(k); });
const price = (g) => g.reduce((a, k) => a + RULES.cost[k], 0);
const label = (g) => { const c = {}; for (const k of g) c[k] = (c[k] ?? 0) + 1; return `${Object.entries(c).map(([k, n]) => `${n} ${NAME[k]}`).join(' + ')} (${price(g) / 1000}K)`; };
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const noRoof = (m) => { for (const t of m.tanks) if (t.roofGun) t.roofGun = null; };

/** `groups` [side 0's kinds, side 1's] from 80 m apart, everyone ordered at the nearest enemy: {winner, time}. */
export function fight(arena, groups, seed, { roof = true, limit = 240 } = {}) {
  const nav = buildNavGrid(arena.level), m = createMatch(arena.level, nav, { mode: 'sandbox', seed }), jit = mulberry32(seed * 7919 + 17), flip = seed % 2 === 1, spot = arena.spots[seed % arena.spots.length];
  m.tanks = [];
  for (const side of [0, 1]) {
    const g = [...groups[side]].sort((a, b) => RULES.cost[b] - RULES.cost[a]), dir = (side === 0) !== flip ? -1 : 1, cx = spot.x + dir * spot.dx * APART / 2, cz = spot.z + dir * spot.dz * APART / 2;
    g.forEach((kind, i) => {
      const row = Math.floor(i / 5), inRow = Math.min(5, g.length - row * 5), across = (i % 5 - (inRow - 1) / 2) * 10, back = row * 10;
      const x = cx - spot.dz * across + dir * spot.dx * back + (jit() * 2 - 1) * 2, z = cz + spot.dx * across + dir * spot.dz * back + (jit() * 2 - 1) * 2, p = nearestDrivable(nav, x, z, 30, arena.region ?? 0) ?? { x, z };
      m.tanks.push(createTank({ id: m.nextId++, side, kind, x: p.x, z: p.z, heading: Math.atan2(-dir * spot.dz, -dir * spot.dx) }));
    });
  }
  if (flip) m.tanks.reverse();
  if (!roof) noRoof(m);
  const live = (s) => m.tanks.filter((t) => t.side === s && t.hp > 0);
  while (live(0).length && live(1).length && m.time < limit) {
    for (const t of m.tanks) {
      if (t.hp <= 0 || (t.target !== null && m.tanks.some((o) => o.id === t.target && o.hp > 0))) continue;
      const o = live(1 - t.side).reduce((b, q) => (b && dist(b, t) <= dist(q, t) ? b : q), null);
      if (o) orderAttack(m, t.side, [t.id], o.id);
    }
    stepMatch(m); drainEvents(m);
  }
  const a = live(0).length, b = live(1).length;
  return { winner: a && !b ? 0 : b && !a ? 1 : null, time: m.time };
}

/** `group` from 65 m at an enemy HQ with `badgers` Badgers before it: {keeps, fell, time, left}. */
export function atHq(arena, group, badgers, seed) {
  const nav = buildNavGrid(arena.level), m = createMatch(arena.level, nav, { mode: 'duel', seed }), side = seed % 2, foe = 1 - side, a = hqOf(m, side), e = hqOf(m, foe), full = e.hp, d = dist(a, e), ux = (e.x - a.x) / d, uz = (e.z - a.z) / d;
  const near = (x, z) => nearestDrivable(nav, x, z, 30, arena.region ?? 0), guns = [];
  for (let i = 0; i < badgers; i++) {
    const c = (i - (badgers - 1) / 2) * 16, p = near(e.x - ux * 18 - uz * c, e.z - uz * 18 + ux * c), b = addStructure(m, foe, 'gunTurret', footprint(m.level, 'gunTurret', p.x, p.z, 0), { cost: 0, buildTime: 1 });
    b.built = 1; b.hp = structureMaxHp(b); b.seen = [true, true]; guns.push(b);
  }
  updatePower(m); e.seen = [true, true];
  group.forEach((kind, i) => { const c = (i - (group.length - 1) / 2) * 10, p = near(e.x - ux * 65 - uz * c, e.z - uz * 65 + ux * c); m.tanks.push(createTank({ id: m.nextId++, side, kind, x: p.x, z: p.z, heading: Math.atan2(uz, ux) })); });
  const mine = () => m.tanks.filter((x) => x.side === side && x.hp > 0);
  while (mine().length && e.hp > 0 && m.time < 300 && !m.result) {
    const at = guns.find((b) => b.hp > 0 && !b.ruin) ?? e;
    for (const x of mine()) if (x.target !== at.id) orderAttack(m, side, [x.id], at.id);
    stepMatch(m); drainEvents(m);
  }
  return { keeps: Math.max(0, e.hp) / full, fell: e.hp <= 0 || !!m.result, time: m.time, left: mine().length };
}

/** Builds `kind` for `side` at the first free spot round its HQ, away from the enemy first. */
function build(m, side, kind) {
  if (KINDS[ID].buyAt === kind || kind.startsWith('ext')) { const p = extensionPlace(m, side, kind); return p ? orderBuild(m, side, kind, p.x, p.z, p.dir).ok : false; }
  const own = hqOf(m, side), foe = hqOf(m, 1 - side), back = Math.atan2(own.z - foe.z, own.x - foe.x);
  for (const r of [18, 24, 30, 36]) for (const turn of [0, 0.5, -0.5, 1, -1, 1.5, -1.5]) if (orderBuild(m, side, kind, own.x + Math.cos(back + turn) * r, own.z + Math.sin(back + turn) * r).ok) return true;
  return false;
}

/** Side seed % 2 saves for a Bear, then buys Lynxes; the other buys `foe` only and `mode` 'defend's its HQ or goes for the enemy's ('rush'): {won, bear: seconds, foes: money of units then, there: seconds}. */
export function opening(arena, foe, mode, plants, seed, first = ID) {
  const m = createMatch(arena.level, buildNavGrid(arena.level), { mode: 'duel', seed }), A = seed % 2, B = 1 - A, out = { won: null, bear: null, foes: 0, there: null };
  const plan = { [A]: [KINDS[ID].buyAt, ...Array(plants).fill('plant')], [B]: [KINDS[foe].buyAt] }, bought = { [A]: 0, [B]: 0 };
  let next = 0, id = null;
  while (!m.result && m.time < 300) {
    if (m.time >= next) {
      next = m.time + 0.5;
      for (const s of [A, B]) {
        if (plan[s].length) { if (build(m, s, plan[s][0])) plan[s].shift(); }
        else {
          const want = s === B ? foe : bought[A] ? 'lynx' : first;
          if (orderBuy(m, s, want).ok) bought[s]++;
        }
        const e = hqOf(m, 1 - s), own = hqOf(m, s), foes = m.tanks.filter((t) => t.side !== s && t.hp > 0 && !t.exit);
        if (!e || !own) continue;
        e.seen[s] = true;
        for (const t of m.tanks) {
          if (t.side !== s || t.hp <= 0 || t.exit) continue;
          const by = (c) => foes.reduce((b, q) => (b && dist(b, c) <= dist(q, c) ? b : q), null), near = by(t), home = by(own);
          const waits = (s === B && mode === 'defend') || (s === A && !bought[A]), at = waits ? (home && dist(home, own) < 90 ? home.id : null) : near && dist(near, t) < 60 ? near.id : e.id;
          if (at !== null && t.target !== at) orderAttack(m, s, [t.id], at);
        }
      }
    }
    stepMatch(m);
    for (const e of drainEvents(m)) if (e.type === 'built' && e.kind === first && e.side !== B && id === null) { id = e.id; out.bear = m.time; out.foes = m.tanks.filter((t) => t.side === B && t.hp > 0).reduce((q, t) => q + RULES.cost[t.kind], 0); }
    if (id !== null && out.there === null) { const t = m.tanks.find((k) => k.id === id), h = hqOf(m, B); if (t && h && dist(t, h) < 60) out.there = m.time; }
  }
  out.won = m.result ? (m.result.winner === A ? 1 : m.result.winner === B ? -1 : 0) : 0;
  return out;
}

const SIX = ['buggy', 'light', 'mortar', 'lynx', 'heavy', 'laser'];
/** A whole match between two computers: {winner, reason, time, bears: when each side's first was built, or null}. */
export function whole(arena, seed, who) {
  const loadouts = [0, 1].map((s) => (who === 'plain' ? SIX.filter((k) => k !== 'heavy') : who === 'none' || (who !== 'both' && s !== seed % 2) ? SIX : who === 'nobison' ? SIX.filter((k) => k !== 'heavy') : SIX.map((k) => (k === (who === 'gecko' ? 'laser' : 'heavy') ? ID : k))));
  const m = createMatch(arena.level, buildNavGrid(arena.level), { mode: 'duel', seed, loadouts }), drivers = [0, 1].map((s) => createBotDriver(createBot(s, { seed: seed * 31 + s })));
  const out = { bears: [], lost: 0 };
  while (!m.result && m.time < RULES.matchTime + 5) {
    for (const d of drivers) d.step(m);
    stepMatch(m);
    for (const e of drainEvents(m)) { if (e.kind !== ID) continue; if (e.type === 'built') out.bears.push(m.time); else if (e.type === 'destroyed') out.lost++; }
  }
  return { ...out, winner: m.result?.winner ?? null, reason: m.result?.reason ?? 'open', time: m.time };
}

// Goals, set on 25 December 2026 before the first run: [group, what the Bear should win at least, at most (%)]
const FIGHTS = [
  ['5 mortar', 0, 35], ['3 atgm', 0, 35], ['4 light', 0, 45], ['2 heavy', 25, 60],
  ['heavy+3 buggy', 45, 85], ['2 light+3 buggy', 45, 90], ['2 atgm+2 buggy', 35, 85], ['heavy+2 raider', 45, 85], ['2 light+2 atgm', 0, 35],
  ['5 raider', 0, 100], ['4 lynx', 0, 100], ['6 laser', 0, 100], ['5 picket', 0, 100], ['6 buggy', 0, 100], ['2 howitzer', 0, 100], ['breaker+raider', 0, 100],
  ['3 mortar+light+lynx', 0, 40],
];
const OPENINGS = [['lynx', 'defend'], ['light', 'defend'], ['mortar', 'defend'], ['atgm', 'defend'], ['heavy', 'defend'], ['light', 'rush'], ['lynx', 'rush']];

export async function main([what = 'all', count = '40', first = '1', only = ''] = []) {
  if (process.env.P) for (const [k, v] of Object.entries(JSON.parse(process.env.P))) Object.assign(RULES[k], v);
  const seeds = Array.from({ length: +count }, (_, i) => i + +first), on = (k) => what === 'all' || what === k, arena = await levelArena(DEFAULT_LEVEL), want = only ? only.split(',') : null;
  const pct = (r, f) => Math.round((100 * r.filter(f).length) / r.length), mean = (r, f) => (r.length ? r.reduce((a, x) => a + f(x), 0) / r.length : 0), pick = (i) => !want || want.includes(String(i));
  const clock = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
  if (on('fights')) for (const [i, [g, lo, hi]] of FIGHTS.entries()) {
    if (!pick(i)) continue;
    const foe = parse(g), run = (a, opt) => seeds.map((s) => fight(arena, [a, foe], s, opt)), r = run([ID]), w = pct(r, (x) => x.winner === 0);
    const more = process.env.SHORT ? '' : `; without the roof gun ${pct(run([ID], { roof: false }), (x) => x.winner === 0)} %; two Bisons ${pct(run(['heavy', 'heavy']), (x) => x.winner === 0)} %`;
    console.log(`${lo === 0 && hi === 100 ? '    ' : w >= lo && w <= hi ? 'ok  ' : 'MISS'} ${i} 1 Bear (${RULES.cost[ID] / 1000}K) v ${label(foe)}: wins ${w} %, loses ${pct(r, (x) => x.winner === 1)} %, ${mean(r, (x) => x.time).toFixed(0)} s${more}${lo || hi < 100 ? ` (goal: ${lo} to ${hi} %)` : ''}`);
  }
  if (on('hq')) for (const badgers of [0, 2]) for (const g of [ID, '4 light', '2 heavy', 'breaker']) {
    const r = seeds.map((s) => atHq(arena, parse(g), badgers, s)), fell = r.filter((x) => x.fell);
    console.log(`     HQ + ${badgers} Badgers, ${label(parse(g))}: falls in ${pct(r, (x) => x.fell)} %${fell.length ? ` after ${mean(fell, (x) => x.time).toFixed(0)} s` : ''}, keeps ${Math.round(100 * mean(r, (x) => x.keeps))} %`);
  }
  if (on('opening')) for (const [i, [foe, mode]] of OPENINGS.entries()) {
    if (!pick(i)) continue;
    const needs = process.env.NEEDS ?? 'plant', plants = { none: 0, plant: 1, '2plants': 2 }[needs];
    KINDS[ID].needs = plants ? 'plant' : undefined;
    const r = seeds.map((s) => opening(arena, foe, mode, plants, s, process.env.FIRST)), had = r.filter((x) => x.bear !== null), there = r.filter((x) => x.there !== null);
    console.log(`     opening, needs ${needs}, v ${NAME[foe]}s that ${mode}: before 5:00 the Bear's side wins ${pct(r, (x) => x.won > 0)} %, loses ${pct(r, (x) => x.won < 0)} %; Bear on the field ${had.length ? clock(mean(had, (x) => x.bear)) : '-'} (${had.length} of ${r.length}), the enemy then has ${(mean(had, (x) => x.foes) / 1000).toFixed(0)}K of units; at his HQ ${there.length ? clock(mean(there, (x) => x.there)) : '-'}`);
  }
  if (what === 'duels') for (const who of want ?? ['none', 'one', 'both']) {
    const r = seeds.map((s) => whole(arena, s, who)), t = r.map((x) => x.time).sort((a, b) => a - b), bears = r.flatMap((x) => x.bears).sort((a, b) => a - b);
    console.log(`     duels ${who}: ${!['none', 'both', 'plain'].includes(who) ? `side seed % 2 wins ${pct(r, (x) => x.winner === seeds[r.indexOf(x)] % 2)} %, ` : ''}${(mean(r, (x) => x.time) / 60).toFixed(1)} min, median ${(t[t.length >> 1] / 60).toFixed(1)}, HQ kill ${pct(r, (x) => x.reason === 'base')} %, ${(bears.length / r.length).toFixed(2)} Bears a match, half of them before ${bears.length ? clock(bears[bears.length >> 1]) : '-'}, ${r.reduce((a, x) => a + x.lost, 0)} of ${bears.length} lost; a match with one in ${pct(r, (x) => x.bears.length > 0)} %`);
  }
  console.log(`${seeds.length} each from seed ${first} on ${DEFAULT_LEVEL}; RULES ${process.env.P ?? 'as they are'}`);
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main(process.argv.slice(2));
