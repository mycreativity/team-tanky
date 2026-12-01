// Shared helpers for the navigation and game tests. Not a test file itself.

import { hexCenter, neighbors } from '../src/sim/hex.js';
import { createMap, indexOf, inBounds } from '../src/sim/hexmap.js';
import { TERRAIN } from '../src/sim/terrain.js';
import { buildHeightfield } from '../src/world/heightfield.js';
import { buildGroundMap } from '../src/world/groundmap.js';
import { buildNavGrid, nearestDrivable, regionAt, speedAt } from '../src/world/navgrid.js';

/** The whole derived world of a map: heightfield, ground map and navigation grid. */
export function worldFrom(map) {
  const hf = buildHeightfield(map);
  const gm = buildGroundMap(map);
  return { map, hf, gm, nav: buildNavGrid(map, hf, gm) };
}

/** A small map from rows of terrain digits, and optional rows of level digits (default 1 on land). */
export function mapFrom(rows, levels) {
  const m = createMap(rows[0].length, rows.length, 1);
  rows.forEach((text, r) => [...text].forEach((ch, c) => {
    const t = Number(ch);
    m.terrain[indexOf(m, c, r)] = t;
    m.level[indexOf(m, c, r)] = t === TERRAIN.SEA ? 0 : levels ? Number(levels[r][c]) : 1;
  }));
  return m;
}

/** 20 by 12 hexes, all grass at level 1, bases at (3, 6) and (16, 6). */
export function grassMap() {
  const m = mapFrom(Array.from({ length: 12 }, () => '2'.repeat(20)));
  m.bases = [{ col: 3, row: 6 }, { col: 16, row: 6 }];
  return m;
}

/** Calls fn(a, b) once for every pair of neighbouring hexes inside the map. */
export function forEachNeighbourPair(map, fn) {
  for (let row = 0; row < map.rows; row++) for (let col = 0; col < map.cols; col++) {
    for (const n of neighbors(col, row)) {
      if (!inBounds(map, n.col, n.row)) continue;
      if (n.row < row || (n.row === row && n.col < col)) continue; // each pair once
      fn({ col, row }, n);
    }
  }
}

/**
 * A point in the water (below y = 0, so not drivable) at most `maxDist` metres from a
 * drivable cell in the region of the first base. The one closest to that base is returned.
 */
export function findShorePointInWater(world, maxDist) {
  const { map, hf, nav } = world;
  const home = hexCenter(map.bases[0].col, map.bases[0].row);
  const region = regionAt(nav, home.x, home.z);
  let best = null, bestD = Infinity;
  for (let iz = 0; iz < hf.nz; iz++) for (let ix = 0; ix < hf.nx; ix++) {
    if (!(hf.data[iz * hf.nx + ix] < 0)) continue;
    const x = hf.minX + ix * hf.cell + 0.3, z = hf.minZ + iz * hf.cell - 0.2; // off the cell centre
    if (speedAt(nav, x, z) > 0) continue;
    const d = Math.hypot(x - home.x, z - home.z);
    if (d >= bestD) continue;
    if (!nearestDrivable(nav, x, z, maxDist, region)) continue;
    best = { x, z }; bestD = d;
  }
  return best;
}
