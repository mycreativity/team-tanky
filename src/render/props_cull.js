// Per-instance culling of the kit props and the level of detail of their shadow casters
// (props_view.js). No Three.js here, so Node tests can import it.
//
// Culling (perf pass, December 2026): a sector's InstancedMesh used to draw every one of its
// instances whenever some of the sector was in range, and the vertex shader collapsed the
// ones outside the LOD range. Zoomed to 200-340 m wide that was 3-4 times the pine vertices
// needed. Now, whenever the camera has moved more than refillStep, each sector mesh's
// instances are reordered so that the ones in its LOD range and in the view frustum come
// first, and only those are drawn (count). The order is a permutation of all instances, so
// the shadow pass, which draws every instance (stage.staticCaster), is unchanged. The lists
// are conservative by refillMargin (more than the camera can move before the next refill),
// and the shader keeps its exact per-vertex distance test, so nothing pops.
//
// Shadow casters: the cached sun map used to be drawn from the near models of every prop in
// the window (about 5 M triangles on the island, +2 ms per redraw at every zoom). A sector now
// casts with its far models once it is well beyond the range where its near models can be
// drawn (casterFar), and with its near models again before they can be drawn: switching back
// to near casters asks for a redraw (props_view.js), so a drawn near model never has a far
// model's shadow. At the default view every sector in the shadow window casts near. The margins
// are part of the `shadows` quality layer (CASTER_MARGINS): low switches to far casters sooner.

export const REFILL_STEP_MIN = 2; // metres the camera may move before the lists are made again
export const REFILL_STEP_SHARE = 0.01; // ... or this share of its distance to the focus, if larger
// Shadow casters, per `shadows` quality level: metres beyond the near band where a sector casts
// near again (near) and from where it casts far (far). Infinity: always near models.
export const CASTER_MARGINS = {
  high: { near: 60, far: 120 },
  low: { near: 30, far: 60 },
};
export const CASTER_NEAR_MARGIN = CASTER_MARGINS.high.near;
export const CASTER_FAR_MARGIN = CASTER_MARGINS.high.far;

/** How far (m) the camera may move before the instance lists are made again. */
export function refillStep(cameraDistance) {
  return Math.max(REFILL_STEP_MIN, REFILL_STEP_SHARE * cameraDistance);
}

/** How much (m) the lists are widened: more than the camera can move between two refills. */
export function refillMargin(cameraDistance) {
  return 2 * refillStep(cameraDistance);
}

/**
 * Whether an instance at distance d (its foot to the camera) belongs in the list of LOD
 * `side` (1 near: up to the end of the band, -1 far: from the switch on, 0 always), widened by
 * `margin`. Near and far overlap over the band (the dithered cross-fade).
 */
export function lodKeep(side, d, lod, band, margin) {
  if (side > 0) return d <= lod + band + margin;
  if (side < 0) return d >= lod - margin;
  return true;
}

/**
 * Whether an instance at distance d belongs in the list of a level of detail drawn from
 * `from` to `to` metres (-Infinity / Infinity: open), the cross-fade band beyond `to` included,
 * widened by `margin`. lodKeep's near is (-Infinity, lod), its far (lod, Infinity); the mid
 * model of geometry:screen is (screen distance, lod), so it overlaps the near band at its start
 * and the far band at its end.
 */
export function lodKeepRange(d, from, to, band, margin) {
  return (from === -Infinity || d >= from - margin) && (to === Infinity || d <= to + band + margin);
}

/**
 * Whether an instance at distance d is fully inside a level of detail drawn from `from` to `to`:
 * past its fade-in band (`fadeIn` metres from `from`) and before its fade-out band (which starts
 * at `to`), by `margin` more on each side. Such an instance is drawn without the cross-fade's
 * `discard` (props_view.js, quality layer propDiscard): the camera moves less than refillStep, and
 * `margin` is more than that, between the refill that decided this and the frame that draws it, so the
 * shader's own fade value stays 1 (in) and 0 (out). Everything else in the list is dithered.
 */
export function lodSolid(d, from, fadeIn, to, margin) {
  return (from === -Infinity || d >= from + fadeIn + margin) && (to === Infinity || d <= to - margin);
}

/**
 * Whether a level of detail drawn from `from` to `to` (+ band) has nothing to draw in a sector
 * whose nearest and furthest points are `nearest` and `furthest` metres from the camera. A
 * range of zero length (from === to: the mid model when the screen distance reaches the far
 * switch, on a canvas 1800 px or more tall) is not empty: it still draws the near-to-mid fade
 * and the mid-to-far band, without which the trees would thin out between the two.
 */
export function lodRangeOut(from, to, band, margin, nearest, furthest) {
  return from > to || nearest > to + band + margin || furthest < from - margin;
}

/**
 * Whether the sphere (x, y, z, r) widened by `margin` touches the frustum given as six inward
 * planes, flat [nx, ny, nz, c] each (inside: n.p + c >= 0).
 */
export function sphereInFrustum(planes, x, y, z, r, margin) {
  const reach = -(r + margin);
  for (let i = 0; i < 24; i += 4) {
    if (planes[i] * x + planes[i + 1] * y + planes[i + 2] * z + planes[i + 3] < reach) return false;
  }
  return true;
}

/**
 * Orders instances 0..n-1 with the kept ones (keep(i) true) first, each group in index order.
 * Fills order (slot -> instance) and slotOf (instance -> slot); returns the number kept.
 */
export function partition(n, keep, order, slotOf) {
  let k = 0;
  for (let i = 0; i < n; i++) if (keep(i)) order[k++] = i;
  let s = k;
  for (let i = 0; i < n; i++) if (!keep(i)) order[s++] = i;
  for (let j = 0; j < n; j++) slotOf[order[j]] = j;
  return k;
}

