// The decals' meshes, without Three.js (so Node tests can check them).
//
// A decal is draped on the ground as a small grid on the height grid's own nodes (every
// `cell` metres from the level's corner), covering the decal's rotated rectangle. Its
// vertices are raised in the vertex shader to the height the terrain draws there
// (terrainSurface in terrain_view.js), and the cells are split along the same diagonal as
// the terrain's, so at the finest terrain spacing the decal's triangles lie exactly in the
// terrain's and a small polygon offset is all it needs to stay on top. The rectangle itself
// is cut out in the fragment shader from the decal's local coordinates.
//
// A decal's frame (level_lib.py and landforms.py): `rot` about Y, local +x points to world
// (cos rot, -sin rot); `w` along local x, `d` along local z; the atlas image's top edge
// lies on local -z. A world offset (dx, dz) from the centre is, as rotate() there,
// lx = dx cos(rot) - dz sin(rot), lz = dx sin(rot) + dz cos(rot).
// Strips (atlas `strip: true`) repeat their cell along local x, a whole number of times.
//
// All decals go into one mesh, in DECAL_ORDER (later kinds are drawn over earlier ones).
// Each decal's triangles are one run of the index list (`starts`), with a circle around it
// (`circles`), so the view can draw just the decals in view, still in this order
// (compactRuns).

/** Draw order by kind family (the kind without its _n suffix). */
export const DECAL_ORDER = ['bare', 'bank', 'earth_edge', 'path_edge', 'moss', 'tread_dry', 'tread_wet', 'pebbles', 'puddle', 'foam'];

export const DECAL_STRIP = 1, DECAL_MOSS = 4, DECAL_PATH_EDGE = 8; // flags in aSize.w

/** Family of a kind: 'puddle_3' -> 'puddle'. */
export function decalFamily(kind) {
  return kind.replace(/_\d+$/, '');
}

/** World offset (dx, dz) from a decal's centre in its local frame. */
export function decalLocal(dx, dz, rot) {
  const c = Math.cos(rot), s = Math.sin(rot);
  return [dx * c - dz * s, dx * s + dz * c];
}

/** How many times a strip's cell repeats along a decal `w` long and `d` deep. */
export function stripRepeats(w, d, aspect) {
  return Math.max(1, Math.round(w / (d * aspect)));
}

/**
 * @param {Array<{kind, x, z, rot, w, d}>} decals
 * @param {Object<string, {x, y, w, h, strip, aspect}>} kinds the atlas (0..1 rectangles)
 * @param {{minX: number, minZ: number, cell: number}} lattice the height grid's corner and cell
 * @returns {{positions: Float32Array (x, 0, z), frame: Float32Array (cx, cz, cos, sin),
 *   size: Float32Array (w, d, repeats, flags), rect: Float32Array (x, y, w, h),
 *   indices: Uint32Array, unknown: Map<string, number>, drawn: number,
 *   starts: Uint32Array (drawn + 1: decal i's triangles are indices starts[i] .. starts[i + 1]),
 *   circles: Float32Array (x, z, radius per drawn decal: every vertex of it is inside)}}
 */
export function buildDecalGrid(decals, kinds, lattice) {
  const { minX, minZ, cell } = lattice;
  const unknown = new Map();
  const order = (k) => { const i = DECAL_ORDER.indexOf(decalFamily(k)); return i < 0 ? DECAL_ORDER.length : i; };
  const list = [];
  decals.forEach((d, i) => {
    if (!kinds[d.kind]) { unknown.set(d.kind, (unknown.get(d.kind) ?? 0) + 1); return; }
    list.push({ d, i });
  });
  list.sort((a, b) => order(a.d.kind) - order(b.d.kind) || a.i - b.i); // stable within a family

  const positions = [], frame = [], size = [], rect = [], indices = [], starts = [], circles = [];
  const reach = cell * Math.SQRT1_2; // a cell whose centre is this close to the rectangle may touch it
  for (const { d } of list) {
    starts.push(indices.length);
    circles.push(d.x, d.z, Math.hypot(d.w, d.d) / 2 + 2 * cell);
    const k = kinds[d.kind];
    const c = Math.cos(d.rot), s = Math.sin(d.rot);
    const hw = d.w / 2, hd = d.d / 2;
    // Bounding box of the rotated rectangle (local x -> (c, -s), local z -> (s, c)).
    const ex = Math.abs(c) * hw + Math.abs(s) * hd, ez = Math.abs(s) * hw + Math.abs(c) * hd;
    const i0 = Math.floor((d.x - ex - minX) / cell), i1 = Math.ceil((d.x + ex - minX) / cell);
    const j0 = Math.floor((d.z - ez - minZ) / cell), j1 = Math.ceil((d.z + ez - minZ) / cell);
    const nx = i1 - i0 + 1;
    const vertex = new Map(); // node index in this box -> vertex index
    const repeats = k.strip ? stripRepeats(d.w, d.d, k.aspect) : 1;
    const family = decalFamily(d.kind);
    const flags = (k.strip ? DECAL_STRIP : 0) | (family === 'moss' ? DECAL_MOSS : 0)
      | (family === 'path_edge' ? DECAL_PATH_EDGE : 0);
    const node = (i, j) => {
      const key = (j - j0) * nx + (i - i0);
      let v = vertex.get(key);
      if (v === undefined) {
        v = positions.length / 3;
        vertex.set(key, v);
        positions.push(minX + i * cell, 0, minZ + j * cell);
        frame.push(d.x, d.z, c, s);
        size.push(d.w, d.d, repeats, flags);
        rect.push(k.x, k.y, k.w, k.h);
      }
      return v;
    };
    for (let j = j0; j < j1; j++) {
      for (let i = i0; i < i1; i++) {
        const [lx, lz] = decalLocal(minX + (i + 0.5) * cell - d.x, minZ + (j + 0.5) * cell - d.z, d.rot);
        if (Math.abs(lx) > hw + reach || Math.abs(lz) > hd + reach) continue;
        const a = node(i, j), b = node(i + 1, j), cc = node(i, j + 1), dd = node(i + 1, j + 1);
        indices.push(a, cc, b, b, cc, dd); // the terrain grid's winding and diagonal
      }
    }
  }
  return {
    positions: new Float32Array(positions), frame: new Float32Array(frame), size: new Float32Array(size),
    rect: new Float32Array(rect), indices: new Uint32Array(indices), unknown, drawn: list.length,
    starts: Uint32Array.from([...starts, indices.length]), circles: new Float32Array(circles),
  };
}

/**
 * Copies the index runs of the decals with keep(i) true (starts as buildDecalGrid returns them)
 * from `src` to the front of `dst`, in decal order, so the kept decals are drawn exactly as when
 * all are drawn. Returns the number of indices copied.
 */
export function compactRuns(starts, keep, src, dst) {
  let n = 0;
  for (let i = 0; i + 1 < starts.length; i++) {
    if (!keep(i)) continue;
    const a = starts[i], b = starts[i + 1];
    dst.set(src.subarray(a, b), n);
    n += b - a;
  }
  return n;
}
