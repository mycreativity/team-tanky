// Far-tree impostors (issue #87): the layout of the atlas, the view frames, and the distance
// where a far pine hands over to its impostor. No Three.js here, so Node tests and the atlas
// tool (tools/impostor_atlas.mjs) import it.
//
// The atlas (assets/models/pines_impostor_color.png, _normal.png, .json; made by the tool from
// the near models): every pine kind (props_layout.js MID_KINDS) seen from IMPOSTOR_AZIMUTHS
// directions round it at each of IMPOSTOR_ELEVATIONS, one CELL_W x CELL_H cell per view. The
// camera never turns (camera_rig.js: always along -Z, tilted 50 degrees down, 30 degrees field
// of view), so a tree is seen from 35 to 65 degrees above the horizon; its own rotation gives
// the azimuth. Columns are the azimuths, rows the kinds' elevations (kind 0 at the top).
//
//   color:  sRGB of the model's vertex colour (its albedo), alpha the coverage
//   normal: the model's normal in its own frame, octahedral in R and G; B the depth of the
//           surface along the view (0.5 is the plane through the tree's centre, 1 a radius
//           towards the camera); A opaque (a premultiplying decoder cannot touch R, G, B)
//
// At run time (props_view.js createImpostorMaterial) each tree is a quad facing the camera,
// lit per pixel by the props' light with the atlas normal, its height above the foot (bake
// shade, foot band) and its live shadow taken at the surface point the depth gives. The four
// views round the actual direction (two azimuths, two elevations) are blended (frameBlend),
// so panning and zooming never switch a view at once.

import { LOD_BAND, LOD_DISTANCE, LOD_REFERENCE_HEIGHT, MID_KINDS } from './props_layout.js';

export const IMPOSTOR_KINDS = MID_KINDS; // the pines; the same list, so the tests see every tree kind of every level
export const IMPOSTOR_AZIMUTHS = 8; // views round the tree, every 45 degrees from its +Z
export const IMPOSTOR_ELEVATIONS = Object.freeze([35, 50, 65]); // degrees above the horizon
export const CELL_W = 80; // pixels of a view in the atlas
export const CELL_H = 128;
export const SUPERSAMPLE = 4; // the tool renders each view at 4 x 4 samples per atlas pixel
export const ATLAS_FILES = Object.freeze({
  color: 'pines_impostor_color.png', normal: 'pines_impostor_normal.png', meta: 'pines_impostor.json',
});

// The distance where far pines hand over to their impostors, by pixels on screen (as
// props_layout.js screenDistanceFor): on the laptop (a drawing buffer LOD_REFERENCE_HEIGHT
// pixels high) at IMPOSTOR_REFERENCE_DISTANCE a pine has no more pixels than its atlas cell
// (tests/impostor_layout.test.js checks every kind's frame against it), so the impostor is never
// magnified; a smaller drawing buffer switches proportionally sooner. Never before the far
// models have faded in (LOD_DISTANCE + LOD_BAND): the near and mid models hand over to the far
// ones exactly as before.
export const IMPOSTOR_REFERENCE_DISTANCE = 500; // metres
export const IMPOSTOR_MIN_DISTANCE = LOD_DISTANCE + LOD_BAND;
export const IMPOSTOR_BAND = 20; // metres of dithered cross-fade from far model to impostor

/**
 * The impostor switch (m) for the `trees` quality level and a drawing height `heightPx`; Infinity: no impostors.
 * `far`: the props' near-to-far switch (props_layout.js farDistanceFor; LOD_DISTANCE unless farProps:screen):
 * the impostors never start before the far models have faded in (far + LOD_BAND), so with the fixed 300 m the
 * floor is IMPOSTOR_MIN_DISTANCE as before, and with a phone's earlier far switch (#210) it comes down with it.
 */
export function impostorDistanceFor(trees, heightPx, far = LOD_DISTANCE) {
  if (trees !== 'impostors') return Infinity;
  if (!(heightPx > 0)) return IMPOSTOR_REFERENCE_DISTANCE;
  return Math.max(far + LOD_BAND, IMPOSTOR_REFERENCE_DISTANCE * heightPx / LOD_REFERENCE_HEIGHT);
}

/** Screen pixels per metre at distance d on a drawing buffer heightPx high (30 degree field of view). */
export function pixelsPerMetre(heightPx, d) {
  return heightPx / (2 * d * Math.tan((15 * Math.PI) / 180));
}

export function hasImpostor(kind) {
  return IMPOSTOR_KINDS.includes(kind);
}