export const BLOB_NOT_DRAWN = -2147483648; // selectBlobs: a blob in neither list

/**
 * The contact blobs to draw (props_view.js createBlobs, F1 of the memory plan): those whose
 * sphere (spheres: flat [x, y, z, r] per blob) widened by `margin` touches the frustum
 * (`planes` as sphereInFrustum) and whose nearest point is within fadeEnd + margin of the
 * camera (cx, cy, cz). A blob whose centre is within `split` of the camera, or whose
 * fineOnly[i] is set (when given), goes to `near` (drawn with the fine grid), the others to
 * `far`; both lists keep blob order, so blobs that overlap are blended in the same order as when
 * all are drawn. slot[i] is the blob's place: s in near, -1 - s in far, or BLOB_NOT_DRAWN.
 * Returns [count in near, count in far].
 */
export function selectBlobs(spheres, planes, cx, cy, cz, margin, fadeEnd, split, near, far, slot, fineOnly = null) {
  let a = 0, b = 0;
  for (let i = 0, n = spheres.length / 4; i < n; i++) {
    const x = spheres[i * 4], y = spheres[i * 4 + 1], z = spheres[i * 4 + 2], r = spheres[i * 4 + 3];
    const d = Math.hypot(x - cx, y - cy, z - cz);
    if (d - r > fadeEnd + margin || !sphereInFrustum(planes, x, y, z, r, margin)) { slot[i] = BLOB_NOT_DRAWN; continue; }
    if (d <= split || (fineOnly && fineOnly[i])) { slot[i] = a; near[a++] = i; } else { slot[i] = -1 - b; far[b++] = i; }
  }
  return [a, b];
}

/**
 * Cells inside a sector (fix round 1, pan CPU): the instances of one batch grouped by the
 * `cell` metre square their foot lies in (foot: flat [x, y, z], spheres: flat [x, y, z, r]),
 * with a sphere around each cell's instance spheres. A refill tests a cell first and skips the
 * per-instance distance and frustum work for the instances of a cell out of view; every
 * instance sphere lies inside its cell's sphere, so the result is the same as testing each.
 * Returns {count, start: Int32Array(count + 1), idx: Int32Array(n) (instances by cell),
 * spheres: Float32Array(count * 4)}.
 */
export function buildCells(foot, spheres, n, minX, minZ, cell) {
  const keyOf = new Int32Array(n);
  const keys = new Map();
  for (let i = 0; i < n; i++) {
    const k = `${Math.floor((foot[i * 3] - minX) / cell)},${Math.floor((foot[i * 3 + 2] - minZ) / cell)}`;
    if (!keys.has(k)) keys.set(k, keys.size);
    keyOf[i] = keys.get(k);
  }
  const count = keys.size;
  const start = new Int32Array(count + 1);
  for (let i = 0; i < n; i++) start[keyOf[i] + 1]++;
  for (let c = 0; c < count; c++) start[c + 1] += start[c];
  const fillAt = start.slice(0, count);
  const idx = new Int32Array(n);
  for (let i = 0; i < n; i++) idx[fillAt[keyOf[i]]++] = i; // instance order within a cell
  const out = new Float32Array(count * 4);
  for (let c = 0; c < count; c++) {
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let q = start[c]; q < start[c + 1]; q++) {
      const i = idx[q], r = spheres[i * 4 + 3];
      for (let a = 0; a < 3; a++) {
        lo[a] = Math.min(lo[a], spheres[i * 4 + a] - r);
        hi[a] = Math.max(hi[a], spheres[i * 4 + a] + r);
      }
    }
    out.set([(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2,
      Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / 2], c * 4);
  }
  return { count, start, idx, spheres: out };
}

/**
 * The kept instances (keep[i] = 1) to the front of `order` (slot -> instance; slotOf is its
 * inverse) with as few changes as possible (fix round 1, pan CPU; geometry:screen): a slot in
 * front holding an instance no longer kept swaps with a slot behind holding a newly kept one,
 * so only the slots that change need their instance data written and uploaded, not every slot
 * as partition() does. The kept ones are no longer in index order (fine for opaque props; high
 * keeps partition(), so its draw order stays as before). Writes the changed slots to
 * `changed` and returns [kept count, number of changed slots].
 */
export function reorderInPlace(n, keep, order, slotOf, changed) {
  let k = 0;
  for (let i = 0; i < n; i++) k += keep[i];
  let h = 0, m = k, c = 0;
  for (;;) {
    while (h < k && keep[order[h]]) h++;
    while (m < n && !keep[order[m]]) m++;
    if (h >= k || m >= n) break;
    const a = order[h], b = order[m];
    order[h] = b; order[m] = a;
    slotOf[b] = h; slotOf[a] = m;
    changed[c++] = h; changed[c++] = m;
    h++; m++;
  }
  return [k, c];
}

/**
 * Whether a sector casts with its far models, given what it did (wasFar) and its nearest
 * distance to the camera. Near casters within margins.near beyond the near band, far beyond
 * margins.far; in between it keeps what it had (no flicker, few redraws). `eager`: the cached
 * map is about to be drawn again anyway, so every sector within margins.far switches to near
 * now, rather than each forcing a redraw of its own later.
 */
export function casterFar(wasFar, nearest, lod, band, eager = false, margins = CASTER_MARGINS.high) {
  const edge = lod + band;
  if (nearest <= edge + (eager ? margins.far : margins.near)) return false;
  if (nearest > edge + margins.far) return true;
  return wasFar;
}
