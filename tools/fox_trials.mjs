// The Fox's trial fights (issue #429; wiki Spec-2026-12-23-fox-design, "Trial fights to pass"), in the real sim, seeded, half of them with the sides changed over:
//   node tools/fox_trials.mjs [stand|money|badgers|hq|owl|volley|all] [seeds, default 40]
//   stand    three Foxes (210K) against two Jackals, one Bison and two Lynxes: standing still, and driving away while they reload
//   money    900K of Foxes against 900K of each other kind (duel_matrix.mjs duel)
//   badgers  600K of Foxes against four Badgers (duel_matrix.mjs badgerTrial), and Jackals to compare
//   hq       three Foxes from 50 m at an HQ with only its launcher on the live level, and two Jackals to compare
//   owl      the Owl's own fights (owl_trials.mjs owlFight), with two (140K) or three (210K) Foxes for the Owl's 180K, over its four plans
//   volley   not a fight: many Foxes that fire at the same moment. The shells in flight, how many the page can draw at once (TRACER_MAX), and the bytes a second to
//            one player, raw and deflated as the server does (ws_deflate.js: one stream), over the busiest second; other kinds to compare

import zlib from 'node:zlib';
import { pathToFileURL } from 'node:url';
import { buildNavGrid, nearestDrivable } from '../src/world/navgrid.js';
import { SIM_DT, createTank } from '../src/sim/drive.js';
import { createMatch, drainEvents, orderMove, stepMatch } from '../src/sim/match.js';
import { orderAttack } from '../src/sim/combat.js';
import { hqOf } from '../src/sim/structures.js';
import { encodeSnap } from '../src/net/protocol.js';
import { mulberry32 } from '../src/sim/rng.js';
import { RULES } from '../src/sim/rules.js';
import { DEFAULT_LEVEL } from '../src/net/levels.js';
import { NAME, badgerTrial, duel, fixtureArena, levelArena } from './duel_matrix.mjs';
import { INSTEAD, owlTrials } from './owl_trials.mjs';
import { arenas } from './balance.mjs';

const FOX = 'raider';
const APART = 90; // metres between the two groups at the start of a stand
const THINK = 0.5; // seconds between two orders of a player
const RUN = { within: 75, by: 25, until: 2.5 }; // drives `by` m further while an enemy is `within` m, until so many seconds before it is loaded
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

/** `ours` [kinds] of side 0 against `theirs` of side 1; `run`: ours drive away from the nearest enemy while they reload. {winner 0 | 1 | null, left: [n, n]} */
export function stand(arena, ours, theirs, seed, run) {
  const nav = buildNavGrid(arena.level), m = createMatch(arena.level, nav, { mode: 'sandbox', seed }), jitter = mulberry32(seed * 7919 + 5);
  const spot = arena.spots[seed % arena.spots.length], flip = seed % 2 ? -1 : 1;
  m.tanks = [];
  for (const [side, kinds] of [ours, theirs].entries()) kinds.forEach((kind, i) => {
    const s = (side ? 1 : -1) * flip, across = (i - (kinds.length - 1) / 2) * 8;
    m.tanks.push(createTank({ id: m.nextId++, side, kind, x: spot.x + s * spot.dx * APART / 2 - spot.dz * across + jitter() * 2, z: spot.z + s * spot.dz * APART / 2 + spot.dx * across + jitter() * 2, heading: Math.atan2(-s * spot.dz, -s * spot.dx) }));
  });
  if (seed % 2) m.tanks.reverse();
  const live = (s) => m.tanks.filter((t) => t.side === s && t.hp > 0);
  let next = 0;
  while (live(0).length && live(1).length && m.time < 180) {
    if (m.time >= next) {
      next = m.time + THINK;
      for (const t of m.tanks) {
        const foe = t.hp > 0 && live(1 - t.side).sort((a, b) => dist(a, t) - dist(b, t) || a.id - b.id)[0];
        if (!foe) continue;
        if (run && t.side === 0 && !t.burst && t.reload > RUN.until) {
          const d = dist(t, foe) || 1;
          if (d < RUN.within) orderMove(m, 0, [t.id], t.x + ((t.x - foe.x) / d) * RUN.by, t.z + ((t.z - foe.z) / d) * RUN.by);
        } else if (t.target !== foe.id) orderAttack(m, t.side, [t.id], foe.id);
      }
    }
    stepMatch(m); drainEvents(m);
  }
  const left = [live(0).length, live(1).length];
  return { winner: left[0] && !left[1] ? 0 : left[1] && !left[0] ? 1 : null, left };
}

