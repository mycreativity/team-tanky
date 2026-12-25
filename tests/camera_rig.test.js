// The camera rig (src/render/camera_rig.js) with the level's ground (src/render/camera_ground.js):
// at every zoom, on every level folder, the camera stays clear of the terrain, the sea, a tank's
// height and the props' tops (no near-plane cut, never inside); the focus height follows the
// ground smoothly when panning across a cliff; the zoom limits, the opening views and the
// pinch-around-the-fingers behaviour are as before. Three.js comes from vendor/ (the page's
// import map), mapped here for Node.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { registerHooks } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { DEFAULT_LEVEL } from '../src/net/levels.js';
import { loadLevelFolder } from './helpers/level_folder.js';
import { modelMeshesFromGlb, modelProfileFromGlb } from './helpers/model_sizes.js';
import { raycastLevel, sampleHeight } from '../src/world/level.js';
import { WATER_LEVEL } from '../src/world/navgrid.js';
import { ZOOM_LIMITS, zoomLimits } from '../src/render/quality.js';
import { viewYaw, openingFocus } from '../src/render/view_yaw.js';
import { baseOf } from '../src/sim/match.js';
import { footprint, frontDir, STRUCTURES } from '../src/sim/structures.js';
import {
  createCameraGround, propShapes, shapeHeightAt, radialProfile, MOVER_HEIGHT, PROFILE_STEP,
} from '../src/render/camera_ground.js';
import {
  focusBlend, focusRange, cameraClearance, clearanceDisc, solveDistance, FOLLOW_FULL, FOLLOW_NONE, FIELD_OVERHANG,
} from '../src/render/camera_math.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const THREE_URL = pathToFileURL(path.join(ROOT, 'vendor', 'three.module.js')).href;
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'three') return { url: THREE_URL, shortCircuit: true };
    return next(specifier, context);
  },
});
const THREE = await import('three');
const { createCameraRig, DEFAULT_VIEW_WIDTH } = await import('../src/render/camera_rig.js');

const PHONE = 844 / 390; // tools/screenshot.mjs --phone (landscape)
const WIDE_PHONE = 2.4; // a tall modern phone in landscape (the widest view: lowest camera at a width)
const LAPTOP = 1600 / 900;
const SIN_T = Math.sin(50 * Math.PI / 180), COS_T = Math.cos(50 * Math.PI / 180);
const TAN_HALF_V = Math.tan(15 * Math.PI / 180);
const TANK_TOP = 4.7; // above the tallest tank model (heavy_lod1, 3.9 m with its antennas), metres

const LEVELS = fs.readdirSync(path.join(ROOT, 'levels'))
  .filter((n) => fs.existsSync(path.join(ROOT, 'levels', n, 'level.json')))
  .sort();

const loaded = new Map();
/** {level, ground, shapes, bounds, meanY, buckets} of a level folder, built once. */
async function world(name) {
  if (loaded.has(name)) return loaded.get(name);
  const { level } = await loadLevelFolder(name);
  // The props' shapes; a prop's foot is at most the ground under it (the views sink models, never raise them).
  const shapes = propShapes(level.props, modelProfileFromGlb)
    .map((sh) => ({ ...sh, foot: Math.max(sh.foot, sampleHeight(level, sh.x, sh.z)), reach: sh.profile.length * PROFILE_STEP * sh.scale }));
  const ground = createCameraGround(level, shapes);
  let sum = 0, n = 0;
  for (const v of level.height.data) if (v > WATER_LEVEL) { sum += v; n++; }
  const bounds = { minX: level.minX, minZ: level.minZ, maxX: level.minX + level.width, maxZ: level.minZ + level.depth };
  // The props in 16 m buckets, for the raw-data checks.
  const buckets = new Map();
  for (const t of shapes) {
    const key = `${Math.floor(t.x / 16)},${Math.floor(t.z / 16)}`;
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(t);
  }
  const w = { level, ground, shapes, bounds, meanY: n ? sum / n : 0, buckets };
  loaded.set(name, w);
  return w;
}

function rigFor(w, aspect, zoom, withGround = true, yaw = 0) {
  return createCameraRig(aspect, w.bounds, {
    focusY: w.meanY, focusBounds: w.bounds, minViewWidth: zoom.min, maxViewWidth: zoom.max,
    ground: withGround ? w.ground : undefined, yaw,
  });
}

function place(rig, x, z, width) {
  rig.focus.x = x; rig.focus.z = z; rig.viewWidth = width; rig.update();
}

const surface = (level, x, z) => Math.max(0, sampleHeight(level, x, z));

/**
 * The guarantee, checked from the raw data (sampleHeight, the models' height profiles) and the
 * camera itself: every point of the ground with a tank on it and of every prop (as high as its
 * profile allows at that distance from its axis) that is in view lies at least the near plane
 * in front of the camera, and the camera is above the ground under it by the clearance.
 * Returns the worst shortfall in metres (<= 0 is fine).
 */
