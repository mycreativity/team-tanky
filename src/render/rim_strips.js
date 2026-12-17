// The geometry of the rim strips (#228): the rim of a level with a field, at the coarse clipmap (terrain_grid.js
// TERRAIN_DETAIL_FIELD), is drawn by four strips of its own, RIM_STEP metres a quad, at the level's exact heights, from
// RIM_OUT metres outside the level's edge to RIM_IN inside it. terrain_view.js sinks the clipmap under them (RIM_DROP).

export const RIM_STEP = 2, RIM_OUT = 8, RIM_IN = 14;

/** The level's height at (x, z) by the height grid's own bilinear, the edge's beyond the level. */
export function heightAt(level, x, z) {
  const h = level.height;
  const fx = Math.min(Math.max((x - level.minX) / h.cell, 0), h.nx - 1), fz = Math.min(Math.max((z - level.minZ) / h.cell, 0), h.nz - 1);
  const i = Math.min(Math.floor(fx), h.nx - 2), j = Math.min(Math.floor(fz), h.nz - 2), a = fx - i, b = fz - j, d = h.data, n = h.nx;
  return d[j * n + i] * (1 - a) * (1 - b) + d[j * n + i + 1] * a * (1 - b) + d[(j + 1) * n + i] * (1 - a) * b + d[(j + 1) * n + i + 1] * a * b;
}

/** The four strips (west, east, north, south: the last two between the first two) as `{positions, indices}`, triangles facing up. */
export function rimStripData(level) {
  const x0 = level.minX, z0 = level.minZ, x1 = level.minX + level.width, z1 = level.minZ + level.depth;
  const rects = [
    [x0 - RIM_OUT, z0 - RIM_OUT, x0 + RIM_IN, z1 + RIM_OUT], [x1 - RIM_IN, z0 - RIM_OUT, x1 + RIM_OUT, z1 + RIM_OUT],
    [x0 + RIM_IN, z0 - RIM_OUT, x1 - RIM_IN, z0 + RIM_IN], [x0 + RIM_IN, z1 - RIM_IN, x1 - RIM_IN, z1 + RIM_OUT],
  ];
  return rects.map(([ax, az, bx, bz]) => {
    const nx = Math.max(1, Math.round((bx - ax) / RIM_STEP)), nz = Math.max(1, Math.round((bz - az) / RIM_STEP));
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
