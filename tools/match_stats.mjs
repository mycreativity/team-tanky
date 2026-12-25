#!/usr/bin/env node
// Whole battles between two computers with varied loadouts, and what a player would notice of them (issue #501; wiki Review-2026-12-gameplay-and-balance):
// length, first damage, units destroyed a minute, quiet spells, who leads and whether that side wins, money left, what is bought and what it earns.
//
//   node tools/match_stats.mjs run <file.jsonl> [battles, default 100] [--from 1] [--level valley_04] [--units light,heavy,...] [--fix a+b+c/d+e+f] [--mirror] [--difficulty normal[/easy]]
//   node tools/match_stats.mjs line <files...>       one line a file
//   node tools/match_stats.mjs show <file.jsonl[,more]> [other.jsonl[,more]]       one short table; with a second set: before and after, the same seeds
//
// Seeds go in pairs: 2n and 2n + 1 are the same two loadouts with the sides changed over, so a side's ground does not count for a loadout. The loadouts are what the
// game gives a computer (loadout.js botLoadout at the highest rank) drawn from every unit, or --fix. P='{"cost":{"superheavy":420000}}' changes RULES for one run (deep).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadLevelFromDisk } from '../server/level_fs.js';
import { buildNavGrid } from '../src/world/navgrid.js';
import { createMatch, drainEvents, liveCount, stepMatch } from '../src/sim/match.js';
import { createBot, createBotDriver } from '../src/sim/bot.js';
import { botLoadout } from '../src/sim/loadout.js';
import { LOADOUT_TABLE } from '../src/sim/kinds.js';
import { RULES } from '../src/sim/rules.js';
import { DEFAULT_LEVEL } from '../src/net/levels.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MARKS = [180, 300, 420];
const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
/** Puts the numbers of `diff` in `rules`, to any depth. */
export function patch(rules, diff) { for (const [k, v] of Object.entries(diff)) if (isObj(v) && isObj(rules[k])) patch(rules[k], v); else rules[k] = v; }

/** The two loadouts of `seed` (the pair changed over on odd seeds). */
export function loadoutsOf(seed, units) {
  const n = seed >> 1, two = [0, 1].map((i) => [...botLoadout(15, units, { seed: n * 2654435 + i * 77 + 5 })]);
  return seed % 2 ? two.reverse() : two;
}

/** One battle; the numbers of it as a flat record. */
export function battle(level, seed, loadouts, difficulty = ['normal', 'normal']) {
  const m = createMatch(level, buildNavGrid(level), { mode: 'duel', seed: (seed >> 1) + 1, loadouts });
  const drivers = [0, 1].map((s) => createBotDriver(createBot(s, { seed: (seed >> 1) * 31 + (s ^ (seed % 2)), difficulty: difficulty[s ^ (seed % 2)] })));
  const kindOf = new Map(), shells = new Map(), earned = [{}, {}], base = [{}, {}], marks = [], killsAt = [];
  let first = null, last = 0, quiet = 0, before = 0, next = 0, at = 0, idle = [0, 0], capped = [0, 0];
  const done = () => m.stats[0].damageDone + m.stats[1].damageDone;
  while (!m.result && m.time < RULES.matchTime + 5) {
    for (const d of drivers) d.step(m);
    stepMatch(m);
    for (const t of m.tanks) if (!kindOf.has(t.id)) kindOf.set(t.id, [t.side, t.kind]);
    for (const x of m.shells) if (!shells.has(x.id)) shells.set(x.id, x.shooter);
    for (const e of drainEvents(m)) {
      if (e.type === 'hit' && e.kind === 'hq' && e.shell !== undefined) { const b = kindOf.get(shells.get(e.shell)); if (b && b[0] !== e.side) base[b[0]][b[1]] = Math.round((base[b[0]][b[1]] ?? 0) + e.damage); }
      if (e.type !== 'destroyed') continue;
      const k = kindOf.get(e.id), by = kindOf.get(e.by);
      if (k) killsAt.push(Math.round(m.time));
      if (by && k && by[0] !== k[0]) earned[by[0]][by[1]] = (earned[by[0]][by[1]] ?? 0) + RULES.cost[k[1]];
    }
    const now = done();
    if (now > before) { if (first === null) first = m.time; if (last >= 120) quiet = Math.max(quiet, m.time - last); last = m.time; before = now; }
    while (next < MARKS.length && m.time >= MARKS[next]) { marks.push([Math.round(m.stats[0].damageDone), Math.round(m.stats[1].damageDone)]); next++; }
    if (m.time >= at) { at += 5; for (const s of [0, 1]) { if (m.money[s] > 400000) idle[s]++; if (liveCount(m, s) >= RULES.unitCap - 1) capped[s]++; } }
  }
  const s = m.stats;
  return { seed, loadouts, winner: m.result?.winner ?? null, why: m.result?.reason ?? 'open', time: Math.round(m.time), first: first && Math.round(first), quiet: Math.round(Math.max(quiet, last >= 120 ? m.time - last : 0)), kills: killsAt.length, killsAt, marks,
    left: m.money.map((x) => Math.round(x / 1000)), idle: idle.map((x) => x * 5), capped: capped.map((x) => x * 5), bought: s.map((x) => Object.fromEntries(Object.entries(x.boughtBy).filter(([, n]) => n))), lost: s.map((x) => Object.fromEntries(Object.entries(x.lostBy).filter(([, n]) => n))),
    earned, base, built: s.map((x) => x.builtBy), hp: [0, 1].map((k) => Math.round(m.structures.find((b) => b.kind === 'hq' && b.side === k)?.hp ?? 0)) };
}

