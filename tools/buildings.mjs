#!/usr/bin/env node
// What the buildings are worth in a duel (issue #366): the computer against itself with the rules of a variant, one JSON line per duel, and
// the tables made from those lines. tools/balance.mjs --bots says who wins; this one also says what each side built, when, what it got for it
// and what it lost with it.
//
//   node tools/buildings.mjs run <name> [options]      plays, and writes <out>/<name>.<from>.jsonl
//     --seeds <n>      seeds to play (default 50), --from <seed> the first one (default 1): spread a long run over processes
//     --level <name>   default valley_02
//     --out <folder>   default the folder you stand in
//     --set <a.b=n,…>  rules that differ from RULES in this run (dotted paths, as /admin changes them)
//     --bots <k=v,…>   what both sides' computers do: difficulty, artillery, heronRhino (0: none; src/sim/bot.js createBot), and its plan
//                      late, idle, first, plant, turret (src/sim/bot_base.js: seconds, an extension, or never)
//     --one <k=v,…>    the same for one side only
//     --lose <s>       one side's first Plant falls by itself, <s> seconds after it was finished
//     --loadout <l>    all (default: every unit, as balance.mjs), start (the units a new player has), rank (as a live computer opponent:
//                      two of the same rank, 1 to 10 by seed, each with its own units) or the kinds themselves, light+lynx+heavy; --one
//                      loadout=lynx+light+heavy gives the one side another
//     --then <s:a.b=n,…>  rules that change at match second <s>; the name `money` there: that much for both sides, once
//   node tools/buildings.mjs table <folder> <name> [name…]   every figure of the runs, a column per run (each name all its files together)
//   node tools/buildings.mjs short <folder> <name> [name…]   the main ones, a row per run
//
// Every seed is played on both ends of the level (balance.mjs swapBases), so a better base or a lower side index helps nobody: two duels a
// seed. With --one or --lose the side it happens to changes as well: four duels a seed.
// The share of n duels is sure to about 98 / sqrt(n) points either way (19 times out of 20): 100 duels 10 points, 1000 duels 3 points.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadLevelFromDisk } from '../server/level_fs.js';
import { botUnits } from '../server/journey/manager.js';
import { catalogOf } from '../src/journey/data/progress.js';
import { buildNavGrid } from '../src/world/navgrid.js';
import { SIM_DT } from '../src/sim/drive.js';
import { createMatch, drainEvents, stepMatch } from '../src/sim/match.js';
import { createBot, createBotDriver } from '../src/sim/bot.js';
import { incomeAt } from '../src/sim/money.js';
import { RULES } from '../src/sim/rules.js';
import { limitError } from '../src/sim/rules_limits.js';
import { botLoadout } from '../src/sim/loadout.js';
import { KINDS } from '../src/sim/kinds.js';
import { STRUCTURES, damageStructure, isBuildingId, isExtension } from '../src/sim/structures.js';
import { swapBases } from './balance.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const ARMY_AT = [60, 120, 180, 240, 300, 360]; // match seconds at which the money standing in units is written down
const STEPS = Math.round(1 / SIM_DT);

/** 'a.b=1,c=x' as {'a.b': 1, c: 'x'}: numbers as numbers. */
export const pairsOf = (text) => Object.fromEntries((text ?? '').split(',').filter(Boolean).map((p) => {
  const [k, v] = p.split('=');
  return [k, v === undefined ? true : v !== '' && Number.isFinite(Number(v)) ? Number(v) : v];
}));

/** The createBot options in `pairs`: what is no option of the bot itself is its plan (see the header, --bots). */
export function botOptions({ difficulty = 'normal', artillery = 1, heronRhino = 1, loadout, ...plan } = {}) { // `loadout`: playSeed's
  return { difficulty, artillery: !!artillery, heronRhino: !!heronRhino, plan };
}