/** `n` of `kind` from 50 m at the enemy HQ, which has only its launcher, until they are dead (or 400 s). {hq: the share of its health left, left: units} */
export function atHq(arena, kind, n, seed) {
  const nav = buildNavGrid(arena.level), m = createMatch(arena.level, nav, { mode: 'duel', seed }), side = seed % 2, a = hqOf(m, side), e = hqOf(m, 1 - side), full = e.hp;
  const d = dist(a, e), ux = (e.x - a.x) / d, uz = (e.z - a.z) / d;
  for (let i = 0; i < n; i++) {
    const c = (i - (n - 1) / 2) * 8, p = nearestDrivable(nav, e.x - ux * 50 - uz * c, e.z - uz * 50 + ux * c, 30, arena.region ?? 0);
    m.tanks.push(createTank({ id: m.nextId++, side, kind, x: p.x, z: p.z, heading: Math.atan2(uz, ux) }));
  }
  const mine = () => m.tanks.filter((t) => t.side === side && t.hp > 0);
  while (mine().length && e.hp > 0 && m.time < 400) {
    for (const t of mine()) if (t.target !== e.id) orderAttack(m, side, [t.id], e.id);
    stepMatch(m); drainEvents(m);
  }
  return { hq: Math.max(0, e.hp) / full, left: mine().length };
}

/** `n` of `kind`, loaded, at 38 m (or just inside their range) from four Bisons that neither move, fire nor die, for 14 s: {shells: most in flight, over: seconds with more than `drawn`, raw, wire: bytes in the busiest second}. */
export function volley(arena, kind, n, drawn, seed = 1) {
  const m = createMatch(arena.level, buildNavGrid(arena.level), { mode: 'sandbox', seed }), c = arena.spots[0], far = Math.min(38, RULES[kind].range - 2);
  m.tanks = [];
  for (let i = 0; i < 4; i++) { const t = createTank({ id: m.nextId++, side: 1, kind: 'heavy', x: c.x + (i % 2) * 8, z: c.z + (i >> 1) * 8 }); t.hp = 1e6; t.reload = 1e9; m.tanks.push(t); }
  for (let i = 0; i < n; i++) { const a = (i / n) * 2 * Math.PI, x = c.x + 4 + Math.cos(a) * far, z = c.z + 4 + Math.sin(a) * far; m.tanks.push(createTank({ id: m.nextId++, side: 0, kind, x, z, heading: a + Math.PI })); }
  const pack = zlib.createDeflateRaw({ memLevel: 8 }), sizes = [];
  let shells = 0, over = 0, out = 0;
  pack.on('data', (b) => { out += b.length; });
  const send = async (text) => { const was = out; pack.write(text); await new Promise((r) => { pack.flush(zlib.constants.Z_SYNC_FLUSH, r); }); return out - was; };
  return (async () => {
    while (m.time < 14) {
      stepMatch(m);
      const text = JSON.stringify(encodeSnap(m, drainEvents(m), 0, 0));
      sizes.push([text.length, await send(text)]);
      shells = Math.max(shells, m.shells.length); if (m.shells.length > drawn) over += SIM_DT;
    }
    const a = Math.round(1 / SIM_DT), busiest = (k) => Math.max(...sizes.slice(0, -a).map((_, i) => sizes.slice(i, i + a).reduce((s, x) => s + x[k], 0)));
    return { shells, over, raw: busiest(0), wire: busiest(1), quiet: sizes.slice(-a).reduce((s, x) => s + x[1], 0) };
  })();
}

const of = (n, kind) => Array(n).fill(kind);
const pct = (n, all) => Math.round((100 * n) / all);