function shortfall(w, rig) {
  const cam = rig.camera, pos = cam.position;
  cam.updateMatrixWorld();
  const fwd = new THREE.Vector3(-Math.sin(rig.yaw) * COS_T, -SIN_T, -Math.cos(rig.yaw) * COS_T);
  const near = cam.near;
  const v = new THREE.Vector3();
  let worst = -Infinity;
  const check = (x, y, z) => {
    v.set(x, y, z).project(cam);
    if (Math.abs(v.x) > 1 || Math.abs(v.y) > 1 || v.z < -1 || v.z > 1) {
      // Not in view; but nothing may stand above the camera's eye level right under it.
      if (Math.hypot(x - pos.x, z - pos.z) < 1 && y > pos.y) worst = Math.max(worst, y - pos.y);
      return;
    }
    const depth = (x - pos.x) * fwd.x + (y - pos.y) * fwd.y + (z - pos.z) * fwd.z;
    worst = Math.max(worst, near - depth);
  };
  // Half as far again as anything that could come within the clearance (camera_math.js groundReach).
  const disc = clearanceDisc(cam.aspect, TAN_HALF_V, SIN_T, COS_T);
  const R = 1.5 * (disc.ahead + disc.radius) * cameraClearance(rig.distance());
  const step = Math.max(1, R / 30);
  for (let dz = -R; dz <= R; dz += step) {
    for (let dx = -R; dx <= R; dx += step) {
      if (dx * dx + dz * dz > R * R) continue;
      const x = pos.x + dx, z = pos.z + dz;
      check(x, surface(w.level, x, z) + TANK_TOP, z);
    }
  }
  const b0x = Math.floor((pos.x - R - 30) / 16), b1x = Math.floor((pos.x + R + 30) / 16);
  const b0z = Math.floor((pos.z - R - 30) / 16), b1z = Math.floor((pos.z + R + 30) / 16);
  for (let bz = b0z; bz <= b1z; bz++) {
    for (let bx = b0x; bx <= b1x; bx++) {
      for (const t of w.buckets.get(`${bx},${bz}`) ?? []) {
        for (let r = 0; r < t.reach; r += 0.5) {
          const y = shapeHeightAt(t, r), n = Math.max(1, Math.ceil(r * 1.5));
          for (let a = 0; a < n; a++) check(t.x + r * Math.cos(a * 2 * Math.PI / n), y, t.z + r * Math.sin(a * 2 * Math.PI / n));
        }
      }
    }
  }
  worst = Math.max(worst, surface(w.level, pos.x, pos.z) + cameraClearance(rig.distance()) - pos.y);
  return worst;
}

// ---- the formulas ----

test('focusBlend: 1 up to FOLLOW_FULL, 0 from FOLLOW_NONE (the opening views), smooth and falling between', () => {
  assert.equal(FOLLOW_NONE, DEFAULT_VIEW_WIDTH);
  for (const w of [10, 30, 40, FOLLOW_FULL]) assert.equal(focusBlend(w), 1);
  for (const w of [FOLLOW_NONE, 200, 350, Infinity]) assert.equal(focusBlend(w), 0);
  assert.equal(focusBlend(NaN), 0);
  let last = 1;
  for (let w = FOLLOW_FULL; w <= FOLLOW_NONE; w += 0.5) {
    const t = focusBlend(w);
    assert.ok(t <= last && last - t < 0.02, `w ${w}: ${t} after ${last}`);
    last = t;
  }
});

test('clearanceDisc holds every point of the view that is at most one metre below the camera', async () => {
  const w = await world('island_01');
  for (const aspect of [0.5, 1, LAPTOP, PHONE, WIDE_PHONE]) {
    const disc = clearanceDisc(aspect, TAN_HALF_V, SIN_T, COS_T);
    const rig = rigFor(w, aspect, ZOOM_LIMITS.phone, false);
    const pos = rig.camera.position;
    for (let i = 0; i <= 40; i++) {
      for (let j = 0; j <= 40; j++) {
        const { dir } = rig.screenRay(i, j, 40, 40);
        for (const drop of [0.25, 0.5, 1]) {
          const t = drop / -dir.y;
          const dx = dir.x * t, dz = dir.z * t; // where the ray is `drop` metres below the camera
          assert.ok(Math.hypot(dx, dz + disc.ahead) <= disc.radius + 1e-9, `aspect ${aspect}: pixel ${i},${j} at drop ${drop} outside the disc`);
        }
      }
    }
    assert.ok(disc.radius < 1.3 && disc.ahead > 0.7, `${disc.ahead} ${disc.radius}`);
  }
});

test('solveDistance finds the root of an increasing function, also beyond the first guess', () => {
  assert.ok(Math.abs(solveDistance((d) => d - 37.5, 10) - 37.5) < 1e-6);
  assert.equal(solveDistance((d) => d + 1, 10), 0);
});

// ---- the ground's two questions ----

test('radialProfile: no point of any kit model (corners and inside its triangles) is higher than its profile at its distance from the axis', () => {
  const modelNames = (dir = '') => fs.readdirSync(path.join(ROOT, 'assets', 'models', dir), { withFileTypes: true }) // the flat props and the units' and buildings' folders (#197)
    .flatMap((e) => (e.isDirectory() ? modelNames(`${dir}${e.name}/`) : e.name.endsWith('.glb') ? [`${dir}${e.name.slice(0, -4)}`] : []));
  const kinds = modelNames();
  assert.ok(kinds.includes('pine_tall_b'));
  for (const kind of kinds) {
    const parts = modelMeshesFromGlb(kind), profile = radialProfile(parts);
    const at = (r) => profile[Math.floor(r / PROFILE_STEP)];
    for (const { positions: p, index } of parts) {
      const n = index ? index.length : p.length / 3;
      for (let t = 0; t + 2 < n; t += 3) {
        const v = [0, 1, 2].map((k) => (index ? index[t + k] : t + k) * 3);
        for (const [a, b, c] of [[1, 0, 0], [0, 1, 0], [0, 0, 1], [1 / 3, 1 / 3, 1 / 3], [0.5, 0.5, 0], [0, 0.5, 0.5], [0.5, 0, 0.5]]) {
          const x = a * p[v[0]] + b * p[v[1]] + c * p[v[2]];
          const y = a * p[v[0] + 1] + b * p[v[1] + 1] + c * p[v[2] + 1];
          const z = a * p[v[0] + 2] + b * p[v[1] + 2] + c * p[v[2] + 2];
          assert.ok(y <= at(Math.hypot(x, z)) + 1e-5, `${kind}: a point at height ${y} above the profile`);
        }
      }
    }
  }
  // A tree is tallest at its trunk; the edge of its crown is lower (a broadleaf crown is round and wide, #526).
  const pine = modelProfileFromGlb('pine_tall_b');
  assert.ok(pine[0] >= 17.9 && pine[Math.floor(4 / PROFILE_STEP)] < 16.5, `pine profile ${pine[0]} at the axis, ${pine[Math.floor(4 / PROFILE_STEP)]} at 4 m`);
});

