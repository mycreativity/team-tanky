import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  WEAR_TILE, WEAR_MARGIN, HEADING_BINS, GAUGE, BAND, LENGTH, KIND_CODE, CHURN_CODE,
  landBounds, wearLayout, createWearGrid, texelAt, markDirty, takeDirty, bandRect, headingCode,
  isPivotStamp, stampNewTracks, stampCraterNow, restampAllTracks, kindNear, wearBytes,
} from '../src/render/wear_stamp.js';
import { TRACK_SPACING } from '../src/sim/drive.js';

const CELL = 0.25;

/** A map over 0..100 x 0..60 m (plus the margin) at 0.25 m. */
function grid() {
  return createWearGrid(wearLayout({ minX: 0, minZ: 0, maxX: 100, maxZ: 60 }, CELL));
}

/** A track log from [x, z, heading, wet] rows. */
function log(rows) {
  const data = new Float32Array(Math.max(4, rows.length * 4));
  rows.forEach((r, k) => data.set(r, k * 4));
  return { count: rows.length, data };
}

/** Stamps of a tank driving from (x0, z) along +x for `metres`, every TRACK_SPACING. */
function straight(x0, z, metres, wet = 0, heading = 0) {
  const rows = [];
  for (let s = 0; s <= metres; s += TRACK_SPACING) rows.push([x0 + Math.cos(heading) * s, z + Math.sin(heading) * s, heading, wet]);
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

test('the layout covers the land plus the margin in whole tiles', () => {
  const L = wearLayout({ minX: 10, minZ: 20, maxX: 110, maxZ: 70 }, CELL);
  assert.equal(L.minX, 10 - WEAR_MARGIN);
  assert.equal(L.minZ, 20 - WEAR_MARGIN);
  assert.equal(L.nx % WEAR_TILE, 0);
  assert.equal(L.nz % WEAR_TILE, 0);
  assert.ok(L.nx * L.cell >= 100 + 2 * WEAR_MARGIN && (L.nx - WEAR_TILE) * L.cell < 100 + 2 * WEAR_MARGIN);
  assert.ok(L.nz * L.cell >= 50 + 2 * WEAR_MARGIN && (L.nz - WEAR_TILE) * L.cell < 50 + 2 * WEAR_MARGIN);
});

test('the layout coarsens its cell when the texture would be too large', () => {
  const big = { minX: 0, minZ: 0, maxX: 1020, maxZ: 400 };
  assert.ok(wearLayout(big, CELL).nx > 4096);
  const L = wearLayout(big, CELL, 4096);
  assert.ok(L.nx <= 4096 && L.nz <= 4096);
  assert.ok(L.cell > CELL);
  assert.ok(L.nx * L.cell >= 1020 + 2 * WEAR_MARGIN);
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
      assert.equal(band[0], 255, `band core at x ${x}`);
      assert.equal(band[3], 0, 'dry');
      assert.equal(band[2], headingCode(0));
      assert.equal(at(g, x, 30 + side * (gauge + half + 0.3))[0], 0, 'outside the band');
    }
    assert.equal(at(g, x, 30)[0], 0, 'between the bands');
    assert.equal(at(g, x, 30 + gauge - half - 0.3)[0], 0, 'inner side');
  }
  assert.equal(at(g, 15, 30 + gauge)[0], 0, 'nothing before the first stamp');
});

test('in mud the band is wet; its edge is half covered', () => {
  const g = grid();
  stampNewTracks(g, log(straight(20, 30, 10, 1)));
  const b = at(g, 25, 30 + GAUGE.unknown);
  assert.equal(b[3], 255);
  // Texel centres every 0.25 m across the band: coverage falls from 255 to 0 over one texel at the edge.
  const L = g.layout, i = Math.floor((25 - L.minX) / L.cell);
  const values = [];
  for (let j = 0; j < L.nz; j++) {
    const zc = L.minZ + (j + 0.5) * L.cell, v = Math.abs(zc - 30 - GAUGE.unknown) - BAND.unknown / 2;
    if (Math.abs(v) < 0.13) values.push(texelAt(g, i, j)[0]);
  }
  for (const v of values) assert.ok(v > 60 && v < 200, `edge texel ${v}`);
});

