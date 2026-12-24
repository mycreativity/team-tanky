// The camera behind the result of a battle (#454, src/render/result_camera.js) on the real rig and the ground of the level that is played: the place it is for
// lies on the free part of the screen, right of the card, from both sides; the edge of the world stays under the card; and nothing of it is left for the next battle.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { registerHooks } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { DEFAULT_LEVEL } from '../src/net/levels.js';
import { loadLevelFolder } from './helpers/level_folder.js';
import { modelProfileFromGlb } from './helpers/model_sizes.js';
import { sampleHeight } from '../src/world/level.js';
import { WATER_LEVEL } from '../src/world/navgrid.js';
import { zoomLimits } from '../src/render/quality.js';
import { viewYaw } from '../src/render/view_yaw.js';
import { createCameraGround, propShapes } from '../src/render/camera_ground.js';
import { FIELD_OVERHANG } from '../src/render/camera_math.js';
import { GLIDE } from '../src/render/hq_climax.js';

const THREE_URL = pathToFileURL(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'vendor', 'three.module.js')).href;
registerHooks({ resolve: (specifier, context, next) => (specifier === 'three' ? { url: THREE_URL, shortCircuit: true } : next(specifier, context)) });
const THREE = await import('three');
const { createCameraRig } = await import('../src/render/camera_rig.js');
const { createGlide, createResultCamera } = await import('../src/render/result_camera.js');

const { level } = await loadLevelFolder(DEFAULT_LEVEL), field = level.field, zoom = zoomLimits(true, level);
const ground = createCameraGround(level, propShapes(level.props, modelProfileFromGlb));
const land = level.height.data.filter((v) => v > WATER_LEVEL), meanY = land.reduce((a, b) => a + b, 0) / land.length;
const bounds = { minX: level.minX, minZ: level.minZ, maxX: level.minX + level.width, maxZ: level.minZ + level.depth };
// J09's card on the two phones of the design, in pixels: where it starts and ends
const SCREENS = [{ w: 844, h: 390, from: 29, to: 447 }, { w: 667, h: 375, from: 16, to: 396 }];
const WIDTHS = [50, 84, 130, 270];

/** As main.js makes them for `side`, with the player looking at (x, z), `width` metres across. */
function view(side, s, x, z, width) {
  const rig = createCameraRig(s.w / s.h, bounds, { focusY: meanY, focusBounds: field, overhang: FIELD_OVERHANG, minViewWidth: zoom.min, maxViewWidth: zoom.max, yaw: viewYaw(level, side), ground });
  Object.assign(rig.focus, { x, z }); rig.viewWidth = width; rig.update();
  const glide = createGlide(rig);
  return { rig, glide, result: createResultCamera(rig, glide) };
}
const p = new THREE.Vector3();
/** Where (x, z) on the ground stands on the screen, in shares of its width and height. */
const onScreen = (rig, x, z) => { p.set(x, Math.max(0, sampleHeight(level, x, z)), z).project(rig.camera); return { u: (p.x + 1) / 2, v: (1 - p.y) / 2 }; };
/** How far right the field's edge on the screen's left shows, as a share of the width. */
function edge(rig, side) {
  let most = 0;
  for (let z = field.minZ; z <= field.maxZ; z += 4) { const at = onScreen(rig, side ? field.maxX : field.minX, z); if (at.v >= 0 && at.v <= 1) most = Math.max(most, at.u); }
  return most;
}

