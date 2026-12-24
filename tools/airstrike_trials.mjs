// The Vulture's trial fights (issue #437; wiki Spec-2026-12-23-vulture-design, "Trial fights to pass"): `node tools/airstrike_trials.mjs [seeds] [--fights]`, default 40; --fights: without the whole matches.
// `node tools/airstrike_trials.mjs --meter [seeds]`: how fast the meter fills in matches between two computers that send none, for RULES.airstrike.fill.
// Fights on the middle of valley_04, half of the seeds with the sides changed over; then whole matches between two computers, spread over worker processes (JOBS, default 2: the laptop is somebody's).
// What tests/airstrike.test.js already proves (every unit gets out in time, at most 64 a flight at the HQ) is not repeated here.

import path from 'node:path';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { loadLevelFromDisk } from '../server/level_fs.js';
import { buildNavGrid } from '../src/world/navgrid.js';
import { SIM_DT } from '../src/sim/drive.js';
import { createMatch, drainEvents, orderMove, stepMatch } from '../src/sim/match.js';
import { UNIT_KINDS } from '../src/sim/kinds.js';
import { orderAirstrike, stripLength, strikeFill } from '../src/sim/airstrike.js';
import { createBot, createBotDriver } from '../src/sim/bot.js';
import { RULES } from '../src/sim/rules.js';
import { field } from './condor_trials.mjs';

const A = RULES.airstrike, ME = fileURLToPath(import.meta.url);
const level = await loadLevelFromDisk(path.resolve(path.dirname(ME), '..'), 'valley_04');
const arena = { level, x: level.minX + level.width / 2, z: level.minZ + level.depth / 2 };
const share = (n, of) => Math.round((100 * n) / of);
const JOBS = Math.max(1, Number(process.env.JOBS ?? 2));
/** The parts of a run of `total` seeds, each `node <this> <mode> <from> <n> ...more` in a process of its own. */
const spread = (mode, total, ...more) => { const n = Math.ceil(total / JOBS); return Promise.all(Array.from({ length: JOBS }, (_, i) => new Promise((ok, no) => execFile(process.execPath, [ME, mode, 1 + i * n, n, ...more], { maxBuffer: 1e8 }, (e, o) => (e ? no(e) : ok(JSON.parse(o))))))); };

/** `seeds` whole matches in which both meters run and nobody sends: [{time, winner, at: [[charge of side 0, of side 1] every 5 s]}]. */
function meters(from, seeds, difficulty) {
  A.fill = Infinity;
  const out = [];
  for (let seed = from; seed < from + seeds; seed++) {
    const m = createMatch(level, buildNavGrid(level), { mode: 'duel', seed }), at = [];
    const bots = [0, 1].map((s) => createBotDriver(createBot(s, { seed: seed * 2 + s + 1, difficulty })));
    while (!m.result && m.time < RULES.matchTime + 60) {
      for (const b of bots) b.step(m);
      stepMatch(m); drainEvents(m);
      if (m.time >= at.length * 5) at.push(m.strikeCharge.map(Math.round));
    }
    out.push({ time: Math.round(m.time), winner: m.result?.winner ?? null, at });
  }
  return out;
}

