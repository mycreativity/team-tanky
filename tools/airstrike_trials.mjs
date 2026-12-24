// The Vulture's trial fights (issue #437; wiki Spec-2026-12-23-vulture-design, "Trial fights to pass"): `node tools/airstrike_trials.mjs [seeds] [--fights]`, default 40; --fights: without the whole matches.
// Fights on the middle of valley_04, half of the seeds with the sides changed over; then whole matches between two computers, spread over worker processes.
// What tests/airstrike.test.js already proves (every unit gets out in time, at most 64 a flight at the HQ) is not repeated here.

import path from 'node:path';
import { execFile } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import { loadLevelFromDisk } from '../server/level_fs.js';
import { buildNavGrid } from '../src/world/navgrid.js';
import { SIM_DT } from '../src/sim/drive.js';
import { createMatch, drainEvents, orderMove, stepMatch } from '../src/sim/match.js';
import { UNIT_KINDS } from '../src/sim/kinds.js';
import { orderAirstrike, stripLength } from '../src/sim/airstrike.js';
import { bestStrike, createStrikeBrain, strikeSaw } from '../src/sim/bot_airstrike.js';
import { createBot, createBotDriver } from '../src/sim/bot.js';
import { seesTank } from '../src/sim/vision.js';
import { RULES } from '../src/sim/rules.js';
import { battle, field } from './condor_trials.mjs';

const A = RULES.airstrike, ME = fileURLToPath(import.meta.url);
const level = await loadLevelFromDisk(path.resolve(path.dirname(ME), '..'), 'valley_04');
const arena = { level, x: level.minX + level.width / 2, z: level.minZ + level.depth / 2 };
const share = (n, of) => Math.round((100 * n) / of);
const of = (n, k) => Array(n).fill(k);

/** `seeds` whole matches, one side (seed odd: 1) with a Vulture; `none`: neither, to compare. */
function duels(from, seeds, difficulty, none) {
  const out = { n: 0, wins: 0, draws: 0, used: 0, usedWins: 0, sent: 0, down: 0 };
  for (let seed = from; seed < from + seeds; seed++) {
    const w = seed % 2, m = createMatch(level, buildNavGrid(level), { mode: 'duel', seed });
    m.loadouts = [0, 1].map((s) => (s === w && !none ? [...UNIT_KINDS, 'airstrike'] : [...UNIT_KINDS]));
    m.strikeAt[w] = A.loadTime;
    const bots = [0, 1].map((s) => createBotDriver(createBot(s, { seed: seed * 2 + s + 1, difficulty })));
    let sent = 0;
    while (!m.result && m.time < RULES.matchTime + 60) {
      for (const b of bots) b.step(m);
      stepMatch(m);
      for (const e of drainEvents(m)) { if (e.type === 'strikeSent') sent++; if (e.type === 'strikeDown') out.down++; }
    }
    const win = m.result?.winner ?? null;
    out.n++; out.sent += sent;
    if (win === null) out.draws++; else if (win === w) out.wins++;
    if (sent) { out.used++; if (win === w) out.usedWins++; }
  }
  return out;
}

/** Four Jackals in a line on the strip; `off`: they drive off that many seconds after the straight course begins. How many are destroyed. */
function line(seed, off = null, mantis = false) {
  const { m, at, add } = field(arena, seed);
  const foes = [-20, -7, 7, 20].map((a) => add(1, 'light', a, 0)), eye = add(0, 'light', 0, 60);
  for (const t of [...foes, eye]) t.reload = 1e9;
  if (mantis) add(1, 'airdefence', -stripLength() / 2, 14);
  const p = at(-stripLength() / 2, 0), q = at(0, 0);
  stepMatch(m);
  m.money[0] = A.cost;
  const r = orderAirstrike(m, 0, { ...p, heading: Math.atan2(q.z - p.z, q.x - p.x) });
  if (!r.ok) throw new Error(r.reason);
  m.tanks.splice(m.tanks.indexOf(eye), 1); // else the Jackals drive at it
  let down = null, gone = false;
  while (m.time < A.leadTime + 5) {
    if (off !== null && !gone && m.time >= A.leadTime - A.straightTime + off) { gone = true; foes.forEach((t, i) => orderMove(m, 1, [t.id], t.x, t.z + (i % 2 ? 30 : -30))); }
    stepMatch(m);
    for (const e of drainEvents(m)) { if (e.type === 'strikeDown' && down === null) down = true; if (e.type === 'strikeBomb' && down === null) down = false; }
  }
  return { dead: foes.filter((t) => t.hp <= 0).length, down: !!down };
}