test('camera ground: ceiling is never below the raw ground + a tank or a prop within r (island_01)', async () => {
  const w = await world('island_01');
  let seed = 7;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  for (let i = 0; i < 300; i++) {
    const x = rnd() * w.level.width, z = rnd() * w.level.depth, r = 2 + rnd() * 40;
    let raw = 0;
    for (let dz = -r; dz <= r; dz += 0.5) {
      for (let dx = -r; dx <= r; dx += 0.5) {
        if (dx * dx + dz * dz <= r * r) raw = Math.max(raw, surface(w.level, x + dx, z + dz) + MOVER_HEIGHT);
      }
    }
    for (const t of w.shapes) raw = Math.max(raw, shapeHeightAt(t, Math.hypot(t.x - x, t.z - z) - r));
    const c = w.ground.ceiling(x, z, r);
    assert.ok(c >= raw - 1e-3, `(${x.toFixed(1)}, ${z.toFixed(1)}) r ${r.toFixed(1)}: ceiling ${c.toFixed(2)} < ${raw.toFixed(2)}`);
  }
});

test('camera ground: both answers change continuously with position and radius', async () => {
  const w = await world('island_01');
  for (let x = 400; x < 700; x += 0.25) {
    for (const r of [15, 20]) {
      assert.ok(Math.abs(w.ground.height(x + 0.25, 260, r) - w.ground.height(x, 260, r)) < 1, `height jumps at x ${x}`);
      assert.ok(Math.abs(w.ground.ceiling(x + 0.25, 260, r) - w.ground.ceiling(x, 260, r)) < 3, `ceiling jumps at x ${x}`);
    }
  }
  for (let r = 3; r < 200; r *= 1.01) {
    assert.ok(Math.abs(w.ground.ceiling(558, 300, r * 1.01) - w.ground.ceiling(558, 300, r)) < 2, `ceiling jumps at r ${r}`);
    assert.ok(Math.abs(w.ground.height(558, 300, r * 1.01) - w.ground.height(558, 300, r)) < 1, `height jumps at r ${r}`);
  }
});

// ---- the rig: unchanged where the bug never was ----

test('zoom limits unchanged: phone 30 to 350 m, laptop 40 m to the overview, with or without the ground', async () => {
  const w = await world('island_01');
  for (const withGround of [false, true]) {
    const phone = rigFor(w, PHONE, ZOOM_LIMITS.phone, withGround);
    phone.zoomAt(100, null); assert.equal(phone.viewWidth, 30);
    phone.zoomAt(1e-3, null); assert.equal(phone.viewWidth, 350);
    phone.zoomAt(100, { x: 558, z: 298 }); assert.ok(Math.abs(phone.viewWidth - 30) < 1e-9); // a point on the focus plane
    phone.zoomAt(1e-3, null);
    if (withGround) { phone.zoomAt(100, { x: 558, y: 25.7, z: 298 }); assert.ok(Math.abs(phone.viewWidth - 30) < 1e-9); } // on the plateau
    const laptop = rigFor(w, LAPTOP, ZOOM_LIMITS.desktop, withGround);
    laptop.zoomAt(100, null); assert.equal(laptop.viewWidth, 40);
    laptop.zoomAt(1e-3, null); assert.equal(laptop.viewWidth, laptop.maxViewWidth);
    assert.equal(laptop.maxViewWidth, rigFor(w, LAPTOP, ZOOM_LIMITS.desktop, false).maxViewWidth);
  }
});

test('opening views (130 m) and wider: the camera is placed bit for bit as without the ground, on every level', async () => {
  for (const name of LEVELS) {
    const w = await world(name);
    const views = [w.level.view, ...w.level.bases.map((b) => ({ x: b.x, z: b.z, width: 130 }))].filter(Boolean);
    for (const aspect of [PHONE, LAPTOP, WIDE_PHONE, 0.5]) {
      const zoom = aspect > 2 ? ZOOM_LIMITS.phone : ZOOM_LIMITS.desktop;
      const plain = rigFor(w, aspect, zoom, false), rig = rigFor(w, aspect, zoom, true);
      for (const v of views) {
        for (const width of [v.width, 200, 350]) {
          place(plain, v.x, v.z, width); place(rig, v.x, v.z, width);
          assert.deepEqual(rig.camera.position.toArray(), plain.camera.position.toArray(), `${name} ${v.x},${v.z},${width} at ${aspect}`);
          assert.equal(rig.camera.near, plain.camera.near);
          assert.equal(rig.focusY, w.meanY);
        }
      }
    }
  }
});

// ---- the rig: the bug ----

test('closest zoom over the Tableland: the camera is above the plateau by the clearance (phone, wide phone, laptop)', async () => {
  const w = await world('island_01');
  for (const [aspect, zoom] of [[PHONE, ZOOM_LIMITS.phone], [WIDE_PHONE, ZOOM_LIMITS.phone], [LAPTOP, ZOOM_LIMITS.desktop]]) {
    const rig = rigFor(w, aspect, zoom);
    place(rig, 558, 298, zoom.min);
    const ground = surface(w.level, rig.camera.position.x, rig.camera.position.z);
    assert.ok(ground > 24, 'the camera is over the plateau');
    assert.ok(rig.camera.position.y >= ground + cameraClearance(rig.distance()), `camera ${rig.camera.position.y.toFixed(1)} over ground ${ground.toFixed(1)}`);
    assert.ok(Math.abs(rig.focusY - surface(w.level, 558, 298)) < 1.5, `focus height ${rig.focusY.toFixed(2)} is the plateau's`);
    assert.ok(shortfall(w, rig) <= 0, `shortfall ${shortfall(w, rig).toFixed(2)} m`);
    // The width stays the zoom limit: the plateau is shown 30 (40) m wide, as the beach is.
    assert.equal(rig.viewWidth, zoom.min);
    assert.ok(rig.distance() < rig.viewDistance() * 1.05, 'no backing away needed in the open middle of the plateau');
  }
});