/** `seeds` whole matches, one side (seed odd: 1) with a Vulture; `none`: neither, to compare. */
function duels(from, seeds, difficulty, none) {
  const out = { n: 0, wins: 0, draws: 0, used: 0, usedWins: 0, full: 0, down: 0 };
  for (let seed = from; seed < from + seeds; seed++) {
    const w = seed % 2, m = createMatch(level, buildNavGrid(level), { mode: 'duel', seed });
    m.loadouts = [0, 1].map((s) => (s === w && !none ? [...UNIT_KINDS, 'airstrike'] : [...UNIT_KINDS]));
    const bots = [0, 1].map((s) => createBotDriver(createBot(s, { seed: seed * 2 + s + 1, difficulty })));
    let sent = 0;
    while (!m.result && m.time < RULES.matchTime + 60) {
      for (const b of bots) b.step(m);
      stepMatch(m);
      for (const e of drainEvents(m)) { if (e.type === 'strikeSent') sent++; if (e.type === 'strikeDown') out.down++; }
    }
    const win = m.result?.winner ?? null;
    out.n++; if (!none && (sent || strikeFill(m, w) === 100)) out.full++;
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
  m.strikeCharge[0] = A.fill;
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

if (process.argv[2] === '--duels') {
  const [from, n, difficulty, none] = process.argv.slice(3);
  console.log(JSON.stringify(duels(+from, +n, difficulty, none === 'none')));
} else if (process.argv[2] === '--charge') {
  console.log(JSON.stringify(meters(+process.argv[3], +process.argv[4], process.argv[5])));
} else if (process.argv[2] === '--meter') {
  const q = (a, p) => (a.length ? [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(p * a.length))] : null), seeds = Number(process.argv[3] ?? 40);
  for (const difficulty of ['normal', 'hard']) {
    const all = (await spread('--charge', seeds, difficulty)).flat(), sides = all.flatMap((r) => [0, 1].map((s) => ({ r, s, won: r.winner === s, lost: r.winner === 1 - s })));
    console.log(`${difficulty}: ${all.length} matches, length median ${q(all.map((r) => r.time), 0.5)} s, ${all.filter((r) => r.winner === null).length} draws`);
    for (const fill of [1000, 1500, 2000, 2500, 3000, 3500, 4000, 5000, 6000]) {
      const full = (list) => list.map(({ r, s }) => { const i = r.at.findIndex((c) => c[s] >= fill); return i < 0 ? null : { t: i * 5, share: (i * 5) / r.time }; });
      const f = full(sides), g = f.filter(Boolean), at = (l) => q(full(l).filter(Boolean).map((x) => x.t), 0.5);
      console.log(`  fill ${fill}: full in ${share(g.length, f.length)} %, after ${q(g.map((x) => x.t), 0.1)} / ${q(g.map((x) => x.t), 0.5)} / ${q(g.map((x) => x.t), 0.9)} s (p10, median, p90), at ${Math.round(100 * q(g.map((x) => x.share), 0.5))} % of the match; winner ${at(sides.filter((x) => x.won))} s, loser ${at(sides.filter((x) => x.lost))} s`);
    }
  }
} else {
  const seeds = Number(process.argv[2] ?? 40), all = Array.from({ length: seeds }, (_, i) => i + 1);
  const put = (name, want, v, ok) => console.log(`${ok === null ? ' ' : ok ? 'ok ' : 'NO '} ${name}: ${v} % (${want})`);
  let v = share(all.filter((i) => line(i).dead >= 3).length, seeds); put('four Jackals standing in a line on the strip: at least three destroyed', '100', v, v === 100);
  v = share(all.filter((i) => line(i, 2).dead > 0).length, seeds); put('the same, driving off 2 s after the straight course begins: one or more destroyed', '0', v, v === 0);
  v = share(all.filter((i) => line(i, null, true).down).length, seeds); put('a Mantis beside the start of the strip: down before its first bomb', '60-85', v, v >= 60 && v <= 85);

  if (process.argv.includes('--fights')) process.exit(0);
  for (const [name, difficulty, none] of [['normal', 'normal', ''], ['hard', 'hard', ''], ['nobody a Vulture, to compare', 'normal', 'none']]) {
    const parts = await spread('--duels', 2 * seeds, difficulty, none);
    const t = parts.reduce((a, b) => Object.fromEntries(Object.keys(a).map((k) => [k, a[k] + b[k]])));
    v = share(t.wins, t.n - t.draws);
    put(`whole matches, ${name}: that side wins`, none ? '-' : 'at most 55', v, none ? null : v <= 55);
    console.log(`     ${JSON.stringify(t)}`);
  }
}
