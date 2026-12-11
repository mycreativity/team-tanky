#!/usr/bin/env node
// Issue #130: how the sim and the snapshots grow with the number of tanks, on island_03.
//
//   node tools/perf_units.mjs [counts=10,25,50,100] [--seconds 20] [--profile]
//
// Per count (half per side, two light to one heavy) two scenarios in the real sim (createMatch,
// stepMatch), no bot:
//   fight  the sides in blocks on the open ground west and east of the centre (FIGHT), every tank
//          ordered onto the nearest enemy (as tanky.sandbox.fight);
//   march  the sides in blocks in front of their bases, each ordered to the other base: route
//          search, steering through each other and a running fight on the way.
// Prints per scenario: ms per stepMatch (mean, p95, max) and the share of the 33.3 ms of one
// SIM_DT step (30 Hz), the tanks still alive at the end, and the size of a snapshot
// (encodeSnap for side 0 as server/lobby.js sends it 15 times a second: fog memory, stamp
// cursor, only changed routes) in bytes, as raw JSON, deflated one by one (no context, what the
// server sent before issue #134) and as it goes over the wire now: through ws's own
// PerMessageDeflate with server/ws_deflate.js's settings (context takeover), one stream
// for all the snaps of the run as one connection has. Averages over every snap of the run (15 a
// second); KB/s is the wire size times 15.
// --profile: also a CPU profile of the 100-tank (or largest) fight and march, self time per
// function, top 15 (node:inspector, no packages).

import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { PerMessageDeflate } from 'ws';
import { Session } from 'node:inspector/promises';
import { loadLevelFromDisk } from '../server/level_fs.js';
import { buildNavGrid, regionAt } from '../src/world/navgrid.js';
import { SIM_DT, createTank } from '../src/sim/drive.js';
import { createMatch, drainEvents, groupSlots, orderMove, stepMatch } from '../src/sim/match.js';
import { orderAttack } from '../src/sim/combat.js';
import { createKnown, encodeSnap } from '../src/net/protocol.js';
import { WS_DEFLATE } from '../server/ws_deflate.js';
import { createFogMemory } from '../src/sim/fog_memory.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (name, dflt) => { const i = args.indexOf(name); if (i < 0) return dflt; const v = args[i + 1]; args.splice(i, 2); return v; };
const flag = (name) => { const i = args.indexOf(name); if (i < 0) return false; args.splice(i, 1); return true; };
const seconds = Number(opt('--seconds', 20));
const profile = flag('--profile');
const counts = (args[0] ?? '10,25,50,100').split(',').map(Number);
const SNAP_EVERY = 2; // server/lobby.js: a snapshot every 2 steps, 15 a second

const level = await loadLevelFromDisk(ROOT, 'island_03');
// Open ground with room for a block of 50 (groupSlots at the sandbox's 8.2 m gap); the island is Tiny.
const FIGHT = [{ x: 140, z: 130 }, { x: 320, z: 140 }];
const bases = Object.fromEntries((level.baseSites ?? []).map((s) => [s.side, s]));

function kindsFor(n) { return Array.from({ length: n }, (_, i) => (i % 3 === 2 ? 'heavy' : 'light')); }

/** A match with `n` tanks, half per side, in blocks round spot[side] facing facing[side]. */
function setUp(n, spots, facings) {
  const nav = buildNavGrid(level);
  const m = createMatch(level, nav, { mode: 'sandbox', opening: false, seed: 1 });
  m.tanks = [];
  for (const side of [0, 1]) {
    const kinds = kindsFor(n / 2);
    const { x, z } = spots[side];
    const slots = groupSlots(nav, regionAt(nav, x, z), x, z, kinds.length, facings[side], 8.2);
    if (!slots.ok || slots.points.length < kinds.length) throw new Error(`no room for ${kinds.length} tanks at ${x},${z}`);
    kinds.forEach((kind, i) => {
      const p = slots.points[i];
      m.tanks.push(createTank({ id: m.nextId++, side, kind, x: p.x, z: p.z, heading: facings[side] }));
    });
  }
  return m;
}

const live = (m, s) => m.tanks.filter((t) => t.hp > 0 && t.side === s);

const SCENARIOS = {
  fight(n) {
    const m = setUp(n, FIGHT, [0, Math.PI]);
    for (const s of [0, 1]) for (const t of live(m, s)) {
      let best = null, bestD = Infinity;
      for (const e of live(m, 1 - s)) { const d = Math.hypot(e.x - t.x, e.z - t.z); if (d < bestD) { best = e; bestD = d; } }
      if (best) orderAttack(m, s, [t.id], best.id);
    }
    return m;
  },
  march(n) {
    const a = bases[0], b = bases[1];
    const toward = (from, to) => Math.atan2(to.z - from.z, to.x - from.x);
    const spot = (from, to) => { const f = toward(from, to); return { x: from.x + Math.cos(f) * 40, z: from.z + Math.sin(f) * 40 }; };
    const m = setUp(n, [spot(a, b), spot(b, a)], [toward(a, b), toward(b, a)]);
    for (const s of [0, 1]) {
      const to = spot(s === 0 ? b : a, s === 0 ? a : b);
      const ids = live(m, s).map((t) => t.id);
      for (let i = 0; i < ids.length; i += 32) orderMove(m, s, ids.slice(i, i + 32), to.x, to.z); // MAX_IDS per order online
    }
    return m;
  },
};