test('closest zoom over a pine wood: the camera is above every crown top near it by the clearance', async () => {
  const w = await world('island_01');
  for (const [aspect, zoom] of [[PHONE, ZOOM_LIMITS.phone], [WIDE_PHONE, ZOOM_LIMITS.phone], [LAPTOP, ZOOM_LIMITS.desktop]]) {
    const rig = rigFor(w, aspect, zoom);
    place(rig, 860, 160, zoom.min);
    const pos = rig.camera.position;
    const c = cameraClearance(rig.distance());
    const disc = clearanceDisc(aspect, TAN_HALF_V, SIN_T, COS_T);
    const cx = pos.x, cz = pos.z - disc.ahead * c, reach = disc.radius * c; // the part of the view within c below the camera
    // The highest each prop reaches within `reach` of the camera, from its model's profile.
    const near = w.shapes.map((t) => shapeHeightAt(t, Math.hypot(t.x - cx, t.z - cz) - reach)).filter((y) => y > -Infinity);
    assert.ok(near.some((y) => y > pos.y - 16), 'tall pines near the camera');
    for (const y of near) assert.ok(pos.y >= y + c - 1e-6, `camera ${pos.y.toFixed(1)} vs crown ${y.toFixed(1)} + ${c.toFixed(1)}`);
    assert.ok(shortfall(w, rig) <= 0, `shortfall ${shortfall(w, rig).toFixed(2)} m`);
    assert.equal(rig.viewWidth, zoom.min, 'the zoom itself is not changed');
  }
});

test('closest zoom over low open ground: the focus is the ground and nothing backs the camera away', async () => {
  const w = await world('island_01');
  const rig = rigFor(w, PHONE, ZOOM_LIMITS.phone);
  place(rig, 130, 290, 30);
  assert.ok(Math.abs(rig.focusY - surface(w.level, 130, 290)) < 1.5);
  assert.equal(rig.distance(), rig.viewDistance());
  assert.ok(shortfall(w, rig) <= 0);
});

const YAWS = [0, -Math.PI / 2, Math.PI / 2, Math.PI]; // along -Z, from behind the west and the east start, and from the north start of valley_02 (view_yaw.js)

test('every level, every zoom, from all three sides: nothing in view is closer than the near plane (sweep of focus points)', async () => {
  for (const name of LEVELS) {
    const w = await world(name);
    const fine = Math.max(12, Math.round(Math.max(w.level.width, w.level.depth) / 60));
    const configs = [
      [PHONE, ZOOM_LIMITS.phone, [30, 45, 90]],
      [WIDE_PHONE, ZOOM_LIMITS.phone, [30]],
      [LAPTOP, ZOOM_LIMITS.desktop, [40, 60, 90]],
    ];
    for (const yaw of YAWS) for (const [aspect, zoom, widths] of configs) {
      const rig = rigFor(w, aspect, zoom, true, yaw);
      const step = yaw === 0 ? fine : Math.round(1.7 * fine); // a third of the points: the same rule, turned
      for (const width of widths) {
        for (let z = w.bounds.minZ + step / 2; z < w.bounds.maxZ; z += step) {
          for (let x = w.bounds.minX + step / 2; x < w.bounds.maxX; x += step) {
            place(rig, x, z, width);
            const s = shortfall(w, rig);
            assert.ok(s <= 0, `${name} view=${x},${z},${width} at aspect ${aspect.toFixed(2)}, yaw ${yaw.toFixed(2)}: ${s.toFixed(2)} m inside the near plane`);
          }
        }
      }
    }
  }
});

test('panning across the Tableland\'s north face at the closest zoom moves the camera smoothly', async () => {
  const w = await world('island_01');
  for (const [aspect, zoom] of [[PHONE, ZOOM_LIMITS.phone], [LAPTOP, ZOOM_LIMITS.desktop]]) {
    const rig = rigFor(w, aspect, zoom);
    let prev = null, rawJump = 0;
    for (let z = 190; z <= 300; z += 0.5) {
      place(rig, 558, z, zoom.min);
      rawJump = Math.max(rawJump, Math.abs(surface(w.level, 558, z + 0.5) - surface(w.level, 558, z)));
      const now = { y: rig.camera.position.y, f: rig.focusY };
      if (prev) {
        assert.ok(Math.abs(now.f - prev.f) < 0.6, `focus height jumps ${(now.f - prev.f).toFixed(2)} m at z ${z}`);
        assert.ok(Math.abs(now.y - prev.y) < 1.5, `camera height jumps ${(now.y - prev.y).toFixed(2)} m at z ${z}`);
      }
      prev = now;
    }
    assert.ok(rawJump > 1.2, 'the ground itself is a cliff there');
    place(rig, 558, 190, zoom.min); const low = rig.focusY;
    place(rig, 558, 300, zoom.min); const high = rig.focusY;
    assert.ok(high - low > 18, `the focus climbs onto the plateau (${low.toFixed(1)} to ${high.toFixed(1)})`);
  }
});

