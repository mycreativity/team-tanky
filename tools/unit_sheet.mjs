#!/usr/bin/env node
// Issue #254: the pictures that show whether a unit or building reads in the match, on a phone (852 x 393) from the
// match camera of valley_01, at view widths 50, 130 and 200 m (near, medium and far model at the phone's preset), on
// grass and on sand. Six PNGs, named <id>_<ground>_<width>.png.
//   PORT=8254 node server/main.js & pid=$!
//   PORT=8254 node tools/unit_sheet.mjs <id> [--beside light,heavy] [--widths 50,130,200] [--out <dir>]      (kill $pid afterwards)
// In the picture: at the top `<id>` of the west side, of the east side, and (a unit) its wreck; below it the units of
// --beside, to compare the outlines with. <id> is the sim's kind (heavy, gunTurret); the HQ
// is no such kind: it stands where the level puts it, so look at it with ?view on its base (levels/valley_01/base_sites.json).
// The interface is hidden. Prints per picture the draw calls and triangles of the whole view.

import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const GROUNDS = { grass: [146, 207], sand: [326, 219] }; // open, flat spots of valley_01, measured from its ground weights
const args = process.argv.slice(2);
const option = (name, or) => { const i = args.indexOf(name); return i < 0 ? or : args.splice(i, 2)[1]; };
const beside = option('--beside', 'light,heavy').split(',').filter(Boolean);
const widths = option('--widths', '50,130,200').split(',').map(Number); // m; 88,98,157,168: just before and after both level switches on the phone
const out = path.resolve(option('--out', path.join(ROOT, 'shots', 'sheets')));
const [id] = args;
if (!id) { console.error('usage: PORT=<n> node tools/unit_sheet.mjs <id> [--beside light,heavy] [--widths 50,130,200] [--out <dir>]'); process.exit(2); }

/** Runs in the page: places everything round (x, z), waits for the fog and the models, hides the interface. */
async function stage(id, beside, x, z) {
  const t = window.tanky, s = t.sandbox;
  const { STRUCTURES, footprint } = await import('/src/sim/structures.js');
  const { RULES } = await import('/src/sim/rules.js');
  const { KINDS } = await import('/src/sim/kinds.js');
  const building = Object.hasOwn(STRUCTURES, id);
  if (!building && !Object.hasOwn(KINDS, id)) return { error: `no unit or building '${id}'` };
  const gap = building ? 19 : 10, back = building ? 10 : 4; // +x is up the screen, +z to the right
  const put = (side, dz) => {
    if (!building) return s.spawn(side, id, x + back, z + dz, 2.4);
    const b = { id: 9000 + side, side, kind: id, ...footprint(t.level, id, x + back, z + dz), hp: RULES.structure[id].hp, built: 1, level: 1, upgrade: 0, ruin: false, seen: [true, true], hitAt: null };
    if (STRUCTURES[id].gun) Object.assign(b, { turret: b.heading, reload: 1e6, lock: null });
    (s.match.structures ??= []).push(b);
    return b.id;
  };
  put(0, building ? -gap / 2 : -gap);
  put(1, building ? gap / 2 : 0);
  if (!building) s.match.wrecks.push({ id: 8000, side: 0, kind: id, x: x + back, z: z + gap, heading: 2.4, turret: 2.4 });
  beside.forEach((kind, i) => s.spawn(0, kind, x - 8, z + (i - (beside.length - 1) / 2) * 10, 2.4));
  const held = s.match.tanks.map((u) => [u, { x: u.x, z: u.z, heading: 2.4, turret: 2.4, speed: 0, path: null, dest: null, target: null, chase: null, reload: 1e6 }]);
  const hold = () => held.forEach(([u, at]) => Object.assign(u, at)); // nobody drives off, aims or fires
  hold();
  setInterval(hold, 10);
  const css = document.createElement('style');
  css.textContent = 'body > *:not(#view) { display: none !important; }';
  document.head.append(css);
  await new Promise((r) => setTimeout(r, 3000));
  const { calls, triangles } = t.renderer.info.render;
  return { calls, triangles };
}

let failed = false;
for (const [ground, [x, z]] of Object.entries(GROUNDS)) {
  for (const width of widths) {
    const file = path.join(out, `${id}_${ground}_${width}.png`);
    const code = `(${stage})(${JSON.stringify(id)}, ${JSON.stringify(beside)}, ${x}, ${z})`;
    const run = spawnSync(process.execPath, [path.join(ROOT, 'tools/screenshot.mjs'), `sandbox&debug&preset=medium&level=valley_01&view=${x},${z},${width}`, file, '852,393', '--phone', '--eval', code], { encoding: 'utf8' });
    const line = run.stdout.split('\n').find((l) => l.startsWith('eval:')) ?? 'eval: nothing';
    if (run.status || /"error"|nothing/.test(line)) failed = true;
    console.log(`${file}  ${line.slice(6)}${run.stderr ? `\n  ${run.stderr.trim()}` : ''}`);
  }
}
process.exit(failed ? 1 : 0);
