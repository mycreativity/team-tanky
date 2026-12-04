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