async function main([what = 'all', count = '40']) {
  const seeds = Array.from({ length: +count }, (_, i) => i + 1), on = (k) => what === 'all' || what === k, field = fixtureArena();
  const say = (name, value, want = '', ok = null) => console.log(`${ok === null ? '    ' : ok ? 'ok  ' : 'MISS'} ${name}: ${value}${want && ` (goal: ${want})`}`);
  if (on('stand')) for (const [foe, n] of [['light', 2], ['heavy', 1], ['lynx', 2]]) for (const run of [false, true]) {
    const r = seeds.map((s) => stand(field, of(3, FOX), of(n, foe), s, run)), won = pct(r.filter((x) => x.winner === 0).length, r.length), goal = foe !== 'light' ? null : run ? won >= 65 : won <= 40;
    say(`three Foxes v ${n} ${NAME[foe]}, ${run ? 'driving away' : 'standing still'}`, `wins ${won} %, loses ${pct(r.filter((x) => x.winner === 1).length, r.length)} %, ${(r.reduce((a, x) => a + x.left[0], 0) / r.length).toFixed(1)} Foxes left`, goal === null ? '' : run ? 'at least 65 %' : 'at most 40 %', goal);
  }
  if (on('money')) for (const foe of ['heavy', 'buggy', 'laser', 'lynx', 'light', 'mortar', 'atgm']) {
    const r = seeds.map((s) => duel(field, [FOX, foe], s)), won = pct(r.filter((x) => x.winner === 0).length, r.length);
    const goal = foe === 'heavy' ? won >= 70 : ['buggy', 'laser', 'lynx'].includes(foe) ? won <= 30 : null;
    say(`900K of Foxes v 900K of ${NAME[foe]}`, `wins ${won} %, loses ${pct(r.filter((x) => x.winner === 1).length, r.length)} %`, goal === null ? '' : foe === 'heavy' ? 'at least 70 %' : 'at most 30 %', goal);
  }
  if (on('badgers')) for (const kind of [FOX, 'light']) {
    const won = pct(seeds.filter((s) => badgerTrial(field, kind, s).winner === 'attack').length, seeds.length), goal = kind === FOX ? won >= 25 && won <= 55 : null;
    say(`600K of ${NAME[kind]} v four Badgers`, `wins ${won} %`, goal === null ? '' : '25 to 55 %', goal);
  }
  if (on('hq')) {
    const arena = await levelArena(DEFAULT_LEVEL);
    for (const [kind, n] of [[FOX, 3], ['light', 2]]) {
      const r = seeds.map((s) => atHq(arena, kind, n, s)), keeps = Math.round((100 * r.reduce((a, x) => a + x.hq, 0)) / r.length), goal = kind === FOX ? keeps >= 75 : null;
      say(`${n} ${NAME[kind]} at an HQ with only its launcher, ${DEFAULT_LEVEL}`, `it keeps ${keeps} %, ${(r.reduce((a, x) => a + x.left, 0) / r.length).toFixed(1)} left`, goal === null ? '' : 'at least 75 %', goal);
    }
  }
  if (on('owl')) {
    const others = { '2 Foxes': of(2, FOX), '3 Foxes': of(3, FOX) }, arena = (await arenas())[0];
    Object.assign(INSTEAD, others);
    for (const name of Object.keys(others)) {
      const r = owlTrials(arena, seeds.length, { others: [name] }), sum = (k) => r.reduce((a, x) => a + x[k], 0);
      say(`an army with an Owl (180K) v the same with ${name} for it`, `the Owl's side wins ${pct(sum('wins'), sum('n') - sum('draws'))} % over ${r.length} plans (${r.map((x) => x.share).join(', ')})`);
    }
  }
  if (on('volley')) for (const [kind, n] of [[FOX, 5], [FOX, 10], [FOX, 15], ['light', 15], ['buggy', 15], ['lynx', 15]]) {
    const drawn = 96, r = await volley(field, kind, n, drawn); // TRACER_MAX of src/render/combat_view.js (that file needs a browser)
    say(`${n} ${NAME[kind]} firing together`, `at most ${r.shells} shells in flight, ${Math.max(0, r.shells - drawn)} of them not drawn (over ${drawn} for ${r.over.toFixed(2)} s in 14 s); busiest second ${(r.raw / 1000).toFixed(0)} kB raw, ${(r.wire / 1000).toFixed(1)} kB on the wire`);
  }
  console.log(`${seeds.length} fights each; RULES.raider hp ${RULES[FOX].hp}, damage ${RULES[FOX].salvo} x ${RULES[FOX].damage}, reload ${RULES[FOX].reload}`);
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main(process.argv.slice(2));
