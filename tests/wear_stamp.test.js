import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  WEAR_TILE, WEAR_MARGIN, HEADING_BINS, ACROSS_RANGE, GAUGE, BAND, LENGTH, PRESS, trackByte, CHURN_CODE, WET_REACH,
  landBounds, wearLayout, createWearGrid, texelAt, markDirty, takeDirty, bandRect, headingBin,
  trackCode, decodeTrack, stampNewTracks, stampCraterNow, restampAllTracks, wearBytes, clearWear, CRATER_PROFILE,
  CRATER_COVER, CRATER_COVER_JITTER, CRATER_WIPE, CRATER_SIZE_JITTER, CRATER_STRETCH, CRATER_WOBBLE, CRATER_RAYS, CRATER_FLOOR,
  craterShape, craterDistance, KIND_NAMES, stampSootNow, sootAt, SOOT_CELL,
} from '../src/render/wear_stamp.js';
import { TRACK_SPACING, STAMP_FLOATS, STAMP_PIVOT, KIND_CODE } from '../src/sim/drive.js';
import { KINDS } from '../src/sim/kinds.js';

const CELL = 0.25;

/** A map over 0..100 x 0..60 m (plus the margin) at 0.25 m. */
function grid() {
  return createWearGrid(wearLayout({ minX: 0, minZ: 0, maxX: 100, maxZ: 60 }, CELL));
}

/** A track log from [x, z, heading, wet, flags] rows (flags 0: no kind, the middle gauge). */
function log(rows) {
  const data = new Float32Array(Math.max(STAMP_FLOATS, rows.length * STAMP_FLOATS));
  rows.forEach((r, k) => data.set(r.length < 5 ? [...r, 0] : r, k * STAMP_FLOATS));
  return { count: rows.length, data };
}

/** Stamps of a tank driving from (x0, z) along `heading` for `metres`, every TRACK_SPACING. */
function straight(x0, z, metres, wet = 0, heading = 0, flags = 0) {
  const rows = [];
  for (let s = 0; s <= metres; s += TRACK_SPACING) rows.push([x0 + Math.cos(heading) * s, z + Math.sin(heading) * s, heading, wet, flags]);
  return rows;
}

/** Stamps of a tank turning on the spot at (x, z) from heading a0 by `turn` rad. */
function pivot(x, z, a0, turn, flags = 0, wet = 0) {
  const rows = [];
  for (let a = 0.2; a <= turn + 1e-6; a += 0.2) rows.push([x, z, a0 + a, wet, flags | STAMP_PIVOT]);
  return rows;
}

/** The texel under world point (x, z). */
function at(g, x, z) {
  const L = g.layout;
  return texelAt(g, Math.floor((x - L.minX) / L.cell), Math.floor((z - L.minZ) / L.cell));
}

/** Every texel of the map as one byte array (zeros where no tile is allocated). */
function bytes(g) {
  const L = g.layout, out = new Uint8Array(L.nx * L.nz * 4);
  g.tiles.forEach((t, n) => {
    if (!t) return;
    const tx = n % L.tilesX, tz = Math.floor(n / L.tilesX);
    for (let r = 0; r < WEAR_TILE; r++) out.set(t.subarray(r * WEAR_TILE * 4, (r + 1) * WEAR_TILE * 4), ((tz * WEAR_TILE + r) * L.nx + tx * WEAR_TILE) * 4);
  });
  return out;
}

const CORE = trackByte(1, PRESS.unknown); // R in the middle of a band without a kind

test('the layout covers the land plus the margin in whole tiles', () => {
  const L = wearLayout({ minX: 10, minZ: 20, maxX: 110, maxZ: 70 }, CELL);
  assert.equal(L.minX, 10 - WEAR_MARGIN);
  assert.equal(L.minZ, 20 - WEAR_MARGIN);
  assert.equal(L.nx % WEAR_TILE, 0);
  assert.equal(L.nz % WEAR_TILE, 0);
  assert.equal(L.cell, CELL);
  assert.equal(L.wanted, CELL);
  assert.ok(L.nx * L.cell >= 100 + 2 * WEAR_MARGIN && (L.nx - WEAR_TILE) * L.cell < 100 + 2 * WEAR_MARGIN);
  assert.ok(L.nz * L.cell >= 50 + 2 * WEAR_MARGIN && (L.nz - WEAR_TILE) * L.cell < 50 + 2 * WEAR_MARGIN);
});