test('a draw, time or a surrender: wherever the most was destroyed, it stands right of the card, for both sides, on both screens, from any zoom, and the edge of the world does not', () => {
  let places = 0;
  const wrong = [];
  for (const side of [0, 1]) for (const s of SCREENS) for (const width of WIDTHS) for (let x = 6; x <= 204; x += 11) for (let z = 6; z <= 246; z += 20) {
    const { rig, glide, result } = view(side, s, 105, 126, width), to = s.to / s.w, what = `side ${side}, ${s.w} px, from ${width} m, place ${x}, ${z}`;
    const got = result.open(s.from / s.w, to, null, { scorch: [{ x, z }] });
    places++;
    result.glide(GLIDE.seconds, 0);
    for (const t of [0.2, 0.6, GLIDE.seconds]) { glide.step(t); rig.update(); if (edge(rig, side) > to) wrong.push(`${what}: the edge of the world beside the card, ${t} s on`); }
    for (const t of [GLIDE.seconds, 30, 1e3]) {
      result.drift(t); rig.update();
      if (edge(rig, side) > to) wrong.push(`${what}: the edge of the world beside the card at ${edge(rig, side).toFixed(2)}`);
      const at = onScreen(rig, x, z);
      if (got && !(at.u > to && at.u < 1 && at.v > 0 && at.v < 1)) wrong.push(`${what}: at ${at.u.toFixed(2)}, ${at.v.toFixed(2)} of the screen`);
    }
    // only the rim itself, where nothing drives or stands, cannot be shown
    if (!got && Math.min(x - field.minX, field.maxX - x, z - field.minZ, field.maxZ - z) > 8) wrong.push(`${what}: not shown`);
  }
  assert.equal(wrong.length, 0, `${wrong.length} faults with ${places} places:\n${wrong.slice(0, 12).join('\n')}`);
});

test('a place that cannot be shown beside the card gives way to the worst one that can', () => {
  for (const side of [0, 1]) for (const s of SCREENS) {
    const { result } = view(side, s, 105, 126, 130), x = side ? field.maxX : field.minX;
    const got = result.open(s.from / s.w, s.to / s.w, null, { ruins: [{ x, z: 100 }, { x, z: 104 }], scorch: [{ x: 90, z: 60 }, { x: 92, z: 60 }, { x: 120, z: 160 }] });
    assert.ok(got && Math.hypot(got.x - 91, got.z - 60) < 1, `side ${side}, ${s.w} px: ${JSON.stringify(got)}`);
  }
});

test('the battle itself keeps its own limits: until the card comes and once it has gone the view stops where it always did', () => {
  for (const side of [0, 1]) for (const width of WIDTHS) {
    const s = SCREENS[0], corner = side ? field.maxX : field.minX, far = side ? 1e3 : -1e3;
    const limit = (rig) => { rig.focus.x = far; rig.viewWidth = width; rig.update(); return rig.focus.x; };
    const { rig, result } = view(side, s, 105, 126, width), before = limit(rig);
    assert.ok(Math.abs(before - corner) >= Math.min(width / 2 - FIELD_OVERHANG.side, 105) - 1e-6);
    result.open(s.from / s.w, s.to / s.w, null, { scorch: [{ x: Math.abs(corner - 12), z: 126 }] });
    assert.ok(Math.abs(limit(rig) - corner) < Math.abs(before - corner), 'behind the card it goes further');
    result.close();
    assert.equal(limit(rig), before);
  }
});

test('a battle that is put away while its result still glides leaves no glide, no card and no place behind: the next one opens on its own view', () => {
  const s = SCREENS[0], { rig, glide, result } = view(0, s, 105, 126, 130);
  result.open(s.from / s.w, s.to / s.w, null, { scorch: [{ x: 14, z: 60 }] });
  result.glide(GLIDE.seconds, 0);
  glide.step(0.4); rig.update();
  assert.ok(glide.on, 'Continue comes in the middle of it');
  result.close(); // main.js park()
  Object.assign(rig.focus, { x: 105, z: 190 }); rig.viewWidth = 130; rig.update(); // the next battle's opening view
  for (const t of [0.5, 1, 2, 60]) { glide.step(t); rig.update(); }
  assert.deepEqual([rig.focus.x, rig.focus.z, rig.viewWidth, rig.covered, glide.on, result.on], [105, 190, 130, 0, false, false]);
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  assert.match(main.slice(main.indexOf('    park() {')), /^[^}]*resultCamera\.close\(\);/, 'every battle that leaves the screen, by Continue or by a rematch, goes through park()');
});
