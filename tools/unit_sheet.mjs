#!/usr/bin/env node
// Issue #254: the pictures that show whether a unit or building is good enough in the match, on a phone (852 x 393, preset
// medium) from the match camera of valley_01. The interface is hidden and nobody drives or fires.
//   PORT=8254 node server/main.js & pid=$!
//   PORT=8254 node tools/unit_sheet.mjs <id> [--beside light,heavy] [--out <dir>]     the sheet; kill $pid afterwards
//   ... <id> --jumps        each change of level, drawn with the model before it and the model after it
//   ... <id> --crowd 50     speed (a unit): that many of it in view
// <id> is the folder of the model (heavy, turret_gun). The HQ stands where the level puts it, so it is not for this tool.
// The sheet: view widths 50, 130 and 200 m (43, 112 and 172 m from the camera: the near, medium and far model of a model
// with an lod3), on grass and on sand. In the upper row <id> of the west side, of the east side and, for a unit, a third set up (one that unfolds; there are no wrecks since #294);
// in the lower row the units of --beside, to compare the outlines with. A building has its ruin in place of the wreck, and 70 m in
// place of 50 m, so that all three fit.
// Writes PNGs (default shots/sheets/) and prints per picture the draw calls and triangles of the whole view.

import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BUILDINGS, STRUCTURE_MODEL, UNITS, hasLod3 } from '../src/render/model_files.js';
import { UNIT_KINDS } from '../src/sim/kinds.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const GROUNDS = { grass: [146, 207], sand: [326, 219] }; // open, flat spots of valley_01, measured from its ground weights
const JUMPS = [[93, 'near'], [93, 'medium'], [163, 'medium'], [163, 'far']].map(([width, level]) => ({ ground: 'sand', width, level })); // view widths at 80 and 140 m from the camera: the phone's switches (props_layout.js LOD3_PHONE_MID, _FAR)

const args = process.argv.slice(2);
const option = (name, or) => { const i = args.indexOf(name); return i < 0 ? or : args.splice(i, 2)[1]; };
const beside = option('--beside', 'light,heavy').split(',').filter(Boolean);
const out = path.resolve(option('--out', path.join(ROOT, 'shots', 'sheets')));
const crowd = Number(option('--crowd', 0));
const jumps = args.includes('--jumps') && !!args.splice(args.indexOf('--jumps'), 1);
const [id] = args;
const unit = UNIT_KINDS.includes(id), kind = unit ? id : Object.keys(STRUCTURE_MODEL).find((k) => STRUCTURE_MODEL[k] === id);
const stop = (text) => { console.error(text); process.exit(2); };
if (!id) stop('usage: PORT=<n> node tools/unit_sheet.mjs <id> [--beside light,heavy] [--jumps | --crowd <n>] [--out <dir>]');
if (!kind) stop(`${id}: not a kind in src/sim/kinds.js and not in STRUCTURE_MODEL. Known: ${[...UNIT_KINDS, ...Object.values(STRUCTURE_MODEL)].join(', ')}`);
if (crowd && !unit) stop('--crowd is for units');
const SHEET = ['grass', 'sand'].flatMap((ground) => [unit ? 50 : 70, 130, 200].map((width) => ({ ground, width })));
const three = hasLod3(unit ? UNITS : BUILDINGS, id);
if (!three && jumps) stop(`${id} has no lod3 declared (src/render/model_files.js LOD3): on a phone it never changes level`);
if (!three) console.log(`${id} has no lod3 declared: every picture shows its near model`);

