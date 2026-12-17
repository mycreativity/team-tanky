// The terrain grid's shape, without Three.js (so Node tests can check it): concentric square
// rings around the focus, the finest in the middle, each ring twice as coarse as the one inside.
//
// Positions are integers in units of the finest spacing, centred on (0, 0). Ring 0 is a full
// square of 2N x 2N quads (half-size N); ring l (l >= 1) has quads of 2^l units and covers the
// square of half-size N * 2^l minus the square of ring l - 1. Every ring is 2N x 2N quads
// across, so each costs about the same and the grid covers half-size N * 2^(levels - 1).
//
// No cracks between rings: on the outer edge of every ring but the last, each vertex at an odd
// position is moved onto its even neighbour along the edge. That edge then has vertices only
// where the coarser ring has them, and the two meet vertex to vertex (no T-junctions). The
// quads beside it become a triangle and a wider quad, with one zero-area triangle, which the
// GPU skips.

/**
 * The grid per `detail` quality level: half-size of ring 0 in quads, number of rings, and the
 * smallest spacing in height cells. High draws everything within 128 m of the focus at the
 * height cell (0.5 m), so the drawn ground is the height grid itself wherever the default
 * view (which reaches about 100 m) can see: props placed with sampleHeight neither float nor
 * sink (tests/terrain_surface.test.js). 2 rings: 0.5 m to 128 m, 1 m to 256 m; about 526 k
 * vertices and 920 k triangles, which costs little because the ground is fragment-bound.
 * Low and off are the Task 5 grids (107 k and 27 k triangles).
 */
export const TERRAIN_DETAIL = {
  high: { quads: 256, levels: 2, cells: 1 },
  low: { quads: 64, levels: 4, cells: 1 },
  off: { quads: 32, levels: 4, cells: 2 },
};
/**
 * A level with a `field` (#228) on medium (`low`, 48 quads) and low (`off`, 32): a level closed in by slopes, drawn from behind by a phone, needs
 * the ground fine only near the focus. 48 quads in ring 0 and 4 rings: 60 k triangles (the rim and feature strips, rim_strips.js, draw what the clipmap cannot).
 */
export const TERRAIN_DETAIL_FIELD = { low: { quads: 48, levels: 4, cells: 1 }, off: { quads: 32, levels: 4, cells: 2 } };

/**
 * @param {number} n half-size of ring 0 in quads (even)
 * @param {number} levels number of rings (1 or more)
 * @returns {{positions: Float32Array, indices: Uint32Array, half: number}} positions as
 *   (x, 0, z) triples; `half` is the half-size of the whole grid in units of the finest spacing
 */
export function buildTerrainGrid(n, levels) {
  if (!(n >= 2 && n % 2 === 0)) throw new Error('buildTerrainGrid: n must be even and at least 2');
  const side = 2 * n; // quads across every ring
  const positions = [];
  const indices = [];
  for (let l = 0; l < levels; l++) {
    const step = 2 ** l, half = n * step, inner = l === 0 ? 0 : half / 2;
    const first = positions.length / 3;
    const stitched = l < levels - 1; // the outermost edge meets nothing
    for (let j = 0; j <= side; j++) {
      for (let i = 0; i <= side; i++) {
        let x = -half + i * step, z = -half + j * step;
        if (stitched) {
          if ((j === 0 || j === side) && i % 2 === 1) x -= step;
          else if ((i === 0 || i === side) && j % 2 === 1) z -= step;
        }
        positions.push(x, 0, z);
      }
    }
    for (let j = 0; j < side; j++) {
      for (let i = 0; i < side; i++) {
        const x0 = -half + i * step, z0 = -half + j * step;
        if (l > 0 && x0 >= -inner && x0 + step <= inner && z0 >= -inner && z0 + step <= inner) continue; // the hole
        const a = first + j * (side + 1) + i, b = a + 1, c = a + side + 1, d = c + 1;
        // Counter-clockwise seen from above (+Y). In the corner where both the b and the c
        // vertex were moved away from d, the b-c diagonal would pass through vertex a (a
        // T-junction), so that quad is split along a-d instead.
        if (stitched && i === side - 1 && j === side - 1) indices.push(a, c, d, a, d, b);
        else indices.push(a, c, b, b, c, d);
      }
    }
  }
  return { positions: new Float32Array(positions), indices: new Uint32Array(indices), half: n * 2 ** (levels - 1) };
}

/** Distance (in finest-spacing units) the grid moves at a time: its coarsest spacing. */
export function gridSnap(levels) {
  return 2 ** (levels - 1);
}

/**
 * Picks the finest spacing and the grid's origin for one frame.
 *
 * @param {{x: number, z: number}} centre where the finest ring should be (the camera focus)
 * @param {number} reach how far from the centre (largest |dx| or |dz|, metres) the grid must reach
 * @param {{n: number, levels: number, baseSpacing: number, minSpacing?: number,
 *   originX: number, originZ: number}} opts grid shape, the height cell (baseSpacing), the
 *   smallest spacing allowed (quality), and the corner of the height grid, so vertices land on
 *   height nodes
 * @returns {{spacing: number, x: number, z: number}} the finest spacing in metres (baseSpacing
 *   times a power of two) and the world position of the grid's (0, 0)
 */
export function placeTerrainGrid(centre, reach, opts) {
  const { n, levels, baseSpacing, originX, originZ } = opts;
  let spacing = Math.max(baseSpacing, opts.minSpacing ?? baseSpacing);
  const half = n * 2 ** (levels - 1), snapUnits = gridSnap(levels);
  // The snap moves the grid up to half a snap away from the centre.
  for (let k = 0; k < 16 && half * spacing - (snapUnits * spacing) / 2 < reach; k++) spacing *= 2;
  const snap = snapUnits * spacing;
  return {
    spacing,
    x: originX + Math.round((centre.x - originX) / snap) * snap,
    z: originZ + Math.round((centre.z - originZ) / snap) * snap,
  };
}

/**
 * The IEEE half float nearest to v, as its 16 bits (round to nearest, ties away from zero).
 * three.js's DataUtils.toHalfFloat truncates the mantissa, which costs up to a whole step
 * (0.008 m at 8 m from the height texture's middle); rounding halves that.
 */
export function halfFloatBits(v) {
  if (Number.isNaN(v)) return 0x7e00;
  const sign = v < 0 || Object.is(v, -0) ? 0x8000 : 0;
  const a = Math.abs(v);
  if (a >= 65520) return sign | 0x7c00; // rounds to infinity
  if (a < 2 ** -14) return sign | Math.round(a / 2 ** -24); // subnormal (1024 is the smallest normal)
  let e = Math.floor(Math.log2(a));
  if (2 ** e > a) e--; // log2 rounding at exact powers of two
  else if (2 ** (e + 1) <= a) e++;
  let m = Math.round((a / 2 ** e - 1) * 1024);
  if (m === 1024) { m = 0; e++; }
  if (e > 15) return sign | 0x7c00;
  return sign | ((e + 15) << 10) | m;
}

/** The value of a half float's 16 bits. */
export function halfFloatValue(bits) {
  const sign = bits & 0x8000 ? -1 : 1, e = (bits >> 10) & 0x1f, m = bits & 0x3ff;
  if (e === 0) return sign * m * 2 ** -24;
  if (e === 31) return m ? NaN : sign * Infinity;
  return sign * (1 + m / 1024) * 2 ** (e - 15);
}