const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN), mid = (a) => [...a].sort((x, y) => x - y)[a.length >> 1];
const pct = (a, f) => (100 * a.filter(f).length) / a.length;
/** The rows of the table: [name, value] of a set of battles. */
export function summary(r) {
  const won = (x, s) => x.winner === s, lead = (x, i) => (x.marks[i] ? Math.sign(x.marks[i][0] - x.marks[i][1]) : 0);
  const kept = (i) => { const a = r.filter((x) => lead(x, i) && x.winner !== null); return [pct(a, (x) => won(x, lead(x, i) > 0 ? 0 : 1)), a.length]; };
  const ends = r.map((x) => x.time / 60), late = r.filter((x) => x.time > 420);
  const rows = [['battles', r.length], ['length, minutes: mean', mean(ends)], ['median', mid(ends)], ['ended before 3:00 %', pct(r, (x) => x.time < 180)], ['ended by the HQ %', pct(r, (x) => x.why === 'base')],
    ['first damage, s: median', mid(r.map((x) => x.first ?? 600))], ['units destroyed a minute', mean(r.map((x) => x.kills / (x.time / 60)))], ['the same after 7:00', mean(late.map((x) => x.killsAt.filter((t) => t >= 420).length / Math.max(0.5, (x.time - 420) / 60)))],
    ['longest quiet spell after 2:00, s: mean', mean(r.map((x) => x.quiet))], ['a quiet spell of 60 s %', pct(r, (x) => x.quiet >= 60)], ['side 0 (south) wins %', pct(r, (x) => won(x, 0))], ['no winner %', pct(r, (x) => x.winner === null)]];
  MARKS.forEach((m, i) => { const [k, n] = kept(i); rows.push([`the leader at ${m / 60}:00 wins % (of ${n})`, k]); });
  rows.push(['money left at the end, K', mean(r.flatMap((x) => x.left))], ['seconds with over 400K in hand', mean(r.flatMap((x) => x.idle))], ['seconds at the unit cap', mean(r.flatMap((x) => x.capped))], ['units bought a side', mean(r.flatMap((x) => x.bought.map((b) => Object.values(b).reduce((p, q) => p + q, 0))))],
    ['Plants a side', mean(r.flatMap((x) => x.built.map((b) => b.plant ?? 0)))], ['turrets a side', mean(r.flatMap((x) => x.built.map((b) => (b.gunTurret ?? 0) + (b.rocketTurret ?? 0))))]);
  return rows;
}
/** Per unit: how often it is in a loadout, bought when it is, its share of that side's units money, the price of what it destroyed (last hit) for its own price, the damage its shells did to the enemy base for 100K of it, and how often a loadout with it wins (against one without). */
export function units(r) {
  const out = [];
  for (const k of Object.keys(LOADOUT_TABLE)) {
    const has = r.flatMap((x) => [0, 1].filter((s) => x.loadouts[s].includes(k)).map((s) => [x, s]));
    if (!has.length) continue;
    const alone = has.filter(([x, s]) => !x.loadouts[1 - s].includes(k) && x.winner !== null), n = has.reduce((a, [x, s]) => a + (x.bought[s][k] ?? 0), 0);
    const spent = has.map(([x, s]) => Object.entries(x.bought[s]).reduce((a, [q, c]) => a + c * RULES.cost[q], 0)).reduce((a, b) => a + b, 0);
    out.push({ unit: k, used: pct(has, ([x, s]) => x.bought[s][k] > 0), each: n / has.length, share: (100 * n * (RULES.cost[k] ?? 0)) / spent, earns: n ? has.reduce((a, [x, s]) => a + (x.earned[s][k] ?? 0), 0) / (n * RULES.cost[k]) : NaN, base: n ? (100000 * has.reduce((a, [x, s]) => a + (x.base[s][k] ?? 0), 0)) / (n * RULES.cost[k]) : NaN, wins: pct(alone, ([x, s]) => x.winner === s), n: alone.length });
  }
  return out.sort((a, b) => b.wins - a.wins);
}

