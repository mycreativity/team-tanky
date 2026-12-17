// The geometry of the strips (#228): at the coarse clipmap (terrain_grid.js TERRAIN_DETAIL_FIELD) the rim of a level with a field
// is drawn by four strips of their own, RIM_ACROSS x RIM_ALONG metres a quad, at the level's exact heights, from RIM_OUT metres
// outside the level's edge to RIM_IN inside it, and so is each narrow feature inside (featurePatches: a bridge). terrain_view.js
// sinks the clipmap under them (RIM_DROP) and terrainSurface (decals, blobs, shadows) reads the strips' lattice there.

export const RIM_ACROSS = 1, RIM_ALONG = 2, RIM_OUT = 6, RIM_IN = 14;
// Narrow raised features inside the level (a bridge deck: a wall of 4 m inside half a metre) that the coarse clipmap erases
// get a patch of their own, at the height grid's own step; the clipmap is sunk under it (PATCH_RAMP, as under the rim).
export const PATCH_RAMP = 4, MAX_PATCHES = 3;
const BLOCK = 8, LATTICE = 4, FEATURE_ERROR = 1, FEATURE_MIN_BLOCKS = 3, FEATURE_MARGIN = 8;

/** The level's height at (x, z) by the height grid's own bilinear, the edge's beyond the level. */
export function heightAt(level, x, z) {
  const h = level.height;
  const fx = Math.min(Math.max((x - level.minX) / h.cell, 0), h.nx - 1), fz = Math.min(Math.max((z - level.minZ) / h.cell, 0), h.nz - 1);
  const i = Math.min(Math.floor(fx), h.nx - 2), j = Math.min(Math.floor(fz), h.nz - 2), a = fx - i, b = fz - j, d = h.data, n = h.nx;
  return d[j * n + i] * (1 - a) * (1 - b) + d[j * n + i + 1] * a * (1 - b) + d[(j + 1) * n + i] * (1 - a) * b + d[(j + 1) * n + i + 1] * a * b;
}

/**
 * Rects of the level's inside that the clipmap draws too coarsely: 8 m blocks where a 4 m lattice is more than 1 m off the
 * level's height (a bridge), at least three joined, away from the rim strips. At most MAX_PATCHES, the biggest first.
 * `[minX, minZ, maxX, maxZ]` each, on the height grid's cell.
 */
export function featurePatches(level) {
  const x0 = level.minX, z0 = level.minZ, W = level.width, D = level.depth, cell = level.height.cell, edge = RIM_IN + PATCH_RAMP;
  const bx = Math.floor(W / BLOCK), bz = Math.floor(D / BLOCK), flag = new Uint8Array(bx * bz);
  for (let j = 0; j < bz; j++) for (let i = 0; i < bx; i++) {
    const ax = x0 + i * BLOCK, az = z0 + j * BLOCK;
    if (ax < x0 + edge || az < z0 + edge || ax + BLOCK > x0 + W - edge || az + BLOCK > z0 + D - edge) continue;
    let bad = false;
    for (let k = 0; k <= BLOCK && !bad; k++) for (let m = 0; m <= BLOCK && !bad; m++) {
      const x = ax + m, z = az + k, lx = ax + Math.floor(m / LATTICE) * LATTICE, lz = az + Math.floor(k / LATTICE) * LATTICE;
      const u = (x - lx) / LATTICE, v = (z - lz) / LATTICE, h = (a, b) => heightAt(level, lx + a * LATTICE, lz + b * LATTICE);
      const lat = u + v <= 1 ? h(0, 0) + (h(1, 0) - h(0, 0)) * u + (h(0, 1) - h(0, 0)) * v : h(1, 1) + (h(0, 1) - h(1, 1)) * (1 - u) + (h(1, 0) - h(1, 1)) * (1 - v);
      if (Math.abs(heightAt(level, x, z) - lat) > FEATURE_ERROR) bad = true;
    }
    flag[j * bx + i] = bad ? 1 : 0;
  }
  const seen = new Uint8Array(bx * bz), found = [];
  for (let s = 0; s < flag.length; s++) {
    if (!flag[s] || seen[s]) continue;
    const stack = [s]; seen[s] = 1;
    let n = 0, i0 = bx, i1 = 0, j0 = bz, j1 = 0;
    while (stack.length) {
      const c = stack.pop(), ci = c % bx, cj = (c - ci) / bx; n++;
      i0 = Math.min(i0, ci); i1 = Math.max(i1, ci); j0 = Math.min(j0, cj); j1 = Math.max(j1, cj);
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        const ni = ci + di, nj = cj + dj;
        if (ni < 0 || nj < 0 || ni >= bx || nj >= bz || !flag[nj * bx + ni] || seen[nj * bx + ni]) continue;
        seen[nj * bx + ni] = 1; stack.push(nj * bx + ni);
      }
    }
    if (n < FEATURE_MIN_BLOCKS) continue;
    const snap = (v, o) => o + Math.round((v - o) / cell) * cell;
    found.push({ n, rect: [
      Math.max(snap(x0 + i0 * BLOCK - FEATURE_MARGIN, x0), x0 + RIM_IN), Math.max(snap(z0 + j0 * BLOCK - FEATURE_MARGIN, z0), z0 + RIM_IN),
      Math.min(snap(x0 + (i1 + 1) * BLOCK + FEATURE_MARGIN, x0), x0 + W - RIM_IN), Math.min(snap(z0 + (j1 + 1) * BLOCK + FEATURE_MARGIN, z0), z0 + D - RIM_IN)] });
  }
  return found.sort((a, b) => b.n - a.n).slice(0, MAX_PATCHES).map((f) => f.rect);
}

