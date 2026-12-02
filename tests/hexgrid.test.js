import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  HEX_FLAT, hexSize, worldToHex, hexCenter, hexId, hexShares, classifyShare, navMask,
  SHARE_BLOCKED,
} from '../src/world/hexgrid.js';

const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);

// A synthetic 2 m nav grid: nx x nz cells from (minX, minZ), speed 5 everywhere unless set.
function navOf(nx, nz, { minX = 0, minZ = 0, blocked = [], mud = [] } = {}) {
  const nav = { minX, minZ, cell: 2, nx, nz, speed: new Float32Array(nx * nz).fill(5), mud: new Uint8Array(nx * nz), region: new Int32Array(nx * nz) };
  for (const [ix, iz] of blocked) nav.speed[iz * nx + ix] = 0;
  for (const [ix, iz, w] of mud) nav.mud[iz * nx + ix] = w;
  return nav;
}

test('a hex is HEX_FLAT metres across the flats', () => {
  assert.equal(HEX_FLAT, 10);
  const s = hexSize(10);
  // pointy-top: neighbours of (0,0) lie one flat width away
  const a = hexCenter(0, 0, 10), e = hexCenter(1, 0, 10);
  near(Math.hypot(e.x - a.x, e.z - a.z), 10);
  near(s, 10 / Math.sqrt(3));
});

test('hexCenter and worldToHex round-trip, and the centre of every hex maps to itself', () => {
  for (let q = -6; q <= 6; q++) for (let r = -6; r <= 6; r++) {
    const c = hexCenter(q, r, 10);
    assert.deepEqual(worldToHex(c.x, c.z, 10), { q, r });
  }
});

test('points inside a hex map to it, points past its edge to the neighbour', () => {
  const c = hexCenter(2, -1, 10);
  // 4.9 m towards a flat (east) is still inside; 5.1 m is the east neighbour
  assert.deepEqual(worldToHex(c.x + 4.9, c.z, 10), { q: 2, r: -1 });
  assert.deepEqual(worldToHex(c.x + 5.1, c.z, 10), { q: 3, r: -1 });
  // towards a corner (north/south for pointy-top) the hex reaches 5.77 m
  assert.deepEqual(worldToHex(c.x, c.z + 5.5, 10), { q: 2, r: -1 });
  assert.deepEqual(worldToHex(c.x, c.z + 6.2, 10).r, 0);
});

test('six neighbours at one flat distance, and ids are unique', () => {
  const ids = new Set();
  for (let q = -3; q <= 3; q++) for (let r = -3; r <= 3; r++) ids.add(hexId(q, r));
  assert.equal(ids.size, 49);
  const c = hexCenter(0, 0, 10);
  for (const [q, r] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, -1], [-1, 1]]) {
    const n = hexCenter(q, r, 10);
    near(Math.hypot(n.x - c.x, n.z - c.z), 10);
  }
});

test('hexShares: all open gives share 0 for every hex that has cells', () => {
  const s = hexShares(navOf(30, 30), 10);
  let seen = 0;
  for (let i = 0; i < s.count.length; i++) if (s.count[i]) { seen++; assert.equal(s.blocked[i], 0); }
  assert.ok(seen > 10);
});

test('hexShares: blocked share is blocked cells over cells of that hex', () => {
  // Fill the whole hex (0,0) with blocked cells: every cell whose centre falls in it.
  const nav = navOf(40, 40, { minX: -40, minZ: -40 });
  const inHex = [];
  for (let iz = 0; iz < 40; iz++) for (let ix = 0; ix < 40; ix++) {
    const h = worldToHex(nav.minX + ix * 2, nav.minZ + iz * 2, 10);
    if (h.q === 0 && h.r === 0) inHex.push([ix, iz]);
  }
  assert.ok(inHex.length >= 15 && inHex.length <= 28, `cells in a hex: ${inHex.length}`);
  const half = inHex.slice(0, Math.floor(inHex.length / 2));
  const s = hexShares(navOf(40, 40, { minX: -40, minZ: -40, blocked: half }), 10);
  near(s.share(0, 0), half.length / inHex.length, 1e-6);
  assert.equal(s.cells(0, 0), inHex.length);
  const full = hexShares(navOf(40, 40, { minX: -40, minZ: -40, blocked: inHex }), 10);
  assert.equal(full.share(0, 0), 1);
  // the neighbour is untouched
  assert.equal(full.share(1, 0), 0);
});

test('hexShares: a hex with no cells has no data (NaN), and the table covers the grid', () => {
  const s = hexShares(navOf(10, 10), 10); // 20 m square at the origin
  assert.ok(Number.isNaN(s.share(50, 50)));
  assert.ok(Number.isNaN(s.share(-9, -9)));
  assert.ok(s.nq > 0 && s.nr > 0);
  assert.equal(s.count.length, s.nq * s.nr);
});

test('classifyShare: open only when nothing is blocked, red when mostly', () => {
  assert.equal(classifyShare(0), 'open');
  assert.equal(classifyShare(0.04), 'partial');
  assert.equal(classifyShare(SHARE_BLOCKED - 0.01), 'partial');
  assert.equal(classifyShare(SHARE_BLOCKED), 'blocked');
  assert.equal(classifyShare(1), 'blocked');
  assert.equal(classifyShare(NaN), 'none');
});

test('navMask: red = blocked, green = mud weight (not for blocked cells), one RGBA texel per cell', () => {
  const nav = navOf(4, 3, { blocked: [[1, 0]], mud: [[2, 1, 200], [1, 0, 90]] });
  const m = navMask(nav);
  assert.equal(m.length, 4 * 3 * 4);
  assert.equal(m[(0 * 4 + 1) * 4], 255); // blocked
  assert.equal(m[(0 * 4 + 1) * 4 + 1], 0); // mud ignored under a block
  assert.equal(m[(1 * 4 + 2) * 4], 0);
  assert.equal(m[(1 * 4 + 2) * 4 + 1], 200);
  assert.equal(m[(2 * 4 + 3) * 4], 0);
});

test('hexgrid.js stays free of Three.js and the DOM', async () => {
  const { readFile } = await import('node:fs/promises');
  const src = await readFile(new URL('../src/world/hexgrid.js', import.meta.url), 'utf8');
  assert.ok(!/from\s+['"]three|window\.|document\./.test(src));
});