async function main([what, a, b, ...more]) {
  const args = [b, ...more], opt = (name, d) => { const i = args.indexOf(`--${name}`); return i < 0 ? d : args[i + 1]; };
  if (what === 'line') { // one line a file, to compare many runs
    const keep = [1, 4, 5, 6, 7, 8, 9, 10, 12, 13, 14, 15, 18, 19];
    [a, ...args].filter(Boolean).forEach((file, i) => { const t = summary(fs.readFileSync(file, 'utf8').trim().split('\n').map((l) => JSON.parse(l))); if (!i) console.log(`${''.padEnd(14)} min   hq%  first  kpm  kpm7  quiet q60%  south  L3    L5    L7   left  units plants`); console.log(`${path.basename(file).replace(/\..*/, '').padEnd(14)} ${keep.map((k) => t[k][1].toFixed(k === 1 || k === 6 || k === 19 ? 1 : 0).padStart(5)).join(' ')}`); });
    return;
  }
  if (what === 'run') {
    if (process.env.P) patch(RULES, JSON.parse(process.env.P));
    const count = /^\d+$/.test(b ?? '') ? +b : 100, from = +opt('from', 0), level = await loadLevelFromDisk(ROOT, opt('level', DEFAULT_LEVEL)), pool = opt('units')?.split(',') ?? Object.keys(LOADOUT_TABLE).filter((k) => LOADOUT_TABLE[k].level);
    const mirror = args.includes('--mirror'); // both sides the same loadout: what is left is the play and the luck
    const fix = opt('fix')?.split('/').map((x) => x.split('+')), dif = opt('difficulty', 'normal').split('/');
    fs.writeFileSync(a, '');
    for (let s = from; s < from + count; s++) fs.appendFileSync(a, `${JSON.stringify(battle(level, s, fix ? (s % 2 ? [...fix].reverse() : fix) : mirror ? [0, 0].map(() => loadoutsOf(s & ~1, pool)[0]) : loadoutsOf(s, pool), [dif[0], dif[1] ?? dif[0]]))}\n`);
    return;
  }
  const read = (f) => f.split(',').flatMap((p) => fs.readFileSync(p, 'utf8').trim().split('\n').map((l) => JSON.parse(l)));
  const sets = [read(a), ...(b ? [read(b)] : [])], tables = sets.map(summary), f = (v) => (typeof v === 'number' ? (Math.abs(v) >= 100 ? v.toFixed(0) : v.toFixed(1)) : v);
  tables[0].forEach(([name], i) => console.log(`${name.padEnd(42)} ${tables.map((t) => f(t[i][1]).padStart(8)).join(' ')}`));
  for (const s of sets) { console.log('\nunit         used%  each  money% earns   base  wins%  (n)'); for (const u of units(s)) console.log(`${u.unit.padEnd(12)} ${f(u.used).padStart(5)} ${f(u.each).padStart(5)} ${f(u.share).padStart(6)} ${u.earns.toFixed(2).padStart(5)} ${f(u.base).padStart(6)} ${f(u.wins).padStart(6)}  (${u.n})`); }
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main(process.argv.slice(2));
