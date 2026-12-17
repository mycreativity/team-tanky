// CPU-side maps for the sea (water_view.js), without Three.js so Node tests can check them.
//
// - makeWaveNormals: the sea's fine, directional wave pattern (target S4) as a tiling normal
//   map, made at load from a seeded sum of sine waves whose wave numbers are whole cycles per
//   tile (so the tile repeats without a seam). Most of the waves run along z, so their crests
//   lie along x: on screen the streaks are long and nearly horizontal, as on the board.
//   RGBA: R, G = the normal's x and z (0.5 + n / 2), B = its y, A = the height (0..255,
//   for crest highlights).
// - smoothShore: the level's shore map (shore.png R, 0.5 m steps on a 1 m grid) as metres,
//   softened by two binomial blurs, so the foam bands that follow its contours do not show
//   the 0.5 m quantisation as kinks.
// - inlandWaterRects: on a level with a `field` (no sea) the few rectangles that hold water, so the surface is drawn there only (#228).
// - buildSeaBlocks / rectHasSea: which 16 m blocks of the level hold sea, so the page knows
//   whether the animated sea is on screen at all (main.js keeps drawing frames only then).

import { mulberry32 } from '../sim/rng.js';

export const WAVE_SIZE = 256; // texels along each side of the wave tile
export const SHORE_BLOCK = 16; // metres per block of buildSeaBlocks

/**
 * A tiling normal map of directional waves: RGBA Uint8Array of size * size texels.
 * @param {number} size texels along each side
 * @param {number} seed
 * @param {{waves?: number, kMin?: number, kMax?: number, spread?: number, slope?: number}} [opts]
 *   waves: number of sine waves; kMin..kMax: their cycles per tile; spread: the largest angle
 *   (radians) of a wave's direction from +z; slope: RMS slope of the surface
 */
export function makeWaveNormals(size = WAVE_SIZE, seed = 1, opts = {}) {
  const { waves = 48, kMin = 3, kMax = 15, spread = 0.45, slope = 0.22 } = opts;
  const rnd = mulberry32(seed);
  const comps = [];
  const seen = new Set();
  for (let tries = 0; comps.length < waves && tries < waves * 50; tries++) {
    const k = kMin + (kMax - kMin) * rnd() ** 1.3; // more long waves than short ones
    const a = (rnd() * 2 - 1) * spread;
    const m = Math.round(k * Math.sin(a)), n = Math.round(k * Math.cos(a));
    if (m === 0 && n === 0) continue;
    const key = `${m},${n}`;
    if (seen.has(key)) continue;
    seen.add(key);
    comps.push({ m, n, amp: Math.hypot(m, n) ** -1.5, phase: rnd() * Math.PI * 2 });
  }
  const height = new Float32Array(size * size);
  const dx = new Float32Array(size * size), dz = new Float32Array(size * size);
  const w = (2 * Math.PI) / size;
  for (const c of comps) {
    // sin and cos along each axis separately, then combined, so the inner loop is cheap.
    const sx = new Float32Array(size), cx = new Float32Array(size);
    const sz = new Float32Array(size), cz = new Float32Array(size);
    for (let i = 0; i < size; i++) {
      sx[i] = Math.sin(w * c.m * i + c.phase); cx[i] = Math.cos(w * c.m * i + c.phase);
      sz[i] = Math.sin(w * c.n * i); cz[i] = Math.cos(w * c.n * i);
    }
    for (let j = 0; j < size; j++) {
      for (let i = 0; i < size; i++) {
        const s = sx[i] * cz[j] + cx[i] * sz[j]; // sin(a + b)
        const co = cx[i] * cz[j] - sx[i] * sz[j]; // cos(a + b)
        const o = j * size + i;
        height[o] += c.amp * s;
        dx[o] += c.amp * c.m * co;
        dz[o] += c.amp * c.n * co;
      }
    }
  }
  let ss = 0, hmin = Infinity, hmax = -Infinity;
  for (let o = 0; o < height.length; o++) {
    ss += dx[o] * dx[o] + dz[o] * dz[o];
    if (height[o] < hmin) hmin = height[o];
    if (height[o] > hmax) hmax = height[o];
  }
  const scale = slope / Math.sqrt(ss / height.length || 1);
  const out = new Uint8Array(size * size * 4);
  const byte = (v) => Math.max(0, Math.min(255, Math.round((v * 0.5 + 0.5) * 255)));
  for (let o = 0; o < height.length; o++) {
    const gx = dx[o] * scale, gz = dz[o] * scale;
    const l = Math.hypot(gx, 1, gz);
    out[o * 4] = byte(-gx / l);
    out[o * 4 + 1] = byte(-gz / l);
    out[o * 4 + 2] = byte(1 / l);
    out[o * 4 + 3] = Math.round(((height[o] - hmin) / (hmax - hmin || 1)) * 255);
  }
  return out;
}

/**
 * The shore map as signed metres to the waterline (positive on land), softened by two
 * binomial (1 2 1) blurs in x and z. Returns {cell, nx, nz, data: Float32Array}.
 * @param {{cell: number, nx: number, nz: number, data: Uint8Array}} shore level.shore
 * @param {number} unit metres per step of the map (0.5)
 */