/** Every strip's rect and quad steps: the rim's four (west, east, north, south), then the patches: `[minX, minZ, maxX, maxZ, stepX, stepZ]`. */
export function stripRects(level, patches = featurePatches(level)) {
  const x0 = level.minX, z0 = level.minZ, x1 = x0 + level.width, z1 = z0 + level.depth, ac = RIM_ACROSS, al = RIM_ALONG;
  return [
    [x0 - RIM_OUT, z0 - RIM_OUT, x0 + RIM_IN, z1 + RIM_OUT, ac, al], [x1 - RIM_IN, z0 - RIM_OUT, x1 + RIM_OUT, z1 + RIM_OUT, ac, al],
    [x0 + RIM_IN, z0 - RIM_OUT, x1 - RIM_IN, z0 + RIM_IN, al, ac], [x0 + RIM_IN, z1 - RIM_IN, x1 - RIM_IN, z1 + RIM_OUT, al, ac],
    ...patches.map((p) => [...p, level.height.cell, level.height.cell]),
  ];
}

/** The strips (the rim's four, then the patches) as `{positions, indices}`, triangles facing up. */
export function rimStripData(level, patches) {
  return stripRects(level, patches).map(([ax, az, bx, bz, sx, sz]) => {
    const nx = Math.max(1, Math.round((bx - ax) / sx)), nz = Math.max(1, Math.round((bz - az) / sz));
    const positions = new Float32Array((nx + 1) * (nz + 1) * 3), indices = new Uint32Array(nx * nz * 6);
    for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
      const x = ax + (bx - ax) * i / nx, z = az + (bz - az) * j / nz, o = (j * (nx + 1) + i) * 3;
      positions[o] = x; positions[o + 1] = heightAt(level, x, z); positions[o + 2] = z;
    }
    let t = 0;
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const a = j * (nx + 1) + i, b = a + 1, c = a + nx + 1, d = c + 1;
      indices.set([a, c, b, b, c, d], t); t += 6;
    }
    return { positions, indices };
  });
}

/** The height the strips draw at (x, z) (the GLSL terrainSurface's strip branch): the rects' lattices, split along the (1, 0)-(0, 1) diagonal; null outside them. */
export function stripSurface(rects, x, z, heightOf) {
  for (const [ax, az, bx, bz, sx, sz] of rects) {
    if (x < ax || x > bx || z < az || z > bz) continue;
    const nx = Math.max(1, Math.round((bx - ax) / sx)), nz = Math.max(1, Math.round((bz - az) / sz)), stx = (bx - ax) / nx, stz = (bz - az) / nz;
    const fx = (x - ax) / stx, fz = (z - az) / stz, i = Math.min(Math.floor(fx), nx - 1), j = Math.min(Math.floor(fz), nz - 1), u = fx - i, v = fz - j;
    const H = (ii, jj) => heightOf(ax + ii * stx, az + jj * stz);
    return u + v <= 1 ? H(i, j) + (H(i + 1, j) - H(i, j)) * u + (H(i, j + 1) - H(i, j)) * v
      : H(i + 1, j + 1) + (H(i, j + 1) - H(i + 1, j + 1)) * (1 - u) + (H(i + 1, j) - H(i + 1, j + 1)) * (1 - v);
  }
  return null;
}