/** Puts `pairs` {dotted path: number} into RULES; throws on an unknown path or a value /admin would refuse. */
export function setPairs(pairs, rules = RULES) {
  for (const [where, v] of Object.entries(pairs)) {
    const at = where.split('.'), leaf = at.pop(), o = at.reduce((r, k) => r?.[k], rules);
    if (typeof o?.[leaf] !== 'number') throw new Error(`no rule ${where}`);
    const bad = limitError(where, v);
    if (bad) throw new Error(`${where} ${bad}`);
    o[leaf] = v;
  }
}

/** The loadouts of both sides for `seed` (see the header, --loadout), or null. */
export function loadoutsOf(how, seed) {
  if (how === 'all') return null;
  if (KINDS[how.split('+')[0]]) return [0, 1].map(() => how.split('+'));
  const catalog = catalogOf();
  if (how === 'start') { const units = botUnits(catalog, 1).filter((k) => catalog.ranks[0].units.includes(k)); return [units, units]; }
  if (how !== 'rank') throw new Error(`no loadout ${how}`);
  const rank = 1 + (seed % 10);
  return [0, 1].map((side) => botLoadout(rank, botUnits(catalog, rank), { seed: seed * 101 + side }));
}

const r1 = (v) => Math.round(v * 10) / 10;

/**
 * One duel on `level`: `bots` what each side's computer does (botOptions), `loadouts` per side or null, `lose` {side, after}: the first Plant of that side
 * falls `after` seconds after it was finished, `then` {at, pairs}: rules that change at that match second (put back afterwards). Returns {win, why, t, shot, sides: [2 x {bay, ext, plants, turrets, turretKills, unit, spent, built,
 * lost, paid, dark, army, hq}]}: see the lines below.
 */
export function playDuel(level, { seed, bots = [{}, {}], loadouts = null, lose = null, then = null }) {
  const back = then && Object.fromEntries(Object.keys(then.pairs).filter((k) => k !== 'money').map((k) => [k, k.split('.').reduce((r, p) => r[p], RULES)]));
  try { return duel(level, { seed, bots, loadouts, lose, then }); } finally { if (back) setPairs(back); }
}

function duel(level, { seed, bots, loadouts, lose, then }) {
  const m = createMatch(level, buildNavGrid(level), { mode: 'duel', seed, loadouts });
  const drivers = [0, 1].map((s) => createBotDriver(createBot(s, { seed: seed * 31 + s, ...botOptions(bots[s]) }))); // the seeds of balance.mjs botDuels
  const sides = [0, 1].map((s) => ({
    bay: (level.bases[0].kind === 'bay') === (s === 0), // whether it plays from the level's first base (south on valley_02)
    ext: [], plants: [], turrets: [], // [kind, placed, finished, lost] in match seconds, null: never
    unit: null, // when its first unit drove out
    lost: 0, // money of the units it lost
    paid: 0, // money its Plants made
    dark: 0, // seconds in which a finished building of it had no power
    army: [], // money standing in units at ARMY_AT
  }));
  const of = new Map(); // building id -> its line in `sides`
  let shot = null, steps = 0, next = 0, fellByHand = false, changed = false;
  while (!m.result && m.time < RULES.matchTime + 1) {
    for (const d of drivers) d.step(m);
    stepMatch(m);
    steps++;
    for (const e of drainEvents(m)) {
      if (e.type === 'placed') {
        const stands = m.structures.find((b) => b.id === e.id).built >= 1; // from 0:00 on (issue #366)
        const line = [e.kind, r1(m.time), stands ? r1(m.time) : null, null], s = sides[e.side];
        of.set(e.id, line);
        if (isExtension(e.kind)) s.ext.push(line); else if (e.kind === 'plant') s.plants.push(line); else if (STRUCTURES[e.kind].group === 'turret') s.turrets.push(line);
      } else if (e.type === 'finished') of.get(e.id)[2] = r1(m.time);
      else if (e.type === 'destroyed') {
        if (isBuildingId(e.id)) { const line = of.get(e.id); if (line) line[3] = r1(m.time); } else sides[e.side].lost += RULES.cost[e.kind];
      } else if (e.type === 'built') sides[e.side].unit ??= r1(m.time);
      else if (e.type === 'shot') shot ??= r1(m.time);
    }
    const base = incomeAt(m.time);
    for (const s of [0, 1]) sides[s].paid += (m.rate[s] - base) / STEPS;
    if (steps % STEPS === 0) for (const s of [0, 1]) if (m.structures.some((b) => b.side === s && !b.ruin && b.built >= 1 && !b.powered)) sides[s].dark++;
    if (next < ARMY_AT.length && m.time >= ARMY_AT[next]) { next++; for (const s of [0, 1]) sides[s].army.push(m.tanks.reduce((v, t) => v + (t.side === s && t.hp > 0 ? RULES.cost[t.kind] : 0), 0)); }
    if (then && !changed && m.time >= then.at) {
      changed = true;
      const { money = 0, ...rules } = then.pairs;
      setPairs(rules);
      for (const s of [0, 1]) m.money[s] += money;
    }
    if (lose && !fellByHand) {
      const line = sides[lose.side].plants[0];
      if (line?.[2] != null && m.time >= line[2] + lose.after) {
        fellByHand = true;
        const plant = m.structures.find((b) => b.side === lose.side && b.kind === 'plant');
        if (!plant.ruin) damageStructure(m, plant, plant.hp, null); // a Plant that fell in the fight before that stays as it is
      }
    }
  }
  sides.forEach((s, i) => {
    const st = m.stats[i];
    s.paid = Math.round(s.paid); s.spent = st.spent; s.built = st.buildSpent; s.turretKills = st.turretKills;
    s.hq = Math.round(m.vitalDamage[i]); // hit points its HQ lost
  });
  const win = m.result?.winner;
  return { win: win === 0 || win === 1 ? win : null, why: m.result?.reason ?? 'none', t: r1(m.time), shot, sides };
}

