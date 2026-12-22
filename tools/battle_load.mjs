#!/usr/bin/env node
// How many battles can one server run at once (#269)? Steps N battles next to each other as server/journey/manager.js does and prints how
// long a step takes, against half of SIM_DT (the budget: the other half is for the sockets, the files and everything else on the machine).
//
//   node tools/battle_load.mjs [--battles 1,2,4,8] [--minutes 6] [--level valley_01]
//
// A battle here is a lobby of two connections on the real level, with a bot for each side that orders as a person could, so there is always
// fighting and both sides get their snapshots; everything the server does in a step counts: orders, the bots, the rules, the snapshots and
// their JSON. Not in it: compressing and sending (another thread) and garbage collection between steps. A real battle has one bot or none,
// so this is on the safe side. A battle that ends is followed by a new one. Per N: the mean step of one battle, and of all N together the
// mean, the 99th percentile and the longest. The largest N whose 99th percentile stays under the budget is what the machine can carry
// (there is no cap unless BATTLE_CAP sets one, #367).
//
// The number is only true for the machine it ran on: run it on the server itself, inside the container when there is one, while the game is
// in use. tools/ is not in the image, so copy this file to /app/server/ in it first (README).

import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createLobby } from '../server/lobby.js';
import { loadLevelFromDisk } from '../server/level_fs.js';
import { buildNavGrid } from '../src/world/navgrid.js';
import { createMatch } from '../src/sim/match.js';
import { createBot, createBotDriver } from '../src/sim/bot.js';
import { SIM_DT } from '../src/sim/drive.js';

const arg = (name, value) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? value : process.argv[i + 1]; };
const COUNTS = arg('battles', '1,2,4,8').split(',').map(Number);
const MINUTES = Number(arg('minutes', 6));
const LEVEL = arg('level', 'valley_01');
const BUDGET = (SIM_DT * 1000) / 2;

const level = await loadLevelFromDisk(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), LEVEL);
let seed = 0, clock = 0, bytes = 0;

function battle() {
  const conns = [{}, {}];
  const lobby = createLobby({
    createMatch: () => createMatch(level, buildNavGrid(level), { mode: 'duel', seed: ++seed }), now: () => clock, defaultLevel: LEVEL, abandonTime: null,
    send: (conn, msg) => { bytes += JSON.stringify(msg).length; return true; },
  });
  for (const c of conns) { lobby.open(c); lobby.message(c, { type: 'hello', token: null, level: LEVEL }); }
  for (const c of conns) lobby.message(c, { type: 'play', level: LEVEL });
  const bots = [0, 1].map((side) => createBotDriver(createBot(side, { seed: seed * 2 + side })));
  return { lobby, step() { for (const b of bots) b.step(lobby.match); lobby.step(); } };
}

const at = (sorted, share) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))];
const ms = (v) => v.toFixed(2).padStart(7);
const load = () => os.loadavg().map((v) => v.toFixed(1)).join(' ');

console.log(`${os.cpus()[0].model}, ${os.cpus().length} cores, Node ${process.version}; ${LEVEL}, ${MINUTES} minutes of battle; budget ${BUDGET.toFixed(1)} ms a step`);
console.log('battles | one, mean | all, mean |     p99 |     max | over budget | kB/s per battle | load');
for (const n of COUNTS) {
  const rooms = Array.from({ length: n }, () => null);
  const steps = Math.round((MINUTES * 60) / SIM_DT);
  const times = new Float64Array(steps);
  bytes = 0;
  for (let i = 0; i < steps; i++) {
    clock = i * SIM_DT;
    for (let k = 0; k < n; k++) if (!rooms[k] || rooms[k].lobby.state !== 'playing') rooms[k] = battle(); // outside the clock: the start is measured below
    const t0 = performance.now();
    for (const r of rooms) r.step();
    times[i] = performance.now() - t0;
  }
  const mean = times.reduce((a, b) => a + b, 0) / steps, over = times.filter((v) => v > BUDGET).length;
  times.sort();
  const fought = rooms.map((r) => r.lobby.match).reduce((a, m) => ({ units: a.units + m.tanks.length / n, damage: a.damage + (m.stats[0].damageDone + m.stats[1].damageDone) / n }), { units: 0, damage: 0 });
  console.log(`${String(n).padStart(7)} | ${ms(mean / n)}   | ${ms(mean)}   | ${ms(at(times, 0.99))} | ${ms(times.at(-1))} | ${((over / steps) * 100).toFixed(2).padStart(9)} % | ${(bytes / 1000 / (MINUTES * 60) / n).toFixed(0).padStart(15)} | ${load()}`);
  console.log(`        | at the end a battle has ${fought.units.toFixed(0)} units and ${fought.damage.toFixed(0)} damage done, on average`);
}
const t0 = performance.now();
for (let i = 0; i < 10; i++) battle();
console.log(`starting a battle: ${((performance.now() - t0) / 10).toFixed(0)} ms, once, in between two steps of the others`);