test('pinch zoom keeps the point under the fingers in place, and zooming back returns to the start', async () => {
  const w = await world('island_01');
  const size = { w: 844, h: 390 };
  const toScreen = (rig, p) => {
    const v = new THREE.Vector3(p.x, p.y, p.z).project(rig.camera);
    return { x: (v.x + 1) / 2 * size.w, y: (1 - v.y) / 2 * size.h };
  };
  const rig = rigFor(w, PHONE, ZOOM_LIMITS.phone);
  for (const [fx, fz, px, py] of [[300, 300, 600, 120], [558, 330, 200, 300], [200, 250, 422, 195]]) {
    place(rig, fx, fz, 120);
    const start = { x: rig.focus.x, z: rig.focus.z, w: rig.viewWidth };
    const ray = rig.screenRay(px, py, size.w, size.h);
    // The ground point under the fingers, by stepping down the ray (as raycastLevel does).
    let t = 0;
    while (ray.origin.y + ray.dir.y * t > surface(w.level, ray.origin.x + ray.dir.x * t, ray.origin.z + ray.dir.z * t)) t += 0.05;
    const p = { x: ray.origin.x + ray.dir.x * t, y: ray.origin.y + ray.dir.y * t, z: ray.origin.z + ray.dir.z * t };
    let n = 0;
    for (let i = 0; i < 12; i++) {
      rig.zoomAt(1.08, p);
      n++;
      if (rig.distance() > rig.viewDistance()) break; // backed away for clearance: the point may drift
      const s = toScreen(rig, p);
      assert.ok(Math.hypot(s.x - px, s.y - py) < 0.5, `(${fx},${fz}) step ${i}: the point moved to ${s.x.toFixed(2)},${s.y.toFixed(2)} from ${px},${py}`);
    }
    assert.ok(n >= 6 && rig.viewWidth < start.w * 0.7, 'it zoomed in');
    for (let i = 0; i < n; i++) rig.zoomAt(1 / 1.08, p);
    assert.ok(Math.abs(rig.viewWidth - start.w) < 1e-6 * start.w || Math.abs(rig.viewWidth - start.w) < 0.01, `width back to ${start.w}: ${rig.viewWidth}`);
    assert.ok(Math.hypot(rig.focus.x - start.x, rig.focus.z - start.z) < 0.05, `focus back: ${rig.focus.x},${rig.focus.z}`);
  }
});

test('pinch zoom while backed away for clearance: out widens at once around the fingers, in stops where the camera cannot come down', async () => {
  const w = await world('island_01');
  const size = { w: 844, h: 390 };
  const rig = rigFor(w, PHONE, ZOOM_LIMITS.phone);
  place(rig, 860, 160, 30);
  assert.ok(rig.distance() > rig.viewDistance() * 1.1, 'backed away over the wood');
  const [px, py] = [600, 120];
  const ray = rig.screenRay(px, py, size.w, size.h);
  const p = raycastLevel(w.level, ray.origin, ray.dir, 20000);
  const toScreen = () => {
    const v = new THREE.Vector3(p.x, p.y, p.z).project(rig.camera);
    return Math.hypot((v.x + 1) / 2 * size.w - px, (1 - v.y) / 2 * size.h - py);
  };
  const start = { x: rig.focus.x, z: rig.focus.z, w: rig.viewWidth, d: rig.distance() };
  rig.zoomAt(1.08, p); // in: the camera cannot come closer here
  assert.deepEqual({ x: rig.focus.x, z: rig.focus.z, w: rig.viewWidth, d: rig.distance() }, start, 'blocked: nothing moves');
  let last = rig.distance();
  for (let i = 0; i < 8; i++) {
    rig.zoomAt(1 / 1.08, p);
    assert.ok(rig.distance() > last * 1.05, `step ${i}: the view widens at once (${last.toFixed(2)} to ${rig.distance().toFixed(2)})`);
    assert.ok(toScreen() < 0.5, `step ${i}: the point moved ${toScreen().toFixed(2)} px`);
    last = rig.distance();
  }
});

test('panning moves the ground under the focus with the fingers, also when backed away for clearance', async () => {
  const w = await world('island_01');
  const rig = rigFor(w, PHONE, ZOOM_LIMITS.phone);
  place(rig, 860, 160, 30);
  assert.ok(rig.distance() > rig.viewDistance(), 'backed away over the wood');
  const vw = 844;
  const mpp = rig.distance() * 2 * PHONE * TAN_HALF_V / vw;
  const x0 = rig.focus.x;
  rig.panByPixels(-100, 0, vw, 390);
  assert.ok(Math.abs(rig.focus.x - x0 - 100 * mpp) < 1e-9);
});

// ---- the yaw (#226: the view from behind the own start) ----

const SIZE = { w: 844, h: 390 };
const onScreen = (rig, x, y, z) => {
  const v = new THREE.Vector3(x, y, z).project(rig.camera);
  return { x: (v.x + 1) / 2 * SIZE.w, y: (1 - v.y) / 2 * SIZE.h };
};

test('yaw -PI / 2 looks along +X: what lies further along +X is above the focus, what lies along +Z to the right', async () => {
  const w = await world('island_01');
  const rig = rigFor(w, PHONE, ZOOM_LIMITS.phone, true, -Math.PI / 2);
  place(rig, 300, 300, 130);
  assert.equal(rig.yaw, -Math.PI / 2);
  const y = rig.focusY, centre = onScreen(rig, 300, y, 300);
  assert.ok(Math.hypot(centre.x - SIZE.w / 2, centre.y - SIZE.h / 2) < 1e-6, 'the focus is the screen centre');
  const ahead = onScreen(rig, 320, y, 300), right = onScreen(rig, 300, y, 320);
  assert.ok(Math.abs(ahead.x - centre.x) < 1e-6 && ahead.y < centre.y - 20, JSON.stringify(ahead));
  assert.ok(Math.abs(right.y - centre.y) < 1e-6 && right.x > centre.x + 20, JSON.stringify(right));
  // The same picture as along -Z, turned: the camera stands as far behind and above the focus.
  const north = rigFor(w, PHONE, ZOOM_LIMITS.phone); place(north, 300, 300, 130);
  assert.equal(300 - rig.camera.position.x, north.camera.position.z - 300);
  assert.equal(rig.camera.position.y, north.camera.position.y);
});