test('heading code: 32 fixed turns over 180 degrees, either direction alike', () => {
  assert.equal(headingCode(0), 1);
  assert.equal(headingCode(Math.PI), 1);
  assert.equal(headingCode(-Math.PI / 2), headingCode(Math.PI / 2));
  assert.equal(headingCode(Math.PI / 2), HEADING_BINS / 2 + 1);
  for (let a = -7; a < 7; a += 0.37) {
    const c = headingCode(a);
    assert.ok(c >= 1 && c <= HEADING_BINS);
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
  assert.equal(at(g, L.minX + 2, 30 + GAUGE.unknown)[0], 255);
  // Nothing on the far side of the map from wrapping.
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
  const rows = straight(10, 30, 80);
  const tracks = log(rows);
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
  const rows = [
    ...straight(20, 20, 15, 0), ...straight(35, 20, 6, 1, Math.PI / 2),
    ...[0.2, 0.4, 0.6, 0.8, 1.0].map((a) => [35, 26, Math.PI / 2 + a, 1]), // turning on the spot
    ...straight(35, 26, 12, 0, Math.PI / 2 + 1.0),
  ];
  const tracks = log(rows);
  const tanks = [{ hp: 100, kind: 'heavy', x: 35, z: 26 }];
  const once = grid();
  stampNewTracks(once, tracks, tanks);
  stampCraterNow(once, 28, 20, 3);
  const extra = log([...rows, ...straight(25, 18, 5, 0, 0.3)]);
  stampNewTracks(once, extra, tanks);
  for (const size of [1, 7]) {
    const g = grid();
    const t = { count: 0, data: extra.data };
    for (let n = 0; n < rows.length; n = Math.min(rows.length, n + size)) { t.count = Math.min(rows.length, n + size); stampNewTracks(g, t, tanks); }
    stampCraterNow(g, 28, 20, 3);
    while (t.count < extra.count) { t.count = Math.min(extra.count, t.count + size); stampNewTracks(g, t, tanks); }
    assert.deepEqual(bytes(g), bytes(once), `batches of ${size}`);
  }
  const before = bytes(once);
  restampAllTracks(once, extra);
  assert.deepEqual(bytes(once), before, 'restamped');
});

test('turning on the spot tears up a wider, longer ring than driving', () => {
  const spin = [];
  for (let a = 0; a < Math.PI; a += 0.2) spin.push([50, 30, a, 0]);
  assert.equal(isPivotStamp(log(spin).data, 0), false);
  assert.equal(isPivotStamp(log(spin).data, 1), true);
  const drive = log(straight(20, 30, 10));
  for (let k = 0; k < drive.count; k++) assert.equal(isPivotStamp(drive.data, k), false);
  const g = grid();
  stampNewTracks(g, log(spin));
  // Along the track at its full half length the ground is torn; a driving stamp reaches 0.35 m.
  const reach = LENGTH.unknown / 2 - 0.4;
  let torn = 0;
  for (let a = 0.2; a < Math.PI; a += 0.2) {
    const x = 50 + Math.cos(a) * reach - Math.sin(a) * GAUGE.unknown, z = 30 + Math.sin(a) * reach + Math.cos(a) * GAUGE.unknown;
    if (at(g, x, z)[0] > 0) torn++;
  }
  assert.ok(torn >= 12, `${torn} of 15 points along the turned tracks`);
  // Wider than a band: a point 1.2 band half-widths off the band centre is covered at the spot.
  assert.ok(at(g, 50 - BAND.unknown / 2 * 1.2, 30 + GAUGE.unknown)[0] > 0);
  // Marked as churned (no ribs), unlike a driving stamp.
  assert.equal(at(g, 50, 30 + GAUGE.unknown)[2], CHURN_CODE);
});

test('each tank kind has its own gauge', () => {
  assert.equal(kindNear([{ hp: 100, kind: 'light', x: 0, z: 0 }, { hp: 100, kind: 'heavy', x: 6, z: 0 }], 4.5, 0), KIND_CODE.heavy);
  assert.equal(kindNear([{ hp: 0, kind: 'heavy', x: 1, z: 0 }, { hp: 50, kind: 'light', x: 2.5, z: 0 }], 0, 0), KIND_CODE.light);
  assert.equal(kindNear([{ hp: 100, kind: 'light', x: 10, z: 0 }], 0, 0), KIND_CODE.unknown);
  assert.equal(kindNear(null, 0, 0), KIND_CODE.unknown);
  for (const kind of ['light', 'heavy']) {
    const g = grid();
    stampNewTracks(g, log(straight(20, 30, 10)), [{ hp: 100, kind, x: 25, z: 30 }]);
    assert.equal(at(g, 25, 30 + GAUGE[kind])[0], 255, kind);
    assert.equal(at(g, 25, 30 + GAUGE[kind] + BAND[kind] / 2 + 0.2)[0], 0, kind);
  }
});

test('a crater scorches, wipes the tracks inside it, and later tracks cross it again', () => {
  const g = grid();
  const tracks = log([...straight(20, 30, 20, 1), ...straight(20, 30, 20, 0)]);
  tracks.count = 41;
  stampNewTracks(g, tracks);
  stampCraterNow(g, 30, 30 + GAUGE.unknown, 4);
  const centre = at(g, 30, 30 + GAUGE.unknown);
  assert.equal(centre[1], 255, 'scorched');
  assert.equal(centre[0], 0, 'track wiped');
  assert.equal(centre[3], 0, 'wet wiped');
  assert.equal(at(g, 30, 30 + GAUGE.unknown + 6)[1], 0, 'no scorch beyond the crater');
  assert.equal(at(g, 22, 30 + GAUGE.unknown)[0], 255, 'track kept outside');
  tracks.count = 82; // the second drive, after the crater
  stampNewTracks(g, tracks);
  assert.equal(at(g, 30, 30 + GAUGE.unknown)[0], 255, 'new track over the crater');
  assert.equal(at(g, 30, 30 + GAUGE.unknown)[3], 0, 'the new track is dry');
  const before = bytes(g);
  restampAllTracks(g, tracks);
  assert.deepEqual(bytes(g), before, 'restamped in the same order');
});

test('tiles are allocated only where something was written', () => {
  const g = grid();
  assert.equal(wearBytes(g), 0);
  stampNewTracks(g, log(straight(20, 30, 4)));
  assert.ok(wearBytes(g) > 0);
  assert.ok(wearBytes(g) <= 4 * WEAR_TILE * WEAR_TILE * 4);
});
