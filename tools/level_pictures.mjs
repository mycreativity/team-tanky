#!/usr/bin/env node
// The start screen's island pictures (polish task 13): one JPEG per level, the whole island from
// the overview camera, at assets/levels/<name>.jpg, where the server serves them and
// src/net/levels.js levelPicture() points.
//   node tools/level_pictures.mjs [name ...]      (default: every level of src/net/levels.js LEVELS)
// Needs the page served on port 8080 (PORT=<n> for another), as tools/screenshot.sh does:
// `PORT=8080 node server/main.js` or `python3 -m http.server 8080 --bind 127.0.0.1`.
//
// The picture is the game's own renderer (the sandbox page at the level's middle, 0.9 of its width in view, preset high) through
// tools/screenshot.mjs, with every piece of interface and the sandbox's tanks hidden before it
// is taken. It never runs the Blender level build and never writes into levels/.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LEVELS } from '../src/net/levels.js';
import { viewAxes, viewYaw } from '../src/render/view_yaw.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const PICTURE_SIZE = [640, 360]; // CSS px at scale 1: twice the old start screen's island card (gone with #283; levels.js levelPicture)

// Runs in the page after ready: hide everything but the island, draw once more, wait two frames.
const HIDE = `(async () => {
  tanky.setPanel(false);
  const style = document.createElement('style'); // also what appears later (the opening banner)
  style.textContent = 'body *:not(#view) { visibility: hidden !important; }';
  document.head.append(style);
  if (tanky.sandbox?.tanks?.group) tanky.sandbox.tanks.group.visible = false;
  if (tanky.sandbox?.combat?.group) tanky.sandbox.combat.group.visible = false;
  const at = new URLSearchParams(location.search).get('view').split(',').map(Number);
  tanky.rig.liftWidthCap(true); // wider than a player may zoom
  tanky.rig.viewWidth = at[2]; tanky.rig.focus.x = at[0]; tanky.rig.focus.z = at[1];
  tanky.rig.update();
  (await import('/src/render/stage.js')).hazeUniforms.uFogAmt.value = 0; // no fog of war on a card
  tanky.render();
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

const names = process.argv.slice(2).length ? process.argv.slice(2) : LEVELS.map((l) => l.name);
fs.mkdirSync(path.join(ROOT, 'assets', 'levels'), { recursive: true });
let failed = 0;
for (const name of names) {
  const out = path.join(ROOT, 'assets', 'levels', `${name}.jpg`);
  const r = spawnSync(process.execPath, [
    path.join(ROOT, 'tools', 'screenshot.mjs'), `sandbox&debug&preset=high&view=${viewOf(name)}&level=${name}`, out, PICTURE_SIZE.join(','),
    '--scale', '1', '--eval', HIDE,
  ], { stdio: 'inherit' });
  if (r.status !== 0) { failed++; console.error(`${name}: failed`); continue; }
  console.log(`${name}: ${path.relative(ROOT, out)} (${Math.round(fs.statSync(out).size / 1024)} KB)`);
}
process.exit(failed ? 1 : 0);