test('panning follows the fingers at every yaw: 100 px to the right moves the focus along -Z when looking along +X', async () => {
  const w = await world('island_01');
  const rig = rigFor(w, PHONE, ZOOM_LIMITS.phone, false, -Math.PI / 2);
  place(rig, 300, 300, 120);
  rig.panByPixels(100, 0, SIZE.w, SIZE.h);
  assert.equal(rig.focus.x, 300);
  assert.ok(Math.abs(rig.focus.z - (300 - 100 * 120 / SIZE.w)) < 1e-9, `${rig.focus.z}`);
  for (const yaw of YAWS) {
    rig.setYaw(yaw);
    place(rig, 300, 300, 120);
    rig.panByPixels(6, 4, SIZE.w, SIZE.h); // the ground point that was at the centre is now 6 px right of it and about 4 px below
    const p = onScreen(rig, 300, rig.focusY, 300);
    assert.ok(Math.abs(p.x - SIZE.w / 2 - 6) < 0.2 && Math.abs(p.y - SIZE.h / 2 - 4) < 0.2, `yaw ${yaw}: ${JSON.stringify(p)}`);
  }
});

test('a pinch keeps the ground under the fingers within a pixel at every yaw, also at the edge of the level', async () => {
  for (const name of ['island_01', 'island_04']) {
    const w = await world(name);
    const b = w.bounds, midX = (b.minX + b.maxX) / 2, midZ = (b.minZ + b.maxZ) / 2;
    for (const yaw of YAWS) {
      const rig = rigFor(w, PHONE, ZOOM_LIMITS.phone, true, yaw);
      for (const [fx, fz] of [[midX, midZ], [b.minX, midZ], [b.maxX, midZ], [midX, b.minZ], [midX, b.maxZ]]) {
        for (const [px, py] of [[422, 195], [600, 120], [200, 300]]) {
          place(rig, fx, fz, 160);
          const { origin, dir } = rig.screenRay(px, py, SIZE.w, SIZE.h);
          const p = raycastLevel(w.level, origin, dir, 20000);
          if (!p || p.x < b.minX || p.x > b.maxX || p.z < b.minZ || p.z > b.maxZ) continue; // the fingers are beside the level
          rig.zoomAt(1.5, p);
          if (rig.distance() > rig.viewDistance()) continue; // backed away for clearance
          const s = onScreen(rig, p.x, p.y, p.z);
          assert.ok(Math.hypot(s.x - px, s.y - py) < 1, `${name} yaw ${yaw.toFixed(2)} focus ${fx},${fz} at ${px},${py}: moved to ${s.x.toFixed(2)},${s.y.toFixed(2)}`);
        }
      }
    }
  }
});

test('setYaw turns the view about its focus and measures the widest zoom again', async () => {
  const w = await world('island_04');
  const rig = rigFor(w, LAPTOP, ZOOM_LIMITS.desktop);
  place(rig, 200, 150, 130);
  const wide = rig.maxViewWidth;
  rig.setYaw(Math.PI / 2);
  assert.deepEqual([rig.focus.x, rig.focus.z, rig.viewWidth], [200, 150, 130]);
  assert.equal(rig.camera.rotation.y, Math.PI / 2);
  assert.equal(rig.maxViewWidth, rigFor(w, LAPTOP, ZOOM_LIMITS.desktop, true, Math.PI / 2).maxViewWidth);
  assert.ok(rig.maxViewWidth > wide, 'the level is longer along the view now');
  rig.viewWidth = 1e6; rig.focus.x = (w.bounds.minX + w.bounds.maxX) / 2; rig.focus.z = (w.bounds.minZ + w.bounds.maxZ) / 2; rig.update();
  for (const x of [w.bounds.minX, w.bounds.maxX]) for (const z of [w.bounds.minZ, w.bounds.maxZ]) {
    const v = new THREE.Vector3(x, w.meanY, z).project(rig.camera);
    assert.ok(Math.abs(v.x) <= 1 + 1e-6 && Math.abs(v.y) <= 1 + 1e-6, 'the widest zoom shows the whole level');
  }
  rig.setYaw(0);
  assert.equal(rig.maxViewWidth, wide);
});

test('the clearance looks at the ground the turned view has behind and before it: a ridge there lifts the camera as it does along -Z', () => {
  // A ground described in the view's own directions: u along screen right, b backward; a ridge behind the focus, a hill before it.
  const high = (u, b, r) => (b + r > 170 && b - r < 260 ? 60 : 0) + (b - r < -80 && b + r > -120 && Math.abs(u) < 60 + r ? 20 : 0);
  const make = (yaw) => {
    const c = Math.round(Math.cos(yaw)), s = Math.round(Math.sin(yaw));
    const at = (x, z, r) => high(x * c - z * s, x * s + z * c, r);
    const all = { minX: -2000, maxX: 2000, minZ: -2000, maxZ: 2000 };
    const rig = createCameraRig(PHONE, all, { focusY: 0, minViewWidth: 20, maxViewWidth: 400, ground: { top: 60, height: at, ceiling: at }, yaw });
    return (u, b, w) => { place(rig, u * c + b * s, -u * s + b * c, w); return [rig.distance(), rig.focusY, rig.viewDistance()]; };
  };
  const north = make(0);
  let lifted = 0;
  for (const yaw of [-Math.PI / 2, Math.PI / 2]) {
    const turned = make(yaw);
    for (let u = -100; u <= 100; u += 50) for (let b = 0; b <= 300; b += 5) for (const w of [30, 60, 120, 250]) {
      const want = north(u, b, w), got = turned(u, b, w);
      if (want[0] > want[2] + 1e-6) lifted++;
      for (let i = 0; i < 3; i++) assert.ok(Math.abs(got[i] - want[i]) < 1e-6, `yaw ${yaw}, ${u} right, ${b} back, ${w} m: ${got} instead of ${want}`);
    }
  }
  assert.ok(lifted > 20, `the ridge lifts the camera in ${lifted} of the views`);
});

// ---- a level closed in by slopes (level.json `field`): a wide view stays filled with the field ----

const VALLEY = { minX: 0, minZ: 0, maxX: 460, maxZ: 295 }, FIELD = { minX: 25, maxX: 435, minZ: 25, maxZ: 270 };
const valleyRig = (aspect, yaw, phone = true) => {
  const zoom = zoomLimits(phone, { field: FIELD });
  return createCameraRig(aspect, VALLEY, { focusY: 3, focusBounds: FIELD, overhang: FIELD_OVERHANG, minViewWidth: zoom.min, maxViewWidth: zoom.max, yaw });
};

