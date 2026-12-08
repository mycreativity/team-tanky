// Records imitation data for the bot's macro policy (story 12): seeded bot-vs-bot duels, one line per macro tick and side
// {o: observation, m: mask (0/1), a: the teacher's action} (bot_brain.js order). Also prints the duels' results, so it doubles as
// the check of what a policy wins.
//   node tools/ai/record.mjs --levels island_03,island_01 --seeds 1001-1040 [--old] [--drive teacher|model] [--out file.jsonl]
// --old: the tests' old opening (2 lights a side, no money; tests/helpers/old_opening.js), else the game's rules.
// --drive model: the model plays and the teacher only labels (a DAgger round); default the teacher plays.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadLevelFromDisk } from '../../server/level_fs.js';
import { buildNavGrid } from '../../src/world/navgrid.js';
import { RULES } from '../../src/sim/rules.js';
import { createMatch, stepMatch, drainEvents } from '../../src/sim/match.js';
import { createBot, createBotDriver } from '../../src/sim/bot.js';
import { botModel, runOnnx, sample } from '../../src/sim/bot_brain.js';
import { mulberry32 } from '../../src/sim/rng.js';
import { teacher } from './teacher.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i < 0 ? d : process.argv[i + 1]; };
const levels = arg('levels', 'island_03').split(',');
const [s0, s1] = arg('seeds', '1001-1010').split('-').map(Number);
const drive = arg('drive', 'teacher'), out = arg('out', null);
if (process.argv.includes('--old')) { RULES.duelStart = { light: 2, heavy: 0 }; RULES.startMoney = 0; }

const lines = [];
const wins = [0, 0], reasons = {}, counts = {};
for (const name of levels) {
  const level = await loadLevelFromDisk(ROOT, name);
  for (let seed = s0; seed <= (s1 ?? s0); seed++) {
    const match = createMatch(level, buildNavGrid(level), { mode: 'duel', seed }); // a fresh grid: buildings mark theirs
    const drivers = [0, 1].map((s) => {
      const rng = mulberry32((seed * 7919 + s) >>> 0);
      const policy = ({ obs, mask, facts }) => {
        const a = teacher(facts, mask);
        lines.push(JSON.stringify({ o: Array.from(obs, (v) => +v.toFixed(5)), m: mask.map(Number), a }));
        counts[a] = (counts[a] ?? 0) + 1;
        return drive === 'model' ? sample(runOnnx(botModel(), obs), mask, RULES.bot.normal, rng) : a;
      };
      return createBotDriver(createBot(s, { seed: seed * 31 + s, policy }));
    });
    while (!match.result && match.time < RULES.matchTime + 1) { for (const d of drivers) d.step(match); stepMatch(match); drainEvents(match); }
    if (match.result?.winner != null) wins[match.result.winner]++;
    const r = match.result?.reason ?? 'none';
    reasons[r] = (reasons[r] ?? 0) + 1;
  }
}
if (out) fs.writeFileSync(out, lines.join('\n') + '\n');
console.log(JSON.stringify({ levels, seeds: `${s0}-${s1}`, drive, wins, reasons, samples: lines.length, actions: counts }));
