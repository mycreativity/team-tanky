#!/usr/bin/env node
// How much a level costs a phone to draw (#500): 20 units against 20 with their shells and craters in the middle, on the phone presets at
// 844 x 390, at three zoom levels. Levels in turn, some rounds of them, because runs beside other work differ.
//   python3 -m http.server 8500 --bind 127.0.0.1 &
//   PORT=8500 node tools/level_speed.mjs valley_04,valley_05 [--rounds 3] [--presets medium,low] [--widths 75,130,270] [--json file]
// Per level, preset and width: the median and the least ms per render over the rounds (gl.readPixels waits for the GPU; the fight stands
// still), draw calls, triangles, and the GPU memory of textures, buffers and targets as they were asked for (counted at the WebGL calls).
// A laptop in phone emulation is not a phone: compare levels with it, never read a frame rate from it.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (name, or) => { const i = process.argv.indexOf(name); return i < 0 ? or : process.argv[i + 1]; };
const levels = (process.argv[2] ?? 'valley_04').split(','), rounds = +arg('--rounds', 3), presets = arg('--presets', 'medium,low').split(','), widths = arg('--widths', '75,130,270').split(',').map(Number);

/** In the page before its own scripts: counts what WebGL is asked to keep. */
const COUNT = `(() => {
  const P = WebGL2RenderingContext.prototype, live = new Map(), bound = new Map(); let unit = 0;
  globalThis.__gpu = () => { let tex = 0, buf = 0, rb = 0; for (const [, v] of live) { if (v.k === 't') tex += v.n; else if (v.k === 'b') buf += v.n; else rb += v.n; } return { textures: tex, buffers: buf, targets: rb }; };
  const bits = (f) => ({ 0x93B0: 8, 0x93D0: 8, 0x93B7: 2, 0x93D7: 2, 0x8229: 8, 0x822B: 16, 0x822D: 16, 0x822E: 32, 0x8230: 32, 0x881A: 64, 0x8814: 128, 0x8C3A: 32, 0x81A5: 16, 0x81A6: 32, 0x88F0: 32, 0x8CAC: 32 })[f] ?? 32;
  const wrap = (name, fn) => { const was = P[name]; P[name] = function (...a) { fn.call(this, a); return was.apply(this, a); }; };
  wrap('activeTexture', (a) => { unit = a[0]; });
  wrap('bindTexture', (a) => bound.set(unit + ':' + a[0], a[1]));
  wrap('bindBuffer', (a) => bound.set('b' + a[0], a[1]));
  wrap('bindRenderbuffer', (a) => bound.set('r', a[1]));
  const face = (t) => (t >= 0x8515 && t <= 0x851A ? 0x8513 : t);
  const add = (target, n) => { const o = bound.get(unit + ':' + face(target)); if (o) { const v = live.get(o) ?? { k: 't', n: 0 }; v.n += n; live.set(o, v); } };
  const chain = (levels, w, h, d, f, flat) => { let n = 0; for (let i = 0; i < levels; i++) n += Math.max(1, w >> i) * Math.max(1, h >> i) * (flat ? d : Math.max(1, d >> i)) * bits(f) / 8; return n; };
  wrap('texStorage2D', (a) => add(a[0], chain(a[1], a[3], a[4], a[0] === 0x8513 ? 6 : 1, a[2], true)));
  wrap('texStorage3D', (a) => add(a[0], chain(a[1], a[3], a[4], a[5], a[2], a[0] === 0x8C1A)));
  wrap('texImage2D', (a) => { if (a.length >= 9) add(a[0], a[3] * a[4] * bits(a[2]) / 8); });
  wrap('compressedTexImage2D', (a) => add(a[0], a[6]?.byteLength ?? 0));
  wrap('bufferData', (a) => { const o = bound.get('b' + a[0]); if (o) live.set(o, { k: 'b', n: typeof a[1] === 'number' ? a[1] : a[1]?.byteLength ?? 0 }); });
  wrap('renderbufferStorage', (a) => { const o = bound.get('r'); if (o) live.set(o, { k: 'r', n: a[2] * a[3] * bits(a[1]) / 8 }); });
  wrap('renderbufferStorageMultisample', (a) => { const o = bound.get('r'); if (o) live.set(o, { k: 'r', n: a[1] * a[3] * a[4] * bits(a[2]) / 8 }); });
  for (const n of ['deleteTexture', 'deleteBuffer', 'deleteRenderbuffer']) wrap(n, (a) => live.delete(a[0]));
})()`;