/** Runs in the page: places everything round (x, z), hides the interface, waits for the fog and the models. */
async function stage({ kind, unit, beside, crowd, level, x, z }) {
  const t = window.wolfram, s = t.sandbox;
  const { STRUCTURES, footprint } = await import('/src/sim/structures.js');
  const { RULES } = await import('/src/sim/rules.js');
  let ready = null;
  const row = (kinds, dx, gap) => kinds.forEach((k, i) => s.spawn(0, k, x + dx, z + (i - (kinds.length - 1) / 2) * gap, 2.4)); // +x is up the screen, +z to the right
  if (crowd) {
    for (let i = 0; i < crowd; i += 10) row(Array(Math.min(10, crowd - i)).fill(kind), (i / 10 - (Math.ceil(crowd / 10) - 1) / 2) * 9, 10);
  } else if (unit) {
    s.spawn(0, kind, x + 4, z - 10, 2.4);
    s.spawn(1, kind, x + 4, z, 2.4);
    s.spawn(0, kind, x + 4, z + 10, 2.4);
    ready = s.match.tanks.at(-1); // the third is set up, when the kind unfolds
  } else {
    for (const [i, side] of [0, 1, 0].entries()) { // the third is the ruin
      const ruin = i === 2, b = { id: 9000 + i, side, kind, ...footprint(t.level, kind, x + 8, z + (i - 1) * 20), hp: ruin ? 0 : RULES.structure[kind].hp ?? 1, built: 1, level: 1, upgrade: 0, ruin, seen: [true, true], hitAt: null };
      if (STRUCTURES[kind].gun) Object.assign(b, { turret: b.heading, reload: 1e6, lock: null });
      // At work, joined to nothing: the match's own sums (src/sim/power.js) may not switch it off.
      for (const [key, value] of [['powered', !ruin], ['feeds', ruin ? 0 : 1]]) Object.defineProperty(b, key, { get: () => value, set() {}, enumerable: true });
      (s.match.structures ??= []).push(b);
    }
  }
  if (!crowd) row(beside, unit ? -8 : -12, 10);
  const held = s.match.tanks.map((u) => [u, { x: u.x, z: u.z, heading: 2.4, turret: 2.4, speed: 0, path: null, dest: null, target: null, chase: null, burst: null, reload: 0, ...('unfold' in u ? { deploy: u === ready ? 2 : 0, unfold: u === ready ? 1 : 0 } : {}) }]);
  s.match.combat = false; // nobody fires, and everybody is loaded: a Fox that reloads has an empty launcher (#429)
  const hold = () => held.forEach(([u, at]) => Object.assign(u, at)); // nobody drives off, aims or fires
  hold();
  setInterval(hold, 10);
  if (level) { // the switches moved out of the way, so every model with an lod3 shows `level`
    const edges = { near: [1e6, 2e6], medium: [0.001, 1e6], far: [0.001, 0.002] }[level];
    s.tanks.setLod3Distances(...edges);
    s.structView.setLod3Distances(...edges);
  }
  const css = document.createElement('style');
  css.textContent = 'body > *:not(#view) { display: none !important; }';
  document.head.append(css);
  await new Promise((r) => setTimeout(r, 3000));
  t.renderer.render(t.scene, t.camera);
  const { calls, triangles } = t.renderer.info.render;
  if (!crowd) return { calls, triangles };
  const gl = t.renderer.getContext(), px = new Uint8Array(4), ms = []; // one render with a read-back, so the GPU's work counts: the median of 60
  for (let i = 0; i < 60; i++) { const a = performance.now(); t.renderer.render(t.scene, t.camera); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); ms.push(performance.now() - a); }
  return { units: crowd, calls, triangles, ms: +ms.sort((a, b) => a - b)[30].toFixed(2) };
}

let failed = false;
for (const { ground, width, level } of crowd ? [{ ground: 'sand', width: 130 }] : jumps ? JUMPS : SHEET) {
  const [x, z] = GROUNDS[ground], file = path.join(out, `${id}_${crowd ? `crowd${crowd}` : `${ground}_${width}`}${level ? `_${level}` : ''}.png`);
  const code = `(${stage})(${JSON.stringify({ kind, unit, beside, crowd, level, x, z })})`;
  const run = spawnSync(process.execPath, [path.join(ROOT, 'tools/screenshot.mjs'), `sandbox&debug&preset=medium&level=valley_01&view=${x},${z},${width}`, file, '852,393', '--phone', '--eval', code], { encoding: 'utf8' });
  const line = run.stdout.split('\n').find((l) => l.startsWith('eval: {'));
  if (run.status || !line) failed = true;
  console.log(`${file}  ${line?.slice(6) ?? 'FAILED'}${run.stderr ? `\n  ${run.stderr.trim()}` : ''}`);
}
process.exit(failed ? 1 : 0);