test('a GPU limited to 4096 texels gets the explicit 0.3 m cell, and the layout says so', () => {
  const island = { minX: 43, minZ: 91, maxX: 1063, maxZ: 497 }; // island_01's land, about
  assert.ok(wearLayout(island, CELL).nx > 4096);
  const L = wearLayout(island, CELL, 4096);
  assert.equal(L.cell, 0.3);
  assert.equal(L.wanted, CELL);
  assert.ok(L.nx <= 4096 && L.nz <= 4096);
  assert.ok(L.nx * L.cell >= 1020 + 2 * WEAR_MARGIN);
  assert.equal(wearLayout(island, 0.5, 4096).cell, 0.5, 'low fits as it is');
});

test('land bounds: the height nodes above the water', () => {
  const nx = 21, nz = 11, data = new Float32Array(nx * nz).fill(-2);
  for (let j = 3; j <= 7; j++) for (let i = 4; i <= 15; i++) data[j * nx + i] = 5;
  const b = landBounds({ minX: 100, minZ: 50, height: { nx, nz, cell: 0.5, data } });
  assert.deepEqual(b, { minX: 102, maxX: 107.5, minZ: 51.5, maxZ: 53.5 });
});

test('a straight drive leaves two separate bands with untouched ground between them', () => {
  const g = grid();
  stampNewTracks(g, log(straight(20, 30, 20)));
  const gauge = GAUGE.unknown, half = BAND.unknown / 2;
  for (const x of [25, 30.1, 37.3]) {
    for (const side of [-1, 1]) {
      const band = at(g, x, 30 + side * gauge);
      assert.equal(band[0], CORE, `band core at x ${x}`);
      assert.equal(band[3], 0, 'dry');
      assert.equal(decodeTrack(band[2]).bin, headingBin(0));
      assert.equal(at(g, x, 30 + side * (gauge + half + 0.3))[0], 0, 'outside the band');
    }
    assert.equal(at(g, x, 30)[0], 0, 'between the bands');
    assert.equal(at(g, x, 30 + gauge - half - 0.3)[0], 0, 'inner side');
  }
  assert.equal(at(g, 15, 30 + gauge)[0], 0, 'nothing before the first stamp');
});

test('B says where across the band a texel lies, the same for either driving direction', () => {
  for (const heading of [0, Math.PI]) {
    const g = grid();
    stampNewTracks(g, log(straight(heading ? 40 : 20, 30, 20, 0, heading)));
    const L = g.layout, i = Math.floor((30 - L.minX) / L.cell);
    const qs = [];
    for (let j = 0; j < L.nz; j++) {
      const t = texelAt(g, i, j);
      if (t[0] < 128) continue;
      const zc = L.minZ + (j + 0.5) * L.cell, side = zc > 30 ? 1 : -1;
      const expected = (zc - (30 + side * GAUGE.unknown)) / (BAND.unknown / 2);
      const d = decodeTrack(t[2]);
      assert.ok(Math.abs(d.q - expected) <= ACROSS_RANGE / 14 + 1e-6, `q ${d.q} against ${expected}`);
      qs.push(d.q);
    }
    assert.ok(qs.some((q) => q < -0.3) && qs.some((q) => q > 0.3), 'both sides of a band');
  }
});

test('off a heading bin the offset is still the true one across the band (no sawtooth)', () => {
  const heading = 5 * Math.PI / 180; // 5 degrees: between bin 0 (0) and bin 1 (11.25)
  const g = grid();
  stampNewTracks(g, log(straight(20, 30, 20, 0, heading)));
  const L = g.layout, fx = Math.cos(heading), fz = Math.sin(heading);
  let n = 0;
  for (let j = 0; j < L.nz; j++) for (let i = 0; i < L.nx; i++) {
    const t = texelAt(g, i, j);
    if (t[0] < CORE - 2) continue;
    const wx = L.minX + (i + 0.5) * L.cell - 20, wz = L.minZ + (j + 0.5) * L.cell - 30;
    const v = -wx * fz + wz * fx; // across the true heading, from the stamp line
    const side = v > 0 ? 1 : -1;
    const expected = (v - side * GAUGE.unknown) / (BAND.unknown / 2);
    const d = decodeTrack(t[2]);
    assert.ok(Math.abs(d.q - expected) <= ACROSS_RANGE / 14 + 1e-6, `q ${d.q.toFixed(3)} against ${expected.toFixed(3)}`);
    n++;
  }
  assert.ok(n > 100);
});