/** The bytes `jsons` take over one connection: ws's permessage-deflate as the server negotiates it with a browser. */
async function wireBytes(jsons) {
  const pmd = new PerMessageDeflate({ ...WS_DEFLATE, isServer: true });
  pmd.accept([{ client_max_window_bits: [true] }]);
  let total = 0;
  for (const json of jsons) {
    const data = Buffer.from(json);
    total += await new Promise((resolve, reject) => pmd.compress(data, true, (err, out) => (err ? reject(err) : resolve(out.length))));
  }
  pmd.cleanup();
  return total / jsons.length;
}

async function run(name, n) {
  const m = SCENARIOS[name](n);
  const steps = Math.round(seconds / SIM_DT);
  const ms = [];
  const jsons = [];
  let events = [];
  // As server/lobby.js snaps() for the player of side 0: its fog memory, its stamp cursor and what it already knows.
  const mem = createFogMemory(0);
  const known = createKnown();
  let stamps = 0;
  for (let i = 0; i < steps && !m.result; i++) {
    const t0 = performance.now();
    stepMatch(m);
    ms.push(performance.now() - t0);
    events.push(...drainEvents(m));
    if (i % SNAP_EVERY === 1) {
      mem.update(m);
      const json = JSON.stringify(encodeSnap(m, events, stamps, 0, mem, known));
      stamps = mem.tracks.count;
      mem.settle();
      events = [];
      jsons.push(json);
    }
  }
  const sorted = ms.slice().sort((a, b) => a - b);
  const mean = ms.reduce((a, b) => a + b, 0) / ms.length;
  const raw = jsons.reduce((a, j) => a + Buffer.byteLength(j), 0) / jsons.length;
  const deflated = jsons.reduce((a, j) => a + zlib.deflateRawSync(j).length, 0) / jsons.length;
  return {
    scenario: name, tanks: n, alive: m.tanks.filter((t) => t.hp > 0).length, steps: ms.length,
    meanMs: mean, p95Ms: sorted[Math.floor(sorted.length * 0.95)], maxMs: sorted.at(-1), budget: mean / (SIM_DT * 1000),
    snapRaw: raw, snapDeflated: deflated, snapWire: await wireBytes(jsons),
  };
}

const f1 = (v) => v.toFixed(1), f2 = (v) => v.toFixed(2);
console.log(`island_03, ${seconds} s of match time per run, Node ${process.version}\n`);
console.log('scenario tanks alive  mean ms  p95 ms   max ms  of 33 ms   snap B  defl B  wire B   KB/s raw  KB/s wire');
for (const name of Object.keys(SCENARIOS)) {
  for (const n of counts) {
    await run(name, Math.min(n, 10)); // warm the JIT
    const r = await run(name, n);
    console.log(`${name.padEnd(8)} ${String(r.tanks).padStart(5)} ${String(r.alive).padStart(5)} ${f2(r.meanMs).padStart(8)} ${f2(r.p95Ms).padStart(7)} ${f2(r.maxMs).padStart(8)} ${(f1(r.budget * 100) + ' %').padStart(9)} ${String(Math.round(r.snapRaw)).padStart(8)} ${String(Math.round(r.snapDeflated)).padStart(7)} ${String(Math.round(r.snapWire)).padStart(7)} ${f1(r.snapRaw * 15 / 1024).padStart(10)} ${f1(r.snapWire * 15 / 1024).padStart(10)}`);
  }
}

if (profile) {
  const n = Math.max(...counts);
  const session = new Session();
  session.connect();
  await session.post('Profiler.enable');
  await session.post('Profiler.setSamplingInterval', { interval: 100 });
  for (const name of Object.keys(SCENARIOS)) {
    await session.post('Profiler.start');
    await run(name, n);
    const { profile: p } = await session.post('Profiler.stop');
    const self = new Map();
    const dt = new Map();
    for (let i = 0; i < p.samples.length; i++) dt.set(p.samples[i], (dt.get(p.samples[i]) ?? 0) + (p.timeDeltas[i] ?? 0));
    let total = 0;
    for (const node of p.nodes) {
      const us = dt.get(node.id) ?? 0;
      total += us;
      const f = node.callFrame;
      const key = `${f.functionName || '(anonymous)'}  ${f.url ? (f.url.startsWith('file:') ? path.relative(ROOT, fileURLToPath(f.url)) : f.url) + ':' + (f.lineNumber + 1) : ''}`;
      self.set(key, (self.get(key) ?? 0) + us);
    }
    console.log(`\nCPU profile, ${name} with ${n} tanks: self time, top 15 of ${f1(total / 1000)} ms`);
    for (const [key, us] of [...self].sort((a, b) => b[1] - a[1]).slice(0, 15)) console.log(`${f1(us / total * 100).padStart(5)} %  ${key}`);
  }
  session.disconnect();
}