/** In the page: the fight, then every width. */
const page = (views) => `(async () => {
  const w = globalThis.wolfram, m = w.sandbox.match, { unitAt } = await import('/src/sim/air_trial.js'), { mulberry32 } = await import('/src/sim/rng.js'), { orderAttack } = await import('/src/sim/combat.js');
  const [a, b] = w.level.bases, c = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 }, h = Math.atan2(b.z - a.z, b.x - a.x), fx = Math.cos(h), fz = Math.sin(h);
  const KINDS = ['heavy', 'lynx', 'light', 'raider', 'picket', 'light', 'heavy', 'lynx', 'mortar', 'laser'];
  m.rng = mulberry32(500); m.tanks.length = 0;
  for (const side of [0, 1]) for (let i = 0; i < 20; i++) {
    const out = side ? 1 : -1, ahead = out * (12 + Math.floor(i / 7) * 8), across = (i % 7 - 3) * 8.5;
    const t = unitAt(m, side, KINDS[i % 10], c.x + fx * ahead - fz * across, c.z + fz * ahead + fx * across, side ? h + Math.PI : h);
    t.maxHp = t.hp = 1e6;
  }
  for (const side of [0, 1]) { const own = m.tanks.filter((t) => t.side === side), foe = m.tanks.filter((t) => t.side !== side); own.forEach((t, i) => orderAttack(m, side, [t.id], foe[i % foe.length].id)); }
  w.sandbox.skip(12);
  await new Promise((r) => setTimeout(r, 4000)); // the far bake, the last textures, and shells in the air
  const gl = w.renderer.getContext(), px = new Uint8Array(4), out = [];
  const draw = w.effects ? () => w.effects.render(w.scene, w.camera) : () => w.renderer.render(w.scene, w.camera);
  const real = globalThis.requestAnimationFrame; globalThis.requestAnimationFrame = () => 0; // the page's own frames stand still
  await new Promise((r) => setTimeout(r, 60));
  for (const width of ${JSON.stringify(views)}) {
    globalThis.requestAnimationFrame = real;
    w.rig.focus.x = c.x; w.rig.focus.z = c.z; w.rig.viewWidth = width; w.rig.update(); w.render();
    await new Promise((r) => setTimeout(r, 900));
    globalThis.requestAnimationFrame = () => 0;
    await new Promise((r) => setTimeout(r, 60));
    const info = w.renderer.info, auto = info.autoReset; info.autoReset = false; info.reset(); draw(); const calls = info.render.calls, triangles = info.render.triangles; info.autoReset = auto;
    const one = () => { draw(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); };
    for (let i = 0; i < 20; i++) one();
    const runs = []; for (let k = 0; k < 7; k++) { const s = performance.now(); for (let i = 0; i < 40; i++) one(); runs.push((performance.now() - s) / 40); }
    runs.sort((x, y) => x - y);
    out.push({ width: +w.rig.viewWidth.toFixed(0), ms: +runs[3].toFixed(3), calls, triangles });
  }
  globalThis.requestAnimationFrame = real;
  return { views: out, units: m.tanks.length, gpu: globalThis.__gpu(), ratio: w.renderer.getPixelRatio(), size: [gl.drawingBufferWidth, gl.drawingBufferHeight] };
})().catch((e) => ({ error: String(e?.stack ?? e) }))`;

const all = {};
for (let r = 0; r < rounds; r++) for (const preset of presets) for (const level of r % 2 ? [...levels].reverse() : levels) {
  const run = spawnSync(process.execPath, [path.join(ROOT, 'tools/screenshot.mjs'), `sandbox&debug&level=${level}&preset=${preset}`, `/tmp/level_speed_${level}_${preset}.jpg`, '--phone', '--init', COUNT, '--eval', page(widths)], { encoding: 'utf8', env: process.env });
  const text = run.stdout.split('\n').find((l) => l.startsWith('eval: '))?.slice(6);
  if (!text || text === 'undefined') { console.error(`${level} ${preset}: no answer\n${run.stdout.slice(0, 400)}${run.stderr.slice(0, 800)}`); continue; }
  const got = JSON.parse(text);
  if (got.error) { console.error(`${level} ${preset}: ${got.error}\n${run.stderr.slice(0, 1200)}`); continue; }
  (all[`${level} ${preset}`] ??= []).push(got);
}
const MB = (n) => (n / 2 ** 20).toFixed(1);
console.log('| level | preset | view m | ms median | ms least | draw calls | triangles | GPU MiB: textures, buffers, targets |\n|---|---|---|---|---|---|---|---|');
for (const [key, runs] of Object.entries(all).sort()) runs[0].views.forEach((v, i) => {
  const ms = runs.map((x) => x.views[i].ms).sort((x, y) => x - y), g = runs[0].gpu;
  console.log(`| ${key.replace(' ', ' | ')} | ${v.width} | ${ms[ms.length >> 1]} | ${ms[0]} | ${v.calls} | ${v.triangles} | ${MB(g.textures)}, ${MB(g.buffers)}, ${MB(g.targets)} |`);
});
console.log(`${rounds} rounds, ${JSON.stringify(Object.values(all)[0]?.[0].size)} pixels, ratio ${Object.values(all)[0]?.[0].ratio}, ${Object.values(all)[0]?.[0].units} units`);
if (arg('--json', null)) fs.writeFileSync(arg('--json', null), JSON.stringify(all));