/** All duels of `seed` in a run (see the header): the records, with `s` the seed, `swap`, and `one` the side that has the difference. */
export function playSeed(level, seed, { bots = {}, one = null, lose = null, loadout = 'all', then = null } = {}) {
  const both = loadoutsOf(loadout, seed), swapped = swapBases(level), out = [];
  for (const swap of [0, 1]) for (const side of one || lose !== null ? [0, 1] : [null]) {
    const loadouts = one?.loadout ? [0, 1].map((s) => (s === side ? one.loadout.split('+') : both?.[s] ?? null)) : both;
    const r = playDuel(swap ? swapped : level, {
      seed, loadouts, then, bots: [0, 1].map((s) => ({ ...bots, ...(s === side && one) })), lose: lose === null ? null : { side, after: lose },
    });
    out.push({ s: seed, swap, ...(side !== null && { one: side }), ...r });
  }
  return out;
}

// --- the tables ----------------------------------------------------------------------------------------------------------------------------

/** 95 % margin in points of a share `p` (0..1) measured on `n` duels. */
export const marginOf = (p, n) => (n ? 196 * Math.sqrt(Math.max(p * (1 - p), 0.25 / n) / n) : NaN);
const share = (k, n) => (n ? `${((100 * k) / n).toFixed(1)} % ±${marginOf(k / n, n).toFixed(1)}` : '-');
const at = (list, q) => { const s = list.filter((v) => v != null).sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * q))] : null; };
const clock = (s) => (s == null ? '-' : `${Math.floor(Math.round(s) / 60)}:${String(Math.round(s) % 60).padStart(2, '0')}`);
const mean = (list) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : NaN);
const sum = (list) => list.reduce((a, b) => a + b, 0);

/** Of the duels where exactly one side `has` it, how many that side won: [won, duels]. */
function onlyOne(rows, has) {
  let won = 0, n = 0;
  for (const r of rows) {
    const a = has(r.sides[0]), b = has(r.sides[1]);
    if (a === b || r.win === null) continue;
    n++; if (r.sides[r.win] === r.sides[a ? 0 : 1]) won++;
  }
  return [won, n];
}

