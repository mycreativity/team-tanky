// Pure geometry for the selection marks (story 19; no Three.js, so tests can run it): a footprint's closed outline
// the grid of points its fill is built on, and a route's rounded corners. Footprints are {x, z, heading, length, width}; the corners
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

/**
 * A route drawn smooth (#123): the polyline from (x0, z0) through `path` ({x, z}) with its corners rounded by corner
 * cutting (Chaikin), `passes` times, each cut at most `cut` metres (and a quarter of its segment) from a corner, so a
 * bend becomes a curve of about that radius and a long straight stays on the path. The start and the end stay where
 * they are. Returns the points after the start, as `line` takes them; the tank's own path is not changed.
 */
export function smoothRoute(x0, z0, path, cut = 3, passes = 3) {
  let pts = [{ x: x0, z: z0 }];
  for (const p of path) {
    const q = pts[pts.length - 1];
    if (Math.hypot(p.x - q.x, p.z - q.z) > 1e-6) pts.push({ x: p.x, z: p.z });
  }
  if (pts.length < 3) return pts.slice(1);
  for (let pass = 0; pass < passes; pass++) {
    const next = [pts[0]], last = pts.length - 2;
    for (let i = 0; i <= last; i++) {
      const a = pts[i], b = pts[i + 1], len = Math.hypot(b.x - a.x, b.z - a.z);
      const c = Math.min(0.25 * len, cut) / len, dx = b.x - a.x, dz = b.z - a.z;
      if (i > 0) next.push({ x: a.x + dx * c, z: a.z + dz * c });
      if (i < last) next.push({ x: b.x - dx * c, z: b.z - dz * c });
    }
    next.push(pts[pts.length - 1]);
    pts = next;
  }
  return pts.slice(1);
}
