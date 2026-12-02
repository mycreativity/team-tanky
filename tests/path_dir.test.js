// The path-direction map (src/world/path_dir.js, path_dir.png): encoding, the shader's turns,
// the optional level.json entry, and the exported maps of the level folders against the
// paths actually painted in them.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PATH_BINS, encodePathDir, decodePathDir, samplePathDir, pathBins, pathUv } from '../src/world/path_dir.js';
import { buildLevel, parseLevelJson, GROUND } from '../src/world/level.js';
import { decodePng } from '../src/world/png.js';
import { inflateNode, writePng } from './helpers/png_node.js';
import { fixtureLevel, levelFiles } from './helpers/level_fixture.js';
import { loadLevelFolder } from './helpers/level_folder.js';

/** Difference of two orientations modulo pi, in radians (0 .. pi / 2). */
function orientationGap(a, b) {
  const d = Math.abs(a - b) % Math.PI;
  return Math.min(d, Math.PI - d);
}
const DEG = Math.PI / 180;

test('path direction: a direction and its reverse encode alike and decode back', () => {
  for (let deg = 0; deg < 360; deg += 7.5) {
    const a = deg * DEG;
    const bytes = encodePathDir(Math.cos(a), Math.sin(a), 1);
    assert.deepEqual(bytes, encodePathDir(-Math.cos(a), -Math.sin(a), 1), `${deg} and ${deg + 180} degrees`);
    const { angle, strength } = decodePathDir(...bytes);
    assert.ok(angle >= 0 && angle < Math.PI, `angle ${angle} in [0, pi)`);
    assert.ok(orientationGap(angle, a) < 0.6 * DEG, `${deg} degrees came back as ${angle / DEG}`);
    assert.ok(strength > 0.99, `strength ${strength}`);
  }
  // A diagonal is not its mirror image: the sign of z matters.
  assert.ok(orientationGap(decodePathDir(...encodePathDir(1, 1, 1)).angle, 45 * DEG) < DEG);
  assert.ok(orientationGap(decodePathDir(...encodePathDir(1, -1, 1)).angle, 135 * DEG) < DEG);
});

test('path direction: weight 0 (or no map) leaves the texture as painted, streaks along z', () => {
  assert.deepEqual(decodePathDir(128, 128, 0), { angle: Math.PI / 2, strength: 0 });
  assert.deepEqual(decodePathDir(255, 128, 0), { angle: Math.PI / 2, strength: 0 }); // weight decides
  assert.deepEqual(samplePathDir({ pathDir: null }, 10, 10), { angle: Math.PI / 2, strength: 0 });
  // Fading out, an east-west path turns towards the default, never past it.
  const ew = encodePathDir(1, 0, 1);
  let last = 0;
  for (const w of [1, 0.8, 0.6, 0.4, 0.2]) {
    const { angle, strength } = decodePathDir(ew[0], ew[1], 255 * w);
    const gap = orientationGap(angle, 0);
    assert.ok(gap >= last - 1e-9 && gap <= Math.PI / 2, `weight ${w}: ${angle / DEG} degrees`);
    assert.ok(Math.abs(strength - w) < 0.01);
    last = gap;
  }
});

test('path direction: the texture turn puts the streaks (v) along the path and is rigid', () => {
  for (let deg = 0; deg < 180; deg += 15) {
    const phi = deg * DEG;
    const [u, v] = pathUv(Math.cos(phi), Math.sin(phi), phi);
    assert.ok(Math.abs(u) < 1e-12 && Math.abs(v - 1) < 1e-12, `${deg} degrees: (${u}, ${v})`);
    const [a, b] = pathUv(3, -4, phi);
    assert.ok(Math.abs(Math.hypot(a, b) - 5) < 1e-12, 'lengths are kept');
  }
  const [u, v] = pathUv(3, -4, Math.PI / 2);
  assert.ok(Math.abs(u - 3) < 1e-12 && Math.abs(v + 4) < 1e-12, 'pi / 2 is the texture as painted');
});