test('track codes round-trip and never collide with no-track or churn', () => {
  for (let bin = 0; bin < HEADING_BINS; bin++) {
    for (const q of [-2, -1, -0.4, 0, 0.55, 1, 2]) {
      const c = trackCode(bin, q);
      assert.ok(c > 0 && c < 256 && c !== CHURN_CODE);
      const d = decodeTrack(c);
      assert.equal(d.bin, bin);
      assert.ok(Math.abs(d.q - Math.max(-ACROSS_RANGE, Math.min(ACROSS_RANGE, q))) <= ACROSS_RANGE / 14 + 1e-9);
    }
  }
  assert.equal(decodeTrack(0), null);
  assert.equal(decodeTrack(CHURN_CODE), null);
});

test('in mud the band is wet, and the wetness fades over a metre past the mud', () => {
  const g = grid();
  stampNewTracks(g, log([...straight(20, 30, 10, 1), ...straight(30.5, 30, 10, 0)]));
  const z = 30 + GAUGE.unknown;
  assert.equal(at(g, 25, z)[3], 255);
  // The last wet stamp is at x 30; its band ends at 30.35 and its wetness at 31.35.
  const a1 = at(g, 30.5, z)[3], a2 = at(g, 30.35 + WET_REACH / 2 + 0.05, z)[3], a3 = at(g, 30.35 + WET_REACH + 0.3, z)[3];
  assert.ok(a1 > a2 && a2 > a3, `${a1} > ${a2} > ${a3}`);
  assert.ok(a2 > 40 && a2 < 220);
  assert.equal(a3, 0);
  for (const x of [31, 32, 34]) assert.equal(at(g, x, z)[0], CORE, 'the dry track goes on');
  // Texel centres every 0.25 m across the band: coverage falls from 255 to 0 over one texel at the edge.
  const L = g.layout, i = Math.floor((25 - L.minX) / L.cell);
  for (let j = 0; j < L.nz; j++) {
    const zc = L.minZ + (j + 0.5) * L.cell, v = Math.abs(zc - z) - BAND.unknown / 2;
    if (Math.abs(v) < 0.13) { const val = texelAt(g, i, j)[0]; assert.ok(val > 60 && val < 200, `edge texel ${val}`); }
  }
});

test('heading bins: 16 fixed turns over 180 degrees, either direction alike', () => {
  assert.equal(headingBin(0), 0);
  assert.equal(headingBin(Math.PI), 0);
  assert.equal(headingBin(-Math.PI / 2), headingBin(Math.PI / 2));
  assert.equal(headingBin(Math.PI / 2), HEADING_BINS / 2);
  for (let a = -7; a < 7; a += 0.37) {
    const b = headingBin(a);
    assert.ok(b >= 0 && b < HEADING_BINS);
  }
});

test('band rectangles are clipped to the map and missing it gives null', () => {
  const L = grid().layout;
  const r = bandRect(L, L.minX, L.minZ, 1, 0, 2, 1);
  assert.equal(r.i0, 0);
  assert.equal(r.j0, 0);
  assert.ok(r.i1 >= Math.floor(2 / CELL));
  assert.equal(bandRect(L, L.minX - 50, 30, 1, 0, 2, 1), null);
  const far = bandRect(L, L.minX + L.nx * L.cell + 1, L.minZ + L.nz * L.cell + 1, 0, 1, 3, 3);
  assert.equal(far.i1, L.nx - 1);
  assert.equal(far.j1, L.nz - 1);
});

test('stamps beyond the map edge are clipped, not wrapped', () => {
  const g = grid();
  const L = g.layout;
  stampNewTracks(g, log(straight(L.minX - 5, 30, 10)));
  assert.equal(at(g, L.minX + 2, 30 + GAUGE.unknown)[0], CORE);
  for (let j = 0; j < L.nz; j++) assert.equal(texelAt(g, L.nx - 1, j)[0], 0);
});