test('focusRange: room for the view on both sides, the focus stays on the field, a view too long shows as much past both ends', () => {
  assert.deepEqual(focusRange(25, 270, -3, -3), [25, 270]);
  assert.deepEqual(focusRange(25, 270, 57, 57), [82, 213]);
  assert.deepEqual(focusRange(25, 435, 22, 42), [47, 393]);
  assert.deepEqual(focusRange(25, 270, 400, 400), [147.5, 147.5]);
  const [mid] = focusRange(0, 100, 50, 90);
  assert.equal(0 - (mid - 50), (mid + 90) - 100);
});

test('panning a field into any corner, at any zoom, from both sides: the screen\'s middle row and column end at most 8 m outside it, 1 m at the bottom (#229)', () => {
  assert.deepEqual(FIELD_OVERHANG, { side: 8, ahead: 8, behind: 1 });
  for (const aspect of [PHONE, WIDE_PHONE, LAPTOP]) for (const yaw of [-Math.PI / 2, Math.PI / 2]) for (const width of [50, 90, 130, 200]) {
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const rig = valleyRig(aspect, yaw);
      place(rig, 1000 * sx, 1000 * sz, width);
      const ends = [[0, 0.5], [1, 0.5], [0.5, 0], [0.5, 1]].map(([u, v]) => rig.focusPlanePoint(u * 1000, v * 1000, 1000, 1000));
      const bottom = ends[3].x, past = yaw < 0 ? FIELD.minX - bottom : bottom - FIELD.maxX; // -PI/2 looks east: the bottom is west
      assert.ok(past <= 1 + 1e-6, `${width} m, yaw ${yaw}: ${past} m past the field at the bottom`);
      const x = ends.map((p) => p.x), z = ends.map((p) => p.z), at = `${width} m, yaw ${yaw}, aspect ${aspect}, corner ${sx} ${sz}`;
      assert.ok(Math.min(...x) >= FIELD.minX - 8 - 1e-6 && Math.max(...x) <= FIELD.maxX + 8 + 1e-6, `${at}: x ${Math.min(...x)} to ${Math.max(...x)}`);
      assert.ok(Math.min(...z) >= FIELD.minZ - 8 - 1e-6 && Math.max(...z) <= FIELD.maxZ + 8 + 1e-6, `${at}: z ${Math.min(...z)} to ${Math.max(...z)}`);
      // and no closer than the edge itself: the rim can be brought into view on every side
      assert.ok(sx < 0 ? Math.min(...x) <= FIELD.minX : Math.max(...x) >= FIELD.maxX, `${at}: the end of x in view`);
      assert.ok(sz < 0 ? Math.min(...z) <= FIELD.minZ : Math.max(...z) >= FIELD.maxZ, `${at}: the side in view`);
    }
  }
});

test('zooming in beside the border of a field keeps the ground under the fingers within a pixel', () => {
  for (const yaw of [-Math.PI / 2, Math.PI / 2]) {
    for (const [fx, fz] of [[25, 25], [435, 270], [230, 25], [230, 270]]) {
      for (const [px, py] of [[422, 195], [600, 120], [200, 300]]) {
        const rig = valleyRig(PHONE, yaw);
        place(rig, fx, fz, 190);
        const p = rig.focusPlanePoint(px, py, SIZE.w, SIZE.h);
        if (p.x < FIELD.minX || p.x > FIELD.maxX || p.z < FIELD.minZ || p.z > FIELD.maxZ) continue;
        rig.zoomAt(1.5, p);
        const s = onScreen(rig, p.x, p.y, p.z);
        assert.ok(Math.hypot(s.x - px, s.y - py) < 1, `yaw ${yaw} focus ${fx},${fz} at ${px},${py}: ${JSON.stringify(s)}`);
      }
    }
  }
});

test('zoomLimits: 50 to 200 m on a level with a field, on every device (#229)', () => {
  for (const phone of [true, false]) assert.deepEqual(zoomLimits(phone, { field: FIELD }), { min: 50, max: 200 });
  assert.equal(zoomLimits(true, { field: null }), ZOOM_LIMITS.phone);
  assert.equal(zoomLimits(false, { field: null }), ZOOM_LIMITS.desktop);
});

test('the zoom on a field ends at 50 and 200 m at any yaw and aspect; aiming lifts the widest to the whole level', () => {
  for (const aspect of [LAPTOP, PHONE]) for (const yaw of [-Math.PI / 2, Math.PI / 2, 0]) {
    const rig = valleyRig(aspect, yaw, false);
    rig.zoomAt(1e-3, null);
    assert.equal(rig.viewWidth, 200);
    rig.zoomAt(1e3, null);
    assert.equal(rig.viewWidth, 50);
    rig.liftWidthCap(true); // the tools' wide view: the whole level
    assert.ok(rig.maxViewWidth > 300);
    rig.liftWidthCap(false);
    assert.equal(rig.maxViewWidth, 200);
  }
});

test('on purpose: pinching out beside the border of a field slides the view inwards, without a jump, and not at all far from the border', () => {
  for (const yaw of [-Math.PI / 2, Math.PI / 2]) {
    /** Pinches out from 60 m to the widest in steps of 1 % about the screen centre; how far the focus slid in each step. */
    const slides = (z) => {
      const rig = valleyRig(PHONE, yaw);
      place(rig, 230, z, 60);
      const out = [];
      while (rig.viewWidth < 200 - 1e-6) {
        const before = { ...rig.focus }, w = rig.viewWidth;
        rig.zoomAt(1 / 1.01, rig.focusPlanePoint(SIZE.w / 2, SIZE.h / 2, SIZE.w, SIZE.h));
        out.push({ by: rig.focus.z - before.z, wider: rig.viewWidth - w });
      }
      return { out, end: rig.focus.z };
    };
    for (const [z, inward, end] of [[25, 1, 117], [60, 1, 117], [270, -1, 178]]) {
      const s = slides(z);
      assert.ok(Math.abs(s.end - end) < 1e-6, `from z ${z} to ${s.end}`);
      for (const { by, wider } of s.out) assert.ok(by * inward >= -1e-6 && Math.abs(by) <= wider / 2 + 1e-6, `from z ${z}: a step ${wider} m wider slid ${by} m`);
    }
    for (const z of [117, 147, 178]) for (const { by } of slides(z).out) assert.ok(Math.abs(by) < 1e-6, `from z ${z}: slid ${by} m`);
  }
});