test('path direction: the two turns blend continuously, also across 180 degrees', () => {
  const step = Math.PI / PATH_BINS;
  // The blend as the weight each fixed turn gets: continuous in the angle, modulo pi.
  const weights = (angle) => {
    const { phi0, phi1, t } = pathBins(angle);
    const w = new Array(PATH_BINS).fill(0);
    w[Math.round(phi0 / step)] += 1 - t;
    w[Math.round(phi1 / step)] += t;
    return w;
  };
  for (let a = -Math.PI; a < 2 * Math.PI; a += 0.01) {
    const { phi0, phi1, t } = pathBins(a);
    assert.ok(t >= 0 && t < 1);
    assert.ok(phi0 >= 0 && phi0 < Math.PI && phi1 >= 0 && phi1 < Math.PI, 'turns stay below pi');
    const w0 = weights(a), w1 = weights(a + 1e-6);
    assert.ok(w0.every((x, i) => Math.abs(x - w1[i]) < 1e-4), `continuous at ${a}`);
    // The blended turns lie within one bin of the angle.
    assert.ok(orientationGap(phi0, a) <= step + 1e-9 && orientationGap(phi1, a) <= step + 1e-9);
  }
  assert.deepEqual(pathBins(Math.PI - 1e-9).phi1, 0, 'the last bin blends into bin 0 (angle 0), not pi');
});

// -- level.json and buildLevel ---------------------------------------------------------

const small = fixtureLevel({ island: [60, 40], bases: [{ kind: 'bay', x: 50, z: 60, startRadius: 6 }, { kind: 'massif', x: 90, z: 60, startRadius: 6 }], pocket: false, rise: false });
const files = levelFiles(small);
const nx = small.width + 1, nz = small.depth + 1;
const map = new Uint8Array(nx * nz * 4);
for (let i = 0; i < nx * nz; i++) map.set([...encodePathDir(1, 1, 1), 255], i * 4);
const pathDirPng = await decodePng(writePng(nx, nz, map, { filter: 2 }).bytes, inflateNode);
const buffers = {
  height: files.height,
  groundA: await decodePng(files.png.groundA, inflateNode), groundB: await decodePng(files.png.groundB, inflateNode),
  bake: await decodePng(files.png.bake, inflateNode), shore: await decodePng(files.png.shore, inflateNode),
  props: files.props, decals: files.decals,
};
const withMap = { ...files.meta, pathDir: { file: 'path_dir.png', cell: 1, nx, nz } };

test('level.json: pathDir is optional; without it the level has no map', () => {
  const L = buildLevel(parseLevelJson(JSON.stringify(files.meta)), buffers);
  assert.equal(L.pathDir, null);
  assert.equal(samplePathDir(L, 30, 30).angle, Math.PI / 2);
});

test('level.json: a named path_dir.png is checked and kept', () => {
  const L = buildLevel(parseLevelJson(JSON.stringify(withMap)), { ...buffers, pathDir: pathDirPng });
  assert.deepEqual({ cell: L.pathDir.cell, nx: L.pathDir.nx, nz: L.pathDir.nz }, { cell: 1, nx, nz });
  assert.deepEqual(L.pathDir.data, map);
  const s = samplePathDir(L, L.minX + 20.5, L.minZ + 10.25);
  assert.ok(orientationGap(s.angle, 45 * DEG) < 2 * DEG, `${s.angle / DEG} degrees`);

  const bad = (edit) => { const m = structuredClone(withMap); edit(m); return JSON.stringify(m); };
  const texts = {
    'cell': bad((m) => { m.pathDir.cell = 0.5; }),
    'nx': bad((m) => { m.pathDir.nx += 1; }),
    'nz': bad((m) => { m.pathDir.nz = 3; }),
    'no file': bad((m) => { delete m.pathDir.file; }),
    'not an object': bad((m) => { m.pathDir = 'path_dir.png'; }),
  };
  for (const [what, text] of Object.entries(texts)) assert.throws(() => parseLevelJson(text), /^Error: Invalid level: .*pathDir/, what);

  const meta = parseLevelJson(JSON.stringify(withMap));
  const smaller = { width: nx - 1, height: nz, data: pathDirPng.data.subarray(0, (nx - 1) * nz * 4) };
  assert.throws(() => buildLevel(meta, buffers), /^Error: Invalid level: path_dir.png is missing/);
  assert.throws(() => buildLevel(meta, { ...buffers, pathDir: smaller }), /^Error: Invalid level: path_dir.png is /);
});