/** In a battle(): side 0 sends a Vulture as soon as it may and has a strip for it. */
function sender() {
  const s = createStrikeBrain();
  let n = 0;
  return (m) => {
    if (n++ % 15) return;
    const seen = m.tanks.filter((t) => t.side === 1 && t.hp > 0 && seesTank(m, 0, t));
    strikeSaw(s, seen, m.time);
    if (m.money[0] < A.cost) return;
    const at = bestStrike(m, 0, s.still, [], 'normal');
    if (at) orderAirstrike(m, 0, at);
  };
}

if (process.argv[2] === '--duels') {
  const [from, n, difficulty, none] = process.argv.slice(3);
  console.log(JSON.stringify(duels(+from, +n, difficulty, none === 'none')));
} else {
  const seeds = Number(process.argv[2] ?? 40), all = Array.from({ length: seeds }, (_, i) => i + 1);
  const put = (name, want, v, ok) => console.log(`${ok === null ? ' ' : ok ? 'ok ' : 'NO '} ${name}: ${v} % (${want})`);
  let v = share(all.filter((i) => line(i).dead >= 3).length, seeds); put('four Jackals standing in a line on the strip: at least three destroyed', '100', v, v === 100);
  v = share(all.filter((i) => line(i, 2).dead > 0).length, seeds); put('the same, driving off 2 s after the straight course begins: one or more destroyed', '0', v, v === 0);
  v = share(all.filter((i) => line(i, null, true).down).length, seeds); put('a Mantis beside the start of the strip: down before its first bomb', '60-85', v, v >= 60 && v <= 85);
  const wins = (sides, o) => share(all.map((i) => battle(arena, sides, i, { ...o, tick: sender() })).filter((w) => w === 0).length, seeds);
  const money = A.cost / RULES.bomber.droneCost; // battle's `spare` counts in drones
  v = wins([of(4, 'light'), ['airdefence', ...of(5, 'light')]], { spare: [money, 0] }); put('650K: a flight and four Jackals v a Mantis and five Jackals: wins', 'at most 50', v, v <= 50);
  v = wins([of(4, 'light'), [...of(6, 'light'), 'buggy']], { spare: [money, 0] }); put('650K: a flight and four Jackals v six Jackals and a Hare: wins (no demand)', '-', v, null);
  const escort = ['buggy', ...of(3, 'light')];
  v = wins([escort, ['bomber', ...escort]], { gap: A.loadTime, back: 25, spare: [2 * money, 3] }); put('500K of Vulture (two flights) v 500K of Condor (four drones), each with a Hare and three Jackals: the Vulture wins', '40-60', v, v >= 40 && v <= 60);

  if (process.argv.includes('--fights')) process.exit(0);
  const jobs = Math.max(1, Math.min(8, availableParallelism() - 2)), n = Math.ceil((2 * seeds) / jobs);
  for (const [name, difficulty, none] of [['normal', 'normal', ''], ['hard', 'hard', ''], ['nobody a Vulture, to compare', 'normal', 'none']]) {
    const parts = await Promise.all(Array.from({ length: jobs }, (_, i) => new Promise((ok, no) => execFile(process.execPath, [ME, '--duels', 1 + i * n, n, difficulty, none], (e, o) => (e ? no(e) : ok(JSON.parse(o)))))));
    const t = parts.reduce((a, b) => Object.fromEntries(Object.keys(a).map((k) => [k, a[k] + b[k]])));
    v = share(t.wins, t.n - t.draws);
    put(`whole matches, ${name}: that side wins`, none ? '-' : 'at most 55', v, none ? null : v <= 55);
    console.log(`     ${JSON.stringify(t)}`);
  }
}