// ---- the level played (valley_02 #293, valley_03 #357): a field seen along north-south, with its own widest zoom ----

test('the level played: the widest zoom on a phone in landscape shows the field\'s whole width on the bottom row, for both sides', async () => {
  const w = await world(DEFAULT_LEVEL);
  const { level } = w, field = level.field;
  const zoom = zoomLimits(true, level);
  assert.deepEqual(zoom, { min: 50, max: 270 });
  const inner = { minX: field.minX + 5.4, maxX: field.maxX - 5.4 }; // the rim's foot at its furthest in (build.py RIM_WIDTH)
  for (const [side, yaw] of [[0, viewYaw(level, 0)], [1, viewYaw(level, 1)]]) {
    const rig = createCameraRig(PHONE, w.bounds, { focusY: w.meanY, focusBounds: field, overhang: FIELD_OVERHANG, minViewWidth: zoom.min, maxViewWidth: zoom.max, ground: w.ground, yaw });
    const at = openingFocus(level, side, 270);
    rig.zoomAt(1e-3, null);
    place(rig, at.x, at.z, 1e4);
    assert.equal(rig.viewWidth, 270);
    const [l, r] = [0, SIZE.w].map((px) => rig.focusPlanePoint(px, SIZE.h, SIZE.w, SIZE.h));
    assert.ok(Math.min(l.x, r.x) <= inner.minX && Math.max(l.x, r.x) >= inner.maxX, `side ${side}: the bottom row runs from x ${l.x.toFixed(1)} to ${r.x.toFixed(1)}`);
    const own = baseOf(level, side), s = onScreen(rig, own.x, w.meanY, own.z);
    assert.ok(s.y > SIZE.h / 2 && s.y < SIZE.h, `side ${side}: own HQ at ${s.y.toFixed(0)} px of ${SIZE.h}, in the lower half`);
  }
});

test('the level played: panning into any corner at any zoom, from both sides, ends at most 8 m past the field, 1 m at the bottom', async () => {
  const w = await world(DEFAULT_LEVEL);
  const { level } = w, field = level.field, zoom = zoomLimits(true, level);
  for (const aspect of [PHONE, WIDE_PHONE, LAPTOP]) for (const side of [0, 1]) for (const width of [50, 130, 200, 270]) {
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const yaw = viewYaw(level, side);
      const rig = createCameraRig(aspect, w.bounds, { focusY: 3, focusBounds: field, overhang: FIELD_OVERHANG, minViewWidth: zoom.min, maxViewWidth: zoom.max, yaw });
      place(rig, 1000 * sx, 1000 * sz, width);
      const [, , , bottom] = [[0, 0.5], [1, 0.5], [0.5, 0], [0.5, 1]].map(([u, v]) => rig.focusPlanePoint(u * 1000, v * 1000, 1000, 1000));
      const past = side === 0 ? bottom.z - field.maxZ : field.minZ - bottom.z; // side 0 looks north: its bottom is south
      assert.ok(past <= 1 + 1e-6, `${width} m, side ${side}, aspect ${aspect}: ${past} m past the field at the bottom`);
    }
  }
});

/**
 * Whether some pan position at view width `width` shows both HQ footprints of the level played whole (their ground corners and
 * roof corners) on a landscape phone, seen as `side`: the focus is swept along the view axis and clamped as a player's would be.
 */
function bothHqsFit(w, side, width) {
  const { level } = w, zoom = { min: 50, max: width };
  const rig = createCameraRig(PHONE, w.bounds, { focusY: w.meanY, focusBounds: level.field, overhang: FIELD_OVERHANG, minViewWidth: zoom.min, maxViewWidth: zoom.max, ground: w.ground, yaw: viewYaw(level, side) });
  const corners = [0, 1].flatMap((s) => {
    const b = baseOf(level, s), f = footprint(level, 'hq', b.x, b.z, frontDir(level, s));
    const hx = (f.dir % 2 ? f.width : f.length) / 2, hz = (f.dir % 2 ? f.length : f.width) / 2, y = sampleHeight(level, f.x, f.z);
    return [-1, 1].flatMap((sx) => [-1, 1].flatMap((sz) => [0, STRUCTURES.hq.height].map((up) => [f.x + sx * hx, y + up, f.z + sz * hz])));
  });
  for (let z = level.field.minZ; z <= level.field.maxZ; z += 2) {
    place(rig, (level.field.minX + level.field.maxX) / 2, z, width);
    if (rig.viewWidth < width - 1e-6) return false;
    if (corners.every(([x, y, cz]) => { const s = onScreen(rig, x, y, cz); return s.x >= 0 && s.x <= SIZE.w && s.y >= 0 && s.y <= SIZE.h; })) return true;
  }
  return false;
}

test('the level played: the widest zoom shows both HQs whole on a landscape phone, from either side; 10 m less does not (#293)', async () => {
  const w = await world(DEFAULT_LEVEL);
  let least = null;
  for (let width = 200; width <= 450 && least === null; width += 1) if ([0, 1].every((side) => bothHqsFit(w, side, width))) least = width;
  console.log(`# the least view width that shows both HQs from either side: ${least} m`);
  const { max } = zoomLimits(true, w.level);
  assert.ok([0, 1].every((side) => bothHqsFit(w, side, max)), `${max} m`);
  assert.equal(max, Math.ceil(least / 10) * 10, `${least} m rounded up to 10 m`);
});