// -- the exported level folders ----------------------------------------------------------

/**
 * Points well inside the painted paths of a level, each with the orientation of the painted
 * strip around it (the main axis of the path weights within `r` metres) where that strip is
 * clearly long and thin (one axis at least `ratio` times the other): no junctions, no ends.
 */
function paintedPathAxes(level, r = 7, ratio = 4, every = 4) {
  const g = level.ground, P = GROUND.indexOf('path'), k = Math.round(r / g.cell);
  const w = (ix, iz) => g.data[(iz * g.nx + ix) * 8 + P];
  const out = [];
  for (let iz = k; iz < g.nz - k; iz += every) {
    for (let ix = k; ix < g.nx - k; ix += every) {
      if (w(ix, iz) < 240) continue;
      let s = 0, sx = 0, sz = 0, sxx = 0, szz = 0, sxz = 0;
      for (let dz = -k; dz <= k; dz++) {
        for (let dx = -k; dx <= k; dx++) {
          if (dx * dx + dz * dz > k * k) continue;
          const v = w(ix + dx, iz + dz) / 255;
          s += v; sx += v * dx; sz += v * dz; sxx += v * dx * dx; szz += v * dz * dz; sxz += v * dx * dz;
        }
      }
      const mx = sx / s, mz = sz / s;
      const cxx = sxx / s - mx * mx, czz = szz / s - mz * mz, cxz = sxz / s - mx * mz;
      const tr = cxx + czz, det = cxx * czz - cxz * cxz, disc = Math.sqrt(Math.max(0, tr * tr / 4 - det));
      const l1 = tr / 2 + disc, l2 = tr / 2 - disc;
      if (!(l2 > 0) || l1 / l2 < ratio) continue;
      let angle = 0.5 * Math.atan2(2 * cxz, cxx - czz);
      if (angle < 0) angle += Math.PI;
      out.push({ x: level.minX + ix * g.cell, z: level.minZ + iz * g.cell, angle });
    }
  }
  return out;
}

for (const name of ['test_patch', 'kit_showcase', 'vignette']) {
  test(`${name}: path_dir.png runs along the painted paths`, async () => {
    const { level } = await loadLevelFolder(name);
    assert.ok(level.pathDir, 'the level has a path-direction map');
    const points = paintedPathAxes(level);
    assert.ok(points.length >= 20, `${points.length} straight path points`);
    // Where two paths meet the map is less certain (shorter vector) and the painted strip
    // has no single axis; those points are left out. At the corners of test_patch's
    // polyline the paint's axis (over 7 m) and the map (blurred) round the corner
    // differently, so the bound for every point is loose and most must be close.
    let diagonal = 0, close = 0, checked = 0;
    for (const p of points) {
      const s = samplePathDir(level, p.x, p.z);
      if (s.strength < 0.8) continue;
      checked++;
      const gap = orientationGap(s.angle, p.angle);
      assert.ok(gap < 18 * DEG, `at (${p.x}, ${p.z}) the map says ${(s.angle / DEG).toFixed(1)}, the paint ${(p.angle / DEG).toFixed(1)} degrees`);
      if (gap < 5 * DEG) close++;
      // Stretches between 20 and 70 degrees off either axis tell a mirrored or swapped map apart.
      const off = Math.min(p.angle % (Math.PI / 2), Math.PI / 2 - (p.angle % (Math.PI / 2)));
      if (off > 20 * DEG && gap < 5 * DEG) diagonal++;
    }
    assert.ok(checked >= 0.6 * points.length, `${checked} of ${points.length} points on the paths have a strong direction`);
    assert.ok(close >= 0.85 * checked, `${close} of ${checked} within 5 degrees`);
    assert.ok(diagonal >= 5, `${diagonal} diagonal stretches within 5 degrees`);
    // Far from any path the map is empty.
    assert.equal(samplePathDir(level, level.minX + 1, level.minZ + 1).strength, 0);
  });
}