/** The atlas size in pixels for `kinds` kinds. */
export function atlasSize(kinds = IMPOSTOR_KINDS.length) {
  return { width: IMPOSTOR_AZIMUTHS * CELL_W, height: kinds * IMPOSTOR_ELEVATIONS.length * CELL_H };
}

/** Top-left pixel of the cell of kind index k, azimuth a and elevation e. */
export function cellOrigin(k, a, e) {
  return { x: a * CELL_W, y: (k * IMPOSTOR_ELEVATIONS.length + e) * CELL_H };
}

/**
 * The unit direction from a tree's centre towards the camera of view (a, e), in the tree's own
 * frame (x right, y up, z towards +Z): azimuth a * 360 / IMPOSTOR_AZIMUTHS degrees from +Z
 * towards +X, elevation IMPOSTOR_ELEVATIONS[e].
 */
export function frameDirection(a, e) {
  const az = (a * 2 * Math.PI) / IMPOSTOR_AZIMUTHS, el = (IMPOSTOR_ELEVATIONS[e] * Math.PI) / 180;
  return [Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)];
}

/**
 * The four views to blend for a direction (x, y, z) towards the camera in the tree's frame, and
 * their weights: {a: [a0, a1], e: [e0, e1], w: [w00, w10, w01, w11]} (w for (a0, e0), (a1, e0),
 * (a0, e1), (a1, e1); they sum to 1). The azimuth wraps round; the elevation is clamped to the
 * first and last. The shader (props_view.js IMPOSTOR_VERTEX) does the same sums.
 */
export function frameBlend(x, y, z) {
  const n = IMPOSTOR_AZIMUTHS, els = IMPOSTOR_ELEVATIONS;
  const len = Math.hypot(x, y, z) || 1;
  let az = Math.atan2(x / len, z / len) / (2 * Math.PI) * n;
  az = ((az % n) + n) % n;
  const a0 = Math.floor(az) % n, fa = az - Math.floor(az), a1 = (a0 + 1) % n;
  const el = (Math.asin(Math.max(-1, Math.min(1, y / len))) * 180) / Math.PI;
  const step = els[1] - els[0];
  const ef = Math.max(0, Math.min(els.length - 1, (el - els[0]) / step));
  const e0 = Math.min(els.length - 2, Math.floor(ef)), fe = ef - e0;
  return { a: [a0, a1], e: [e0, e0 + 1], w: [(1 - fa) * (1 - fe), fa * (1 - fe), (1 - fa) * fe, fa * fe] };
}

/** Octahedral encoding of a unit vector to [0, 1]^2 (and back: octDecode). */
export function octEncode(x, y, z) {
  const l = Math.abs(x) + Math.abs(y) + Math.abs(z) || 1;
  let u = x / l, v = z / l;
  if (y < 0) {
    const pu = u, pv = v;
    u = (1 - Math.abs(pv)) * (pu >= 0 ? 1 : -1);
    v = (1 - Math.abs(pu)) * (pv >= 0 ? 1 : -1);
  }
  return [u * 0.5 + 0.5, v * 0.5 + 0.5];
}

export function octDecode(eu, ev) {
  const u = eu * 2 - 1, v = ev * 2 - 1;
  let x = u, z = v;
  const y = 1 - Math.abs(u) - Math.abs(v);
  if (y < 0) {
    x = (1 - Math.abs(v)) * (u >= 0 ? 1 : -1);
    z = (1 - Math.abs(u)) * (v >= 0 ? 1 : -1);
  }
  const l = Math.hypot(x, y, z) || 1;
  return [x / l, y / l, z / l];
}

/** Linear 0..1 to an sRGB byte (the transfer function the GPU decodes SRGB8_ALPHA8 with). */
export function linearToSrgbByte(c) {
  const v = c <= 0.0031308 ? 12.92 * Math.max(0, c) : 1.055 * Math.pow(Math.min(1, c), 1 / 2.4) - 0.055;
  return Math.round(Math.min(1, Math.max(0, v)) * 255);
}

/**
 * Per kind, the frame its views are drawn in, from the extent of its model round its centre:
 * `extent` {right, up} the largest |x| and |y| any vertex reaches in any view's image plane
 * (metres from the centre at scale 1). The frame is CELL_W : CELL_H and holds both, with a
 * margin of `pad` (share) so the mipmaps of neighbouring cells never touch the tree. Returns
 * {halfW, halfH} in metres.
 */
export function frameFor(extent, pad = 0.06) {
  const halfH = Math.max(extent.up, (extent.right * CELL_H) / CELL_W) * (1 + pad);
  return { halfW: (halfH * CELL_W) / CELL_H, halfH };
}