/** The figures of a run, ready to print: [label, text] pairs. `cost` the price of a Plant in it. */
export function figuresOf(rows, { cost = RULES.structure.plant.cost } = {}) {
  const n = rows.length, sides = rows.flatMap((r) => r.sides), plants = sides.flatMap((s) => s.plants), turrets = sides.flatMap((s) => s.turrets);
  const built = (s) => s.plants.some((p) => p[2] !== null), armed = (s) => s.turrets.some((t) => t[2] !== null);
  const [pw, pn] = onlyOne(rows, built), [tw, tn] = onlyOne(rows, armed), [lw, ln] = onlyOne(rows, (s) => s.plants.some((p) => p[3] !== null));
  const south = rows.filter((r) => r.win !== null && r.sides[r.win].bay).length, north = rows.filter((r) => r.win !== null && !r.sides[r.win].bay).length;
  const paying = sides.filter((s) => s.paid > 0), back = paying.filter((s) => s.paid >= cost);
  const lead = (i) => { let w = 0, k = 0; for (const r of rows) { const [a, b] = r.sides.map((s) => s.army[i]); if (a === undefined || a === b || r.win === null) continue; k++; if ((a > b ? 0 : 1) === r.win) w++; } return share(w, k); };
  const one = rows.filter((r) => r.one !== undefined), other = (s, r) => r.sides[1 - s];
  return [
    ['duels', String(n)],
    ...(one.length ? [
      ['the one side wins', share(one.filter((r) => r.win === r.one).length, one.length)],
      ['- from the south base', share(one.filter((r) => r.win === r.one && r.sides[r.one].bay).length, one.filter((r) => r.sides[r.one].bay).length)],
      ['- from the north base', share(one.filter((r) => r.win === r.one && !r.sides[r.one].bay).length, one.filter((r) => !r.sides[r.one].bay).length)],
      ['its first extension, the other\'s', `${clock(at(one.map((r) => r.sides[r.one].ext[0]?.[1]), 0.5))}, ${clock(at(one.map((r) => other(r.one, r).ext[0]?.[1]), 0.5))}`],
      ['its first unit, the other\'s', `${clock(at(one.map((r) => r.sides[r.one].unit), 0.5))}, ${clock(at(one.map((r) => other(r.one, r).unit), 0.5))}`],
    ] : []),
    ['south wins', share(south, n)], ['north wins', share(north, n)], ['side 0 wins', share(rows.filter((r) => r.win === 0).length, n)],
    ['median length', clock(at(rows.map((r) => r.t), 0.5))], ['shortest tenth under', clock(at(rows.map((r) => r.t), 0.1))], ['longest tenth over', clock(at(rows.map((r) => r.t), 0.9))],
    ['ends with an HQ falling', share(rows.filter((r) => r.why === 'base').length, n)], ['decided on the clock', share(rows.filter((r) => r.why !== 'base').length, n)],
    ['first unit out', clock(at(sides.map((s) => s.unit), 0.5))], ['first shot', clock(at(rows.map((r) => r.shot), 0.5))],
    ['second extension at', `${clock(at(sides.map((s) => s.ext[1]?.[1]), 0.5))} (${share(sides.filter((s) => s.ext[1]).length, sides.length)} of the sides)`],
    ['sides that finish a Plant', share(sides.filter(built).length, sides.length)], ['first Plant at', clock(at(sides.map((s) => s.plants[0]?.[1]), 0.5))],
    ['only one side a Plant: it wins', `${share(pw, pn)} (${pn} duels)`],
    ['Plants lost', share(plants.filter((p) => p[3] !== null).length, plants.length)], ['only one side lost a Plant: it wins', `${share(lw, ln)} (${ln} duels)`],
    ['a Plant has paid itself back', paying.length ? `${share(back.length, paying.length)} of the sides with a paying one; a side earned ${Math.round(mean(paying.map((s) => s.paid)) / 1000)}K with them on average` : '-'],
    ['sides that finish a turret', share(sides.filter(armed).length, sides.length)], ['only one side a turret: it wins', `${share(tw, tn)} (${tn} duels)`],
    ['kills per turret', (sum(sides.map((s) => s.turretKills)) / Math.max(1, turrets.filter((t) => t[2] !== null).length)).toFixed(2)],
    ['spent on buildings, units (K a side)', `${Math.round(mean(sides.map((s) => s.built)) / 1000)}, ${Math.round(mean(sides.map((s) => s.spent)) / 1000)}`],
    ['seconds a side has a building without power', mean(sides.map((s) => s.dark)).toFixed(1)],
    ['bigger army at 2:00, 3:00, 4:00 wins', [1, 2, 3].map(lead).join(', ')],
  ];
}

