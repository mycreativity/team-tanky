#!/usr/bin/env node
// The start screen's island pictures (polish task 13): one JPEG per level, the whole island from
// the overview camera, at assets/levels/<name>.jpg, where the server serves them and
// src/net/levels.js levelPicture() points.
//   node tools/level_pictures.mjs [name ...]      (default: every level of src/net/levels.js LEVELS)
//   node tools/level_pictures.mjs --map [name ...]   only the ground of the small map (#390, ui/small_map.js), at assets/levels/<name>_map.jpg: the level's field from straight
//                                                 above in five flat tones by its strongest ground, as the design has it. From the level's own files: needs no page.
// Needs the page served on port 8080 (PORT=<n> for another), as tools/screenshot.sh does:
// `PORT=8080 node server/main.js` or `python3 -m http.server 8080 --bind 127.0.0.1`.
//
// The picture is the game's own renderer (the sandbox page at the level's middle, 0.9 of its width in view, preset high) through
// tools/screenshot.mjs, with every piece of interface and the sandbox's tanks hidden before it
// is taken. It never runs the Blender level build and never writes into levels/.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LEVELS } from '../src/net/levels.js';
import { viewAxes, viewYaw } from '../src/render/view_yaw.js';
import { decodePng } from '../src/world/png.js';
import { inflateNode, writePng } from './png_node.js';
import { fieldOf } from '../src/ui/small_map.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const PICTURE_SIZE = [640, 360]; // CSS px at scale 1: twice the old start screen's island card (gone with #283; levels.js levelPicture)

// Runs in the page after ready: hide everything but the island, draw once more, wait two frames.
const HIDE = `(async () => {
  wolfram.setPanel(false);
  const style = document.createElement('style'); // also what appears later (the opening banner)
  style.textContent = 'body *:not(#view) { visibility: hidden !important; }';
  document.head.append(style);
  if (wolfram.sandbox?.tanks?.group) wolfram.sandbox.tanks.group.visible = false;
  if (wolfram.sandbox?.combat?.group) wolfram.sandbox.combat.group.visible = false;
  const at = new URLSearchParams(location.search).get('view').split(',').map(Number);
  wolfram.rig.liftWidthCap(true); // wider than a player may zoom
  wolfram.rig.viewWidth = at[2]; wolfram.rig.focus.x = at[0]; wolfram.rig.focus.z = at[1];
  wolfram.rig.update();
  (await import('/src/render/stage.js')).hazeUniforms.uFogAmt.value = 0; // no fog of war on a card
  wolfram.render();
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  return 'hidden';
})()`;

/**
 * The island filling the picture: the level's middle, at 0.9 of its width (most levels have sea round the land).
 * A level with a `field` (the valleys, #221, #293) is seen from behind side 0 (view_yaw.js), so the screen's width runs
 * across that view: along z on valley_01, along x on valley_02. The view is the field's middle at 1.3 x the field's extent
 * that way, which shows the rim on both sides and little haze beyond it.
 */
function viewOf(name) {
  const l = JSON.parse(fs.readFileSync(path.join(ROOT, 'levels', name, 'level.json'), 'utf8'));
  if (l.field) {
    const f = l.field, { rx } = viewAxes(viewYaw(l, 0));
    const across = Math.abs(rx) > 0.5 ? f.maxX - f.minX : f.maxZ - f.minZ; // the field's extent along the screen's width
    return `${((f.minX + f.maxX) / 2).toFixed(1)},${((f.minZ + f.maxZ) / 2).toFixed(1)},${(across * 1.3).toFixed(1)}`;
  }
  const [ox, oz] = l.origin ?? [0, 0], [w, d] = l.size;
  return `${(ox + w / 2).toFixed(1)},${(oz + d / 2).toFixed(1)},${(w * 0.9).toFixed(1)}`;
}

// The tones of the map's ground: which channels of level.json `ground.channels` make each (share), how far it is smoothed (cells) and its weight against the others.
const TONES = [
  { colour: [62, 70, 48], of: { grass: 1, grass_dry: 1 }, blur: 3, weight: 1 },
  { colour: [92, 76, 54], of: { earth: 1, sand: 1 }, blur: 3, weight: 1 },
  { colour: [116, 101, 76], of: { sand_wet: 1, mud: 0.6 }, blur: 2.5, weight: 1.5 }, // a river, dry or not
  { colour: [128, 113, 90], of: { path: 1 }, blur: 1.2, weight: 1.6 },
  { colour: [54, 52, 47], of: { rock: 1 }, blur: 4, weight: 1 },
];
const MAP_WIDTH = 300; // px along the level's x: 100 CSS px on a screen of three pixels to one

/** `src` (w x h) smoothed by a gaussian of `sigma` cells. */
function smooth(src, w, h, sigma) {
  const n = Math.ceil(sigma * 3), kernel = Array.from({ length: 2 * n + 1 }, (_, i) => Math.exp(-((i - n) ** 2) / (2 * sigma * sigma))), sum = kernel.reduce((a, b) => a + b);
  const pass = (a, step, along, across, other) => {
    const out = new Float32Array(a.length);
    for (let j = 0; j < across; j++) for (let i = 0; i < along; i++) {
      let v = 0;
      for (let k = -n; k <= n; k++) v += kernel[k + n] * a[j * other + Math.min(along - 1, Math.max(0, i + k)) * step];
      out[j * other + i * step] = v / sum;
    }
    return out;
  };
  return pass(pass(src, 1, w, h, w), w, h, w, 1);
}

/** The small map's ground of level `name`, written as a JPEG. */
async function mapPicture(name) {
  const dir = path.join(ROOT, 'levels', name), level = JSON.parse(fs.readFileSync(path.join(dir, 'level.json'), 'utf8')), g = level.ground;
  const files = await Promise.all(g.files.map((f) => decodePng(fs.readFileSync(path.join(dir, f)), inflateNode)));
  const { nx, nz, cell } = g, [ox, oz] = level.origin ?? [0, 0], f = fieldOf(level);
  const layers = TONES.map((t) => {
    const a = new Float32Array(nx * nz);
    for (const [channel, share] of Object.entries(t.of)) {
      const c = g.channels.indexOf(channel);
      if (c >= 0) for (let i = 0; i < a.length; i++) a[i] += share * files[c >> 2].data[i * 4 + (c & 3)];
    }
    return smooth(a, nx, nz, t.blur).map((v) => v * t.weight);
  });
  const w = MAP_WIDTH, h = Math.round((w * (f.maxZ - f.minZ)) / (f.maxX - f.minX)), OVER = 3; // each pixel the mean of 3 x 3 places: soft edges between the tones
  const pixels = new Uint8Array(w * h * 3);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const sum = [0, 0, 0];
    for (let k = 0; k < OVER * OVER; k++) {
      const u = (f.minX + ((x + ((k % OVER) + 0.5) / OVER) / w) * (f.maxX - f.minX) - ox) / cell, v = (f.minZ + ((y + (Math.floor(k / OVER) + 0.5) / OVER) / h) * (f.maxZ - f.minZ) - oz) / cell;
      const i = Math.min(nx - 2, Math.max(0, Math.floor(u))), j = Math.min(nz - 2, Math.max(0, Math.floor(v))), a = u - i, b = v - j, o = j * nx + i;
      let best = 0, top = -1;
      layers.forEach((l, t) => { const q = (l[o] * (1 - a) + l[o + 1] * a) * (1 - b) + (l[o + nx] * (1 - a) + l[o + nx + 1] * a) * b; if (q > top) { top = q; best = t; } });
      for (let c = 0; c < 3; c++) sum[c] += TONES[best].colour[c];
    }
    for (let c = 0; c < 3; c++) pixels[(y * w + x) * 3 + c] = Math.round(sum[c] / (OVER * OVER));
  }
  const png = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'level-map-')), 'map.png'), out = path.join(ROOT, 'assets', 'levels', `${name}_map.jpg`);
  fs.writeFileSync(png, writePng(w, h, pixels, { channels: 3 }).bytes);
  const r = spawnSync('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '70', png, '--out', out]); // macOS, as the page's pictures
  fs.rmSync(path.dirname(png), { recursive: true });
  if (r.status !== 0) throw new Error(`sips: ${r.stderr ?? r.error}`);
  console.log(`${name}: ${path.relative(ROOT, out)} (${w} x ${h}, ${(fs.statSync(out).size / 1024).toFixed(1)} KB)`);
}

const args = process.argv.slice(2), onlyMap = args.includes('--map');
const names = args.filter((a) => a !== '--map');
if (!names.length) names.push(...LEVELS.map((l) => l.name));
fs.mkdirSync(path.join(ROOT, 'assets', 'levels'), { recursive: true });
let failed = 0;
for (const name of names) {
  if (onlyMap) { await mapPicture(name); continue; }
  const out = path.join(ROOT, 'assets', 'levels', `${name}.jpg`);
  const r = spawnSync(process.execPath, [
    path.join(ROOT, 'tools', 'screenshot.mjs'), `sandbox&debug&preset=high&view=${viewOf(name)}&level=${name}`, out, PICTURE_SIZE.join(','),
    '--scale', '1', '--eval', HIDE,
  ], { stdio: 'inherit' });
  if (r.status !== 0) { failed++; console.error(`${name}: failed`); continue; }
  console.log(`${name}: ${path.relative(ROOT, out)} (${Math.round(fs.statSync(out).size / 1024)} KB)`);
}
process.exit(failed ? 1 : 0);