test('dirty rectangles: one per tile touched, then clean', () => {
  const g = grid();
  const L = g.layout;
  markDirty(g, WEAR_TILE - 3, 5, WEAR_TILE + 4, 9); // across two tiles
  markDirty(g, WEAR_TILE + 1, 2, WEAR_TILE + 2, 3); // grows the second
  const seen = [];
  const n = takeDirty(g, (x, z, w, h, tile, tx0, tz0) => seen.push({ x, z, w, h, tx0, tz0, len: tile.length }));
  assert.equal(n, 2);
  assert.deepEqual(seen[0], { x: WEAR_TILE - 3, z: 5, w: 3, h: 5, tx0: WEAR_TILE - 3, tz0: 5, len: WEAR_TILE * WEAR_TILE * 4 });
  assert.deepEqual(seen[1], { x: WEAR_TILE, z: 2, w: 5, h: 8, tx0: 0, tz0: 2, len: WEAR_TILE * WEAR_TILE * 4 });
  assert.equal(takeDirty(g, () => assert.fail('clean')), 0);
  assert.ok(L.tilesX >= 2);
});

test('a frame uploads only around the new stamps', () => {
  const g = grid();
  const tracks = log(straight(10, 30, 80));
  tracks.count = 100;
  stampNewTracks(g, tracks);
  takeDirty(g, () => {});
  tracks.count = 104; // two metres more
  assert.equal(stampNewTracks(g, tracks), 4);
  let texels = 0;
  takeDirty(g, (x, z, w, h) => { texels += w * h; });
  assert.ok(texels > 0 && texels < 2 * 30 * 30, `${texels} texels`);
  assert.equal(stampNewTracks(g, tracks), 0, 'nothing new, nothing drawn');
});

test('the same log gives the same bytes in batches of 1, 7, at once and restamped', () => {
  const H = KIND_CODE.heavy;
  const rows = [
    ...straight(20, 20, 15, 0, 0, H), ...straight(35, 20, 6, 1, Math.PI / 2, H),
    ...pivot(35, 26, Math.PI / 2, 1.0, H, 1),
    ...straight(35, 26, 12, 0, Math.PI / 2 + 1.0, KIND_CODE.light),
  ];
  const tracks = log(rows);
  const once = grid();
  stampNewTracks(once, tracks);
  stampCraterNow(once, 28, 20, 3);
  const extra = log([...rows, ...straight(25, 18, 5, 0, 0.3, H)]);
  stampNewTracks(once, extra);
  for (const size of [1, 7]) {
    const g = grid();
    const t = { count: 0, data: extra.data };
    for (let n = 0; n < rows.length; n = Math.min(rows.length, n + size)) { t.count = Math.min(rows.length, n + size); stampNewTracks(g, t); }
    stampCraterNow(g, 28, 20, 3);
    while (t.count < extra.count) { t.count = Math.min(extra.count, t.count + size); stampNewTracks(g, t); }
    assert.deepEqual(bytes(g), bytes(once), `batches of ${size}`);
  }
  const before = bytes(once);
  restampAllTracks(once, extra);
  assert.deepEqual(bytes(once), before, 'restamped');
});

test('turning on the spot tears up a wide patch from its first stamp, centre filled', () => {
  const first = grid();
  stampNewTracks(first, log(pivot(50, 30, 0, 0.2)));
  let churned = 0;
  for (const along of [-2, -1, 0, 1, 2]) {
    const x = 50 + Math.cos(0.2) * along - Math.sin(0.2) * GAUGE.unknown, z = 30 + Math.sin(0.2) * along + Math.cos(0.2) * GAUGE.unknown;
    if (at(first, x, z)[2] === CHURN_CODE) churned++;
  }
  assert.ok(churned >= 3, `the first pivot stamp churns (${churned} of 5)`);
  const g = grid();
  stampNewTracks(g, log(pivot(50, 30, 0, Math.PI)));
  const reach = LENGTH.unknown / 2 - 0.6;
  let torn = 0, n = 0;
  for (let a = 0.2; a < Math.PI; a += 0.2) {
    const x = 50 + Math.cos(a) * reach - Math.sin(a) * GAUGE.unknown, z = 30 + Math.sin(a) * reach + Math.cos(a) * GAUGE.unknown;
    n++;
    if (at(g, x, z)[0] > 0) torn++;
  }
  assert.ok(torn >= n - 3, `${torn} of ${n} points along the turned tracks`);
  assert.ok(at(g, 50 - BAND.unknown / 2 * 1.2, 30 + GAUGE.unknown)[0] > 0, 'wider than a band');
  assert.equal(at(g, 50, 30 + GAUGE.unknown)[2], CHURN_CODE, 'marked as churn (no ribs)');
  let filled = 0;
  for (const [dx, dz] of [[0, 0], [0.3, 0.2], [-0.4, 0.1], [0.2, -0.3]]) if (at(g, 50 + dx, 30 + dz)[0] > 0) filled++;
  assert.ok(filled >= 3, 'the middle is smeared, not a clean hole');
});