/** The records of run `name` in `folder`, all its files together. */
export function readRun(folder, name) {
  const files = fs.readdirSync(folder).filter((f) => f.startsWith(`${name}.`) && /^\d+\.jsonl$/.test(f.slice(name.length + 1)));
  if (!files.length) throw new Error(`no run ${name} in ${folder}`);
  return files.flatMap((f) => fs.readFileSync(path.join(folder, f), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)));
}

/** One Markdown table: a row per figure, a column per run. */
export function tableOf(runs) {
  const cols = runs.map(({ rows }) => new Map(figuresOf(rows))), labels = [...new Set(cols.flatMap((c) => [...c.keys()]))];
  return [`| | ${runs.map((r) => r.name).join(' | ')} |`, `|---|${runs.map(() => '---').join('|')}|`,
    ...labels.map((l) => `| ${l} | ${cols.map((c) => c.get(l) ?? '-').join(' | ')} |`)].join('\n');
}

const SHORT = ['duels', 'the one side wins', 'south wins', 'median length', 'shortest tenth under', 'longest tenth over', 'decided on the clock', 'second extension at', 'only one side a Plant: it wins', 'only one side a turret: it wins', 'kills per turret', 'first shot'];

/** One Markdown table: a row per run with the figures of SHORT. */
export function shortOf(runs) {
  return [`| run | ${SHORT.join(' | ')} |`, `|---|${SHORT.map(() => '---').join('|')}|`,
    ...runs.map(({ name, rows }) => { const f = new Map(figuresOf(rows)); return `| ${name} | ${SHORT.map((l) => f.get(l) ?? '-').join(' | ')} |`; })].join('\n');
}

async function main() {
  const [what, name, ...rest] = process.argv.slice(2);
  const arg = (flag, dflt = null) => { const i = rest.indexOf(`--${flag}`); return i < 0 ? dflt : rest[i + 1]; };
  if (what === 'table' || what === 'short') return console.log((what === 'table' ? tableOf : shortOf)(rest.map((n) => ({ name: n, rows: readRun(name, n) }))));
  if (what !== 'run' || !name) { console.log('node tools/buildings.mjs run <name> [options] | table or short <folder> <name> [name…]   (see the header)'); process.exitCode = 1; return; }
  setPairs(pairsOf(arg('set')));
  const level = await loadLevelFromDisk(ROOT, arg('level', 'valley_02')), from = Number(arg('from', 1)), seeds = Number(arg('seeds', 50));
  const [at, change] = arg('then', '').split(/:(.*)/);
  const how = { then: at ? { at: Number(at), pairs: pairsOf(change) } : null, bots: pairsOf(arg('bots')), one: arg('one') === null ? null : pairsOf(arg('one')), lose: arg('lose') === null ? null : Number(arg('lose')), loadout: arg('loadout', 'all') };
  const file = path.join(arg('out', '.'), `${name}.${from}.jsonl`), t0 = performance.now(), lines = [];
  for (let seed = from; seed < from + seeds; seed++) lines.push(...playSeed(level, seed, how).map((r) => JSON.stringify(r)));
  fs.writeFileSync(file, `${lines.join('\n')}\n`);
  console.log(`${file}: ${lines.length} duels in ${((performance.now() - t0) / 1000).toFixed(0)} s`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
