// Pure geometry for the selection marks (story 19; no Three.js, so tests can run it): a footprint's closed outline
// and the grid of points its hatched fill is built on. Footprints are {x, z, heading, length, width}; the corners
// turn by heading as a building's model does.

/** The point at (u, v) metres along and across footprint `f`. */
export function at(f, u, v) {
  const c = Math.cos(f.heading), s = Math.sin(f.heading);
  return { x: f.x + u * c - v * s, z: f.z + u * s + v * c };
}

/**
 * The start and the path of a closed outline of `f` grown by `grow` metres: it starts mid-edge and ends there, so
 * the line closes without a notch at a corner.
 */
export function rectLoop(f, grow = 0) {
  const hu = f.length / 2 + grow, hv = f.width / 2 + grow, start = at(f, 0, hv);
  return { start, path: [at(f, hu, hv), at(f, hu, -hv), at(f, -hu, -hv), at(f, -hu, hv), start] };
}

/** A (nu + 1) x (nv + 1) grid of points over `f` grown by `grow`, at most `step` metres apart, row by row (nv + 1 per row). */
export function rectGrid(f, grow, step) {
  const L = f.length + 2 * grow, W = f.width + 2 * grow;
  const nu = Math.max(1, Math.ceil(L / step)), nv = Math.max(1, Math.ceil(W / step)), points = [];
  for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) points.push(at(f, (i / nu - 0.5) * L, (j / nv - 0.5) * W));
  return { nu, nv, points };
}