test('the track log decides the gauge: light, heavy, or the middle one without a kind', () => {
  for (const [kind, flags] of [['light', KIND_CODE.light], ['heavy', KIND_CODE.heavy], ['unknown', 0]]) {
    const g = grid();
    stampNewTracks(g, log(straight(20, 30, 10, 0, 0, flags)));
    assert.equal(at(g, 25, 30 + GAUGE[kind])[0], trackByte(1, PRESS[kind]), kind);
    assert.equal(at(g, 25, 30 + GAUGE[kind] + BAND[kind] / 2 + 0.3)[0], 0, kind);
  }
});

/** The farthest (metres) any crater of sim radius r writes: longest axis, longest tongue, wobble out. */
function craterReach(r) {
  const wobble = CRATER_WOBBLE.reduce((a, [, w]) => a + w, 0);
  return r * (1 + CRATER_SIZE_JITTER) * Math.sqrt(1 + CRATER_STRETCH) * (CRATER_PROFILE.outer + CRATER_RAYS.reach[1]) / (1 - wobble);
}

test('a crater scorches, wipes the tracks inside it, and later tracks cross it again', () => {
  const g = grid();
  const tracks = log([...straight(10, 30, 40, 1), ...straight(10, 30, 40, 0)]);
  tracks.count = 81;
  stampNewTracks(g, tracks);
  const cz = 30 + GAUGE.unknown, r = 2;
  stampCraterNow(g, 30, cz, r);
  const centre = at(g, 30, cz);
  assert.equal(centre[1], craterShape(30, cz, r).gMax, 'scorched (as deep as this crater goes)');
  assert.ok(centre[1] >= 255 * (1 - CRATER_FLOOR) - 1);
  assert.equal(centre[0], 0, 'track wiped');
  assert.equal(centre[3], 0, 'wet wiped');
  const far = craterReach(r) + 0.5;
  assert.equal(at(g, 30, cz + far)[1], 0, 'no scorch beyond the crater');
  assert.equal(at(g, 30 - far, cz)[0], CORE, 'track kept outside');
  tracks.count = 162; // the second drive, after the crater
  stampNewTracks(g, tracks);
  assert.equal(at(g, 30, cz)[0], CORE, 'new track over the crater');
  assert.equal(at(g, 30, cz)[3], 0, 'the new track is dry');
  const before = bytes(g);
  restampAllTracks(g, tracks);
  assert.deepEqual(bytes(g), before, 'restamped in the same order');
});

test('a crater writes G falling with its distance: the shader reads the profile back', () => {
  const g = grid();
  const r = 2, cx = 50, cz = 30;
  stampCraterNow(g, cx, cz, r);
  const shape = craterShape(cx, cz, r);
  const { core, outer } = CRATER_PROFILE;
  const G = (dx, dz) => at(g, cx + dx, cz + dz)[1];
  // Every texel holds the profile of the shape's distance (capped at its floor).
  let n = 0;
  for (let dx = -6; dx <= 6; dx += 0.37) {
    for (let dz = -6; dz <= 6; dz += 0.41) {
      const L = g.layout, i = Math.floor((cx + dx - L.minX) / CELL), j = Math.floor((cz + dz - L.minZ) / CELL);
      const tx = L.minX + (i + 0.5) * CELL - cx, tz = L.minZ + (j + 0.5) * CELL - cz;
      const d = craterDistance(shape, tx, tz);
      const want = Math.min(shape.gMax, Math.round(255 * Math.min(1, Math.max(0, (outer - d) / (outer - core)))));
      assert.equal(G(tx, tz), want, `at ${tx.toFixed(2)}, ${tz.toFixed(2)}`);
      n++;
    }
  }
  assert.ok(n > 900);
  // Falling outwards along every direction (the relief needs a profile without dents).
  for (let a = 0; a < 6.28; a += 0.1) {
    let prev = -1;
    for (let m = 0; m <= 6; m += 0.05) {
      const d = craterDistance(shape, Math.cos(a) * m, Math.sin(a) * m);
      assert.ok(d > prev, `grows outwards at a=${a.toFixed(1)} ${m.toFixed(2)} m`);
      prev = d;
    }
  }
  // Not a circle: the rim (d = 1) lies at clearly different distances around the crater, and
  // the thrown earth reaches out further along its tongues than between them.
  const rimAt = [], endAt = [];
  for (let a = 0; a < 6.28; a += 0.05) {
    let m = 0;
    while (craterDistance(shape, Math.cos(a) * m, Math.sin(a) * m) < 1) m += 0.01;
    rimAt.push(m);
    while (craterDistance(shape, Math.cos(a) * m, Math.sin(a) * m) < outer) m += 0.01;
    endAt.push(m);
  }
  assert.ok(Math.max(...rimAt) / Math.min(...rimAt) > 1.12, `an irregular outline: ${Math.min(...rimAt).toFixed(2)}..${Math.max(...rimAt).toFixed(2)} m`);
  const apron = endAt.map((e, k) => e - rimAt[k]);
  assert.ok(Math.max(...apron) / Math.min(...apron) > 1.5, `tongues of thrown earth: ${Math.min(...apron).toFixed(2)}..${Math.max(...apron).toFixed(2)} m`);
});

