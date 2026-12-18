// Records imitation data for the bot's macro policy (story 12): seeded bot-vs-bot duels, one line per macro tick and side
// {o: observation, m: mask (0/1), a: the teacher's action} (bot_brain.js order). Also prints the duels' results, so it doubles as
// the check of what a policy wins.
// Out of date since #298: createBot's `policy` now gets the facts and returns a bot_macro.js decision (no obs or mask), and the teacher is
// the old game's; the retraining issue (Part of #292) brings recording back for the new game, with bot_macro.js as the teacher.
//   node tools/ai/record.mjs --levels island_03,island_01 --seeds 1001-1040 [--old] [--drive teacher|model] [--augment 3] [--out file.jsonl]
// --old: the tests' old opening (2 lights and the Mule a side, no money; tests/helpers/old_opening.js), else the game's rules.
// --drive model: the model plays and the teacher only labels (a DAgger round); default the teacher plays.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadLevelFromDisk } from '../../server/level_fs.js';
import { buildNavGrid } from '../../src/world/navgrid.js';
import { RULES } from '../../src/sim/rules.js';
import { createMatch, stepMatch, drainEvents } from '../../src/sim/match.js';
import { createBot, createBotDriver } from '../../src/sim/bot.js';
import { botModel, maskOf, observe, runOnnx, sample } from '../../src/sim/bot_brain.js';
import { mulberry32 } from '../../src/sim/rng.js';
import { teacher } from './teacher.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i < 0 ? d : process.argv[i + 1]; };
const levels = arg('levels', 'island_03').split(',');
const [s0, s1] = arg('seeds', '1001-1010').split('-').map(Number);
const drive = arg('drive', 'teacher'), out = arg('out', null);
if (process.argv.includes('--old')) { RULES.duelStart = { light: 2, heavy: 0 }; RULES.startMoney = 0; }

const AUGMENT = Number(arg('augment', 3)); // varied copies per tick
/** A copy of facts `f` with a few fields drawn at random (each with its own chance). */
function vary(f, rng) {
  const g = { ...f, own: { ...f.own } }, p = (x) => rng() < x;
  if (p(0.7)) g.money = Math.floor(rng() ** 2 * 3_000_000); // 0 to 3M (issue #32: money x1000)
  if (p(0.2)) g.everSalvage = !g.everSalvage;
  if (p(0.2)) g.threatAt = f.now - rng() * 40;
  if (p(0.15)) g.striking = !g.striking;
  if (p(0.2)) g.wrecks = Math.floor(rng() * 6);
  if (p(0.2)) g.own.salvage = Math.floor(rng() * 3);
  if (p(0.15)) g.hqHurtAt = f.now - rng() * 3 * 60;
  if (p(0.15)) g.raiderNear = !g.raiderNear;
  if (p(0.1)) g.defendUntil = f.now + rng() * 20 - 5;
  if (p(0.1)) g.siteless = !g.siteless;
  if (p(0.1)) g.foeGuns = Math.floor(rng() * 6);
  if (p(0.25)) g.now = rng() * 900;
  if (p(0.2)) { // another army: lights and Bisons, some pulled back
    const l = Math.floor(rng() * 6), h = g.wsLevel ? Math.floor(rng() * 3) : 0;
    g.own.light = l; g.own.heavy = h; g.combat = l + h; g.fighting = g.combat - Math.floor(rng() * Math.min(2, g.combat + 1));
    g.hp = l * RULES.light.hp + h * RULES.heavy.hp; g.live = Math.min(RULES.unitCap, g.combat + (g.own.salvage ?? 0) + (g.own.buggy ?? 0));
  }
  if (p(0.1)) g.foeHp = rng() * 2000;
  if (p(0.05)) g.placing = !g.placing;
  if (p(0.1)) g.buggyAt = f.now + rng() * 120 - 60;
  if (p(0.15) && g.ws) g.ws = { ...g.ws, built: 1 };
  if (p(0.05)) g.hqHp = 0; // story 11: its HQ down, only the Workshop builds (rare in the duels)
  // Story 01 (schema version 2): the Scorpion, its Workshop level and its volleys.
  if (p(0.15) && g.ws?.built >= 1) g.ws = { ...g.ws, level: 1 + Math.floor(rng() * 3), upgrade: 0 };
  if (g.ws) g.wsLevel = g.ws.built >= 1 ? g.ws.level : 0;
  if (p(0.15)) g.own.artillery = +(rng() < 0.5);
  if (p(0.1)) g.foe = { ...g.foe, artillery: Math.floor(rng() * 2) };
  if (p(0.15)) { g.artyReady = (g.own.artillery ?? 0) > 0 && rng() < 0.7 ? 1 : 0; g.artyGroup = g.artyReady > 0 && rng() < 0.5; }
  if ((g.own.artillery ?? 0) === 0) { g.artyReady = 0; g.artyGroup = false; } // no Scorpion, no volley
  // Issue #139 (schema version 3): the Beetle, its Mule and scrap, and enemy turrets seen.
  if (p(0.2)) { g.mortars = Math.floor(rng() * 4); g.own.mortar = Math.min(g.mortars, Math.floor(rng() * 4)); }
  if (p(0.1)) g.foe = { ...g.foe, mortar: Math.floor(rng() * 4) };
  if (p(0.15)) { g.foeWsSeen = rng() < 0.5; g.foeBadgerSeen = rng() < 0.5; g.foeBuildingsSeen = +g.foeWsSeen + +g.foeBadgerSeen + Math.floor(rng() * 2); }
  if (p(0.1)) g.wrecks = 0;
  // Issue #140 (schema version 4): the Lynx.
  if (p(0.2)) { g.lynxes = Math.floor(rng() * 3); g.own.lynx = Math.min(g.lynxes, Math.floor(rng() * 3)); }
  return g;
}
const lines = [];
const wins = [0, 0], reasons = {}, counts = {};
for (const name of levels) {
  const level = await loadLevelFromDisk(ROOT, name);
  for (let seed = s0; seed <= (s1 ?? s0); seed++) {
    const match = createMatch(level, buildNavGrid(level), { mode: 'duel', seed }); // a fresh grid: buildings mark theirs
    const drivers = [0, 1].map((s) => {
      const rng = mulberry32((seed * 7919 + s) >>> 0);
      const put = (obs, mask, a) => { lines.push(JSON.stringify({ o: Array.from(obs, (v) => +v.toFixed(5)), m: mask.map(Number), a })); counts[a] = (counts[a] ?? 0) + 1; };
      const policy = ({ obs, mask, facts }) => {
        const a = teacher(facts, mask);
        put(obs, mask, a);
        // Varied copies, labelled by the teacher too: states the duels rarely reach (a full purse early, a strike flag, a threat) still get the right answer.
        for (let k = 0; k < AUGMENT; k++) { const f = vary(facts, rng), mk = maskOf(f); put(observe(f, mk), mk, teacher(f, mk)); }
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
