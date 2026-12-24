#!/usr/bin/env node
// The damage of a battle, for the reward rates of the player journey (#270): bot against bot on a level, as many battles as asked, and
// what the rates of src/journey/data/progress.js (or others) make of it. Re-run it when the battle changes (base building, #224) and set
// `rewards.rpPer` and `rewards.partsPer` in /admin (Progress); the wiki page Spec-2026-12-17-player-journey keeps the numbers.
//
//   node tools/reward_rates.mjs [--battles 54] [--from 1] [--level valley_01] [--json]       one process
//   node tools/reward_rates.mjs --sum <file.jsonl> ... [--parts 30] [--rp 100]                 the table of earlier --json runs together
//
// --json prints one line per battle (seed, length, winner, reason, damage, destroyed per side), so a long run can be spread over a few
// processes with --from (the machine is shared: keep it to a few) and summed afterwards.
// The pace that was chosen (#453, wiki: Spec-2026-12-23-rank-road, 2): a player who wins half the battles is Commander (2 000 rank points) after about 36
// battles and General after about 310. Bots play the full 15 minutes nearly always; people end sooner, so stay away from the fast edge.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadLevelFromDisk } from '../server/level_fs.js';
import { buildNavGrid } from '../src/world/navgrid.js';
import { createMatch, drainEvents, stepMatch } from '../src/sim/match.js';
import { RULES } from '../src/sim/rules.js';
import { createBot, createBotDriver } from '../src/sim/bot.js';
import { DEFAULT_LEVEL } from '../src/net/levels.js';
import { PROGRESS } from '../src/journey/data/progress.js';
import { CAMOS } from '../src/journey/data/looks.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (name, fallback) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : fallback; };

/** One bot battle: {seed, level, time, winner, reason, damage: [2], destroyed: [2]}. */
export function battle(level, nav, name, seed) {
  const m = createMatch(level, structuredClone(nav), { mode: 'duel', seed }); // a nav grid of its own: buildings change it (base building)
  const drivers = [0, 1].map((s) => createBotDriver(createBot(s, { seed: seed * 31 + s })));
  while (!m.result && m.time < RULES.matchTime + 1) { for (const d of drivers) d.step(m); stepMatch(m); drainEvents(m); }
  return { seed, level: name, time: Math.round(m.time), winner: m.result?.winner ?? null, reason: m.result?.reason ?? 'none',
    damage: m.stats.map((s) => Math.round(s.damageDone)), destroyed: m.stats.map((s) => s.destroyed) };
}

/** The table for `rows` with `partsPer` and `rpPer`, as text. */
export function summary(rows, { partsPer, rpPer, win, draw, loss = 0 }, camo = CAMOS.find((c) => c.get.price > 0)) {
  const price = camo.get.price; // the first camo for sale: units have no price (#487)
  const sorted = (a) => [...a].sort((x, y) => x - y);
  const q = (a, p) => sorted(a)[Math.min(a.length - 1, Math.floor(p * a.length))];
  const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
  const line = (a) => `mean ${mean(a).toFixed(0)}, median ${q(a, 0.5)}, p10 ${q(a, 0.1)}, p90 ${q(a, 0.9)}`;
  const side = rows.flatMap((r) => r.damage), won = [], lost = [];
  for (const r of rows) if (r.winner !== null) { won.push(r.damage[r.winner]); lost.push(r.damage[1 - r.winner]); }
  const parts = mean(side.map((d) => Math.floor(d / partsPer)));
  const score = mean(side.map((d) => Math.floor(d / rpPer)));
  const perBattle = (win + loss) / 2 + score; // half won, half lost
  const reasons = {};
  for (const r of rows) reasons[r.reason] = (reasons[r.reason] ?? 0) + 1;
  return [
    `${rows.length} battles on ${[...new Set(rows.map((r) => r.level))].join(', ')}; length ${line(rows.map((r) => r.time))} s; ends ${JSON.stringify(reasons)}; draws ${rows.filter((r) => r.winner === null).length}`,
    `damage per side: ${line(side)}`,
    `  winner ${won.length ? line(won) : '-'}; loser ${lost.length ? line(lost) : '-'}`,
    `units destroyed per side: ${line(rows.flatMap((r) => r.destroyed))}`,
    `partsPer ${partsPer}: ${parts.toFixed(1)} parts a battle, the camo ${camo.name} (${price}) after ${(price / parts).toFixed(1)} battles (p10 side: ${(price / Math.floor(q(side, 0.1) / partsPer)).toFixed(1)}, p90: ${(price / Math.floor(q(side, 0.9) / partsPer)).toFixed(1)})`,
    `rpPer ${rpPer}: ${score.toFixed(2)} score points a battle; winning half: ${perBattle.toFixed(2)} rank points a battle, Commander (2000) after ${(2000 / perBattle).toFixed(0)} battles = ${(1000 / perBattle).toFixed(0)} wins (a draw: ${draw} + the score)`,
  ].join('\n');
}

async function main() {
  const rates = { ...PROGRESS.rewards, partsPer: Number(arg('--parts', PROGRESS.rewards.partsPer)), rpPer: Number(arg('--rp', PROGRESS.rewards.rpPer)) };
  const sum = process.argv.indexOf('--sum');
  if (sum > 0) {
    const files = process.argv.slice(sum + 1).filter((f) => !f.startsWith('--') && fs.existsSync(f));
    return console.log(summary(files.flatMap((f) => fs.readFileSync(f, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l))), rates));
  }
  const name = arg('--level', DEFAULT_LEVEL), n = Number(arg('--battles', 54)), from = Number(arg('--from', 1));
  const level = await loadLevelFromDisk(ROOT, name), nav = buildNavGrid(level), rows = [];
  for (let seed = from; seed < from + n; seed++) {
    const r = battle(level, nav, name, seed);
    rows.push(r);
    if (process.argv.includes('--json')) console.log(JSON.stringify(r));
  }
  if (!process.argv.includes('--json')) console.log(summary(rows, rates));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