test('every crater has its own shape, the same one each time it is stamped', () => {
  const shapes = [];
  for (let k = 0; k < 40; k++) shapes.push(craterShape(100 + k * 7.31, 50 + (k % 5) * 3.7, 2));
  const radii = shapes.map((s) => s.r);
  assert.ok(Math.min(...radii) >= 2 * (1 - CRATER_SIZE_JITTER) && Math.max(...radii) <= 2 * (1 + CRATER_SIZE_JITTER));
  assert.ok(Math.max(...radii) - Math.min(...radii) > 0.5, `sizes vary: ${Math.min(...radii).toFixed(2)}..${Math.max(...radii).toFixed(2)}`);
  assert.ok(new Set(shapes.map((s) => s.rays.length)).size >= 3, 'tongue counts vary');
  assert.ok(shapes.some((s) => s.gMax < 245) && shapes.some((s) => s.gMax === 255), 'some shallow, some deep');
  assert.deepEqual(craterShape(123.45, 67.8, 2), craterShape(123.45, 67.8, 2), 'deterministic');
  // The same crater from an event and from a snapshot (rounded to 1/1000 m): the same shape.
  assert.deepEqual(craterShape(123.4504, 67.8003, 2).rays, craterShape(123.45, 67.8, 2).rays);
  // On a hash cell's edge (1/8 m): a raw sim value just below it and its wire copy (1/1000 m)
  // on it, both ways and negative too, still give one shape.
  const r3 = (v) => Math.round(v * 1000) / 1000;
  for (const [x, z] of [[123.1249996, 67.6250004], [100.375, 50.8749999], [-20.6250004, -3.1249997], [7.1255, 9.6245]]) {
    assert.deepEqual(craterShape(x, z, 2), { ...craterShape(r3(x), r3(z), 2), x, z }, `one shape at ${x}, ${z}`);
  }
});

test('overlapping craters merge: the nearer centre wins, in either order', () => {
  const a = grid(), b = grid();
  stampCraterNow(a, 40, 30, 2); stampCraterNow(a, 42.6, 31, 1.4);
  stampCraterNow(b, 42.6, 31, 1.4); stampCraterNow(b, 40, 30, 2);
  const ga = [], gb = [];
  for (let x = 34; x < 49; x += CELL) for (let z = 24; z < 37; z += CELL) { ga.push(at(a, x, z)[1]); gb.push(at(b, x, z)[1]); }
  assert.deepEqual(ga, gb, 'order does not matter');
  // Each centre stays a bowl, the ground between them is still crater (the rims run into one).
  assert.ok(at(a, 40, 30)[1] > 200 && at(a, 42.6, 31)[1] > 200);
  assert.ok(at(a, 41.3, 30.5)[1] > 100, 'no plain ground between two overlapping bowls');
});

