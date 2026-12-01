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