export function smoothShore(shore, unit = 0.5) {
  const { nx, nz } = shore;
  let a = new Float32Array(nx * nz);
  for (let i = 0; i < a.length; i++) a[i] = (shore.data[i] - 128) * unit;
  let b = new Float32Array(nx * nz);
  for (let pass = 0; pass < 2; pass++) {
    for (let j = 0; j < nz; j++) {
      for (let i = 0; i < nx; i++) {
        const l = a[j * nx + Math.max(i - 1, 0)], r = a[j * nx + Math.min(i + 1, nx - 1)];
        b[j * nx + i] = 0.25 * l + 0.5 * a[j * nx + i] + 0.25 * r;
      }
    }
    for (let j = 0; j < nz; j++) {
      const up = Math.max(j - 1, 0), dn = Math.min(j + 1, nz - 1);
      for (let i = 0; i < nx; i++) a[j * nx + i] = 0.25 * b[up * nx + i] + 0.5 * b[j * nx + i] + 0.25 * b[dn * nx + i];
    }
  }
  b = null;
  return { cell: shore.cell, nx, nz, data: a };
}

/**
 * Which SHORE_BLOCK-metre blocks of the level hold sea (shore map below the waterline).
 * Returns {minX, minZ, maxX, maxZ, block, bx, bz, data: Uint8Array (1 = sea in the block), outside: sea beside the level
 * (not on one with a `field`)}.
 */
export function buildSeaBlocks(level, block = SHORE_BLOCK) {
  const s = level.shore;
  const bx = Math.max(1, Math.ceil(level.width / block)), bz = Math.max(1, Math.ceil(level.depth / block));
  const data = new Uint8Array(bx * bz);
  for (let j = 0; j < s.nz; j++) {
    for (let i = 0; i < s.nx; i++) {
      if (s.data[j * s.nx + i] >= 128) continue;
      const x = i * s.cell, z = j * s.cell;
      // A texel on a block's border marks both blocks, so a coast on the border is never missed.
      for (const ox of [-1, 0, 1]) {
        for (const oz of [-1, 0, 1]) {
          const ix = Math.floor((x + ox * s.cell) / block), iz = Math.floor((z + oz * s.cell) / block);
          if (ix >= 0 && iz >= 0 && ix < bx && iz < bz) data[iz * bx + ix] = 1;
        }
      }
    }
  }
  return { minX: level.minX, minZ: level.minZ, maxX: level.minX + level.width, maxZ: level.minZ + level.depth, block, bx, bz, data, outside: !level.field };
}

/**
 * True when the world rectangle {minX, minZ, maxX, maxZ} shows any sea: it reaches outside
 * the level (all sea there, unless blocks.outside is false) or covers a block with sea.
 */
export function rectHasSea(blocks, rect) {
  if (!(rect.minX <= rect.maxX && rect.minZ <= rect.maxZ)) return true; // not a rectangle: assume yes
  if (blocks.outside !== false && (rect.minX < blocks.minX || rect.minZ < blocks.minZ || rect.maxX > blocks.maxX || rect.maxZ > blocks.maxZ)) return true;
  const i0 = Math.max(0, Math.floor((rect.minX - blocks.minX) / blocks.block));
  const i1 = Math.min(blocks.bx - 1, Math.floor((rect.maxX - blocks.minX) / blocks.block));
  const j0 = Math.max(0, Math.floor((rect.minZ - blocks.minZ) / blocks.block));
  const j1 = Math.min(blocks.bz - 1, Math.floor((rect.maxZ - blocks.minZ) / blocks.block));
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (blocks.data[j * blocks.bx + i]) return true;
  return false;
}

/**
 * The rectangles that hold standing water on a level with a `field` (no sea round it): every `block`-metre block of the level whose
 * height grid has a node under `surfaceY` is water, grown by `margin` blocks so the waterline's see-through edge is inside, then
 * merged into as few rectangles as a row-by-row, then column-wise merge finds. [{minX, minZ, maxX, maxZ}] in world metres,
 * clipped to the level.
 */
export function inlandWaterRects(level, surfaceY = 0, block = 8, margin = 1) {
  const { nx, nz, cell, data } = level.height;
  const bx = Math.max(1, Math.ceil(level.width / block)), bz = Math.max(1, Math.ceil(level.depth / block));
  const wet = new Uint8Array(bx * bz);
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      if (data[j * nx + i] >= surfaceY + 0.02) continue;
      const ix = Math.min(bx - 1, Math.floor((i * cell) / block)), iz = Math.min(bz - 1, Math.floor((j * cell) / block));
      for (let dz = -margin; dz <= margin; dz++) {
        for (let dx = -margin; dx <= margin; dx++) {
          const x = ix + dx, z = iz + dz;
          if (x >= 0 && z >= 0 && x < bx && z < bz) wet[z * bx + x] = 1;
        }
      }
    }
  }
  const rects = [];
  const used = new Uint8Array(bx * bz);
  for (let z = 0; z < bz; z++) {
    for (let x = 0; x < bx; x++) {
      if (!wet[z * bx + x] || used[z * bx + x]) continue;
      let x1 = x;
      while (x1 + 1 < bx && wet[z * bx + x1 + 1] && !used[z * bx + x1 + 1]) x1++;
      let z1 = z;
      grow: while (z1 + 1 < bz) {
        for (let k = x; k <= x1; k++) if (!wet[(z1 + 1) * bx + k] || used[(z1 + 1) * bx + k]) break grow;
        z1++;
      }
      for (let j = z; j <= z1; j++) for (let k = x; k <= x1; k++) used[j * bx + k] = 1;
      rects.push({ minX: level.minX + x * block, minZ: level.minZ + z * block, maxX: Math.min(level.minX + (x1 + 1) * block, level.minX + level.width), maxZ: Math.min(level.minZ + (z1 + 1) * block, level.minZ + level.depth) });
    }
  }
  return rects;
}