test('no half-wiped track lies under a drawn crater: the wipe covers the shader\'s cover', () => {
  // The shader's cover at the drawn distance d with the lump jitter at its worst (towards the centre).
  const smooth = (a, b, t) => { const s = Math.min(1, Math.max(0, (t - a) / (b - a))); return s * s * (3 - 2 * s); };
  const worstCover = (d) => 1 - smooth(CRATER_COVER[0], CRATER_COVER[1], d - CRATER_COVER_JITTER);
  assert.ok(worstCover(CRATER_WIPE[0]) <= 0.12, `the wipe starts where the cover is about gone: ${worstCover(CRATER_WIPE[0]).toFixed(3)}`);
  assert.ok(CRATER_WIPE[1] <= CRATER_PROFILE.outer, 'the wipe ends inside the written profile');
  // A wide wet band of tracks with craters on it: every texel a crater still covers by more
  // than 12 % (read back from G as the shader does) has no track and no wetness left.
  const g = grid();
  const rows = [];
  for (const dz of [-1.2, 0, 1.2, 2.4]) rows.push(...straight(5, 28 + dz, 60, 1));
  stampNewTracks(g, log(rows));
  for (const [x, r] of [[20, 1.3], [40, 1.9]]) stampCraterNow(g, x, 30, r);
  const { core, outer } = CRATER_PROFILE;
  let checked = 0;
  for (let x = 10; x <= 52; x += CELL) {
    for (let z = 22; z <= 38; z += CELL) {
      const t = at(g, x, z);
      if (t[1] === 0) continue;
      const d = outer - (t[1] / 255) * (outer - core);
      if (worstCover(d) <= 0.12) continue;
      checked++;
      assert.equal(t[0], 0, `track wiped at d=${d.toFixed(2)}`);
      assert.equal(t[3], 0, `wetness wiped at d=${d.toFixed(2)}`);
    }
  }
  assert.ok(checked > 300, `texels checked: ${checked}`);
  assert.ok(at(g, 30, 30)[0] > 0, 'the tracks come back between the craters');
});

test('clearWear empties the map for a new match and marks only the written tiles', () => {
  const g = grid();
  const tracks = log(straight(20, 30, 20));
  stampNewTracks(g, tracks);
  stampCraterNow(g, 30, 30, 3);
  takeDirty(g, () => {});
  const written = g.tiles.filter(Boolean).length;
  clearWear(g);
  assert.equal(g.stamped, 0);
  assert.equal(g.craters.length, 0);
  assert.deepEqual(at(g, 30, 30), [0, 0, 0, 0]);
  let rects = 0;
  takeDirty(g, (x, z, w, h) => { rects++; assert.equal(w, WEAR_TILE); assert.equal(h, WEAR_TILE); });
  assert.equal(rects, written, 'each written tile goes up once, nothing else');
  // A new match's log starts at 0 and is drawn again from its first stamp.
  const fresh = log(straight(20, 30, 4));
  assert.ok(stampNewTracks(g, fresh) > 0);
  assert.equal(at(g, 22, 30 + GAUGE.unknown)[0], CORE);
});

test('tiles are allocated only where something was written', () => {
  const g = grid();
  assert.equal(wearBytes(g), 0);
  stampNewTracks(g, log(straight(20, 30, 4)));
  assert.ok(wearBytes(g) > 0);
  assert.ok(wearBytes(g) <= 4 * WEAR_TILE * WEAR_TILE * 4);
});

test('KIND_NAMES covers drive.js KIND_CODE', () => {
  for (const [kind, code] of Object.entries(KIND_CODE)) {
    assert.equal(KIND_NAMES[code], kind);
    if (KINDS[kind]?.air) continue; // a helicopter (issue #265) is stepped by sim/air.js and leaves no track stamps
    for (const t of [GAUGE, BAND, LENGTH, PRESS]) assert.ok(t[kind] > 0, `${kind} has a gauge, band, length and press`);
  }
});

// ---- Soot
const sootBytes = (g) => Buffer.from(g.soot.data).toString('hex');

test('stampSootNow darkens texels within 1.3 r of the centre and nothing beyond', () => {
  const g = grid();
  stampSootNow(g, 50, 30, 4);
  assert.equal(g.soots.length, 1);
  assert.equal(g.sootDirty, true);
  const L = g.layout, S = g.soot;
  let inside = 0;
  for (let j = 0; j < S.nz; j++) {
    for (let i = 0; i < S.nx; i++) {
      const d = Math.hypot(L.minX + (i + 0.5) * SOOT_CELL - 50, L.minZ + (j + 0.5) * SOOT_CELL - 30);
      if (d > 1.3 * 4) assert.equal(S.data[j * S.nx + i], 0, `texel ${i},${j} beyond 1.3 r`);
      else if (S.data[j * S.nx + i] > 0) inside++;
    }
  }
  assert.ok(inside > 20);
  assert.ok(sootAt(g, 50, 30) >= 250, 'black in the middle');
  assert.equal(sootAt(g, 50 + 1.4 * 4 + 1, 30), 0);
});

test('the same (x, z, r) gives identical soot bytes; two different positions differ in outline', () => {
  const a = grid(), b = grid(), c = grid(), d = grid();
  stampSootNow(a, 40, 20, 5);
  stampSootNow(b, 40, 20, 5);
  assert.equal(sootBytes(a), sootBytes(b));
  stampSootNow(c, 40, 20, 5);
  stampSootNow(d, 60, 20, 5);
  const shape = (g, cx) => { const out = []; for (let k = 0; k < 24; k++) { const an = (k / 24) * 2 * Math.PI; out.push(Math.round(sootAt(g, cx + 6 * Math.cos(an), 20 + 6 * Math.sin(an)))); } return out.join(); };
  assert.notEqual(shape(c, 40), shape(d, 60));
});

test('restampAllTracks and a later crater leave the soot in place', () => {
  const g = grid();
  stampSootNow(g, 50, 30, 4);
  const before = sootBytes(g);
  const rows = straight(10, 10, 20);
  stampNewTracks(g, log(rows));
  stampCraterNow(g, 55, 32, 2);
  restampAllTracks(g, log(rows));
  assert.equal(g.sootDirty, true);
  assert.equal(sootBytes(g), before);
});

test('clearWear empties soot', () => {
  const g = grid();
  stampSootNow(g, 50, 30, 4);
  clearWear(g);
  assert.equal(g.soots.length, 0);
  assert.equal(sootAt(g, 50, 30), 0);
  assert.equal(g.sootDirty, true);
});

test('two soot marks overlapping keep the maximum', () => {
  const a = grid(), b = grid();
  stampSootNow(a, 50, 30, 6);
  stampSootNow(b, 50, 30, 6);
  stampSootNow(b, 52, 30, 3); // inside the first: never lightens it
  for (let k = 0; k < a.soot.data.length; k++) assert.ok(b.soot.data[k] >= a.soot.data[k]);
  const before = sootAt(a, 50, 30);
  assert.ok(sootAt(b, 50, 30) >= before);
});

test('a buggy stamp decodes to two narrow tyre lines, lighter in mud', () => {
  assert.equal(KIND_NAMES[KIND_CODE.buggy], 'buggy');
  const g = grid();
  stampNewTracks(g, log(straight(20, 30, 10, 1, 0, KIND_CODE.buggy)));
  const zl = 30 + GAUGE.buggy, zm = 30;
  assert.ok(at(g, 25, zl)[0] >= 100, 'a line under the tyre');
  assert.equal(at(g, 25, zm)[0], 0, 'untouched between the tyres');
  assert.equal(at(g, 25, zl + BAND.buggy)[0], 0, 'a narrow line');
  assert.ok(at(g, 25, zl)[3] < 160 && at(g, 25, zl)[3] > 0, 'less wet than a tank band (255)');
});

test('width and depth follow the unit (#352): the heavy tracked kinds most, the tyres less, the Hare least', () => {
  const wheeled = Object.keys(KINDS).filter((k) => KINDS[k].buyAt === 'extWheeled'), tracked = Object.keys(KINDS).filter((k) => KINDS[k].buyAt === 'extTracked');
  for (const t of [PRESS, BAND]) {
    const least = Math.min(...['howitzer', 'breaker', 'heavy'].map((k) => t[k]));
    for (const k of [...wheeled, 'lynx', 'atgm']) assert.ok(t[k] <= 0.7 * least, `${k} well below the heavy kinds`);
    for (const w of wheeled) for (const k of tracked) assert.ok(t[w] < t[k], `${w} below ${k}`);
    for (const k of [...wheeled, ...tracked]) assert.ok(k === 'buggy' || t.buggy < t[k], `the Hare below ${k}`);
  }
});

test('a light unit crossing a heavy rut leaves it as deep, and its tread as it was', () => {
  const g = grid(), x = 25, z = 30 + GAUGE.howitzer;
  stampNewTracks(g, log(straight(20, 30, 10, 0, 0, KIND_CODE.howitzer)));
  const before = at(g, x, z);
  assert.equal(before[0], trackByte(1, PRESS.howitzer));
  g.stamped = 0; // a second log on the same map
  stampNewTracks(g, log(straight(20, z - GAUGE.buggy, 10, 0, 0, KIND_CODE.buggy)));
  assert.deepEqual(at(g, x, z), before);
});
