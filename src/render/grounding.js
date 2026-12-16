// Grounding (L5: every tree and rock looks planted), without Three.js so Node tests can import
// it. For each kit prop the props and detail views ask groundingOf() how to set it into the
// ground:
//   - sink: how far the model goes below the drawn surface (sampleHeight, the triangles the
//     terrain draws, so it is the same on slopes). Trees and bushes by a fixed depth, so the
//     downhill side of a trunk and its root flare never end above the ground; stones, pebbles
//     and small boulders by a random 20-40 % of their height (a hash of the prop id).
//   - normal: rocks follow the slope (the model's up turns to the ground normal, damped);
//     trees and bushes stay upright.
//   - band, dark: a darker foot on the model itself, `dark` at the drawn surface fading to
//     nothing `band` metres above it (props_view.js PROP_VERTEX_MAIN). Where standing water or
//     wet mud lies (water_field.js), the band is higher and darker (a wet line), and stones sink
//     deeper, so they read as set into the water film instead of resting on it.
//   - blob: radius (metres at scale 1, or of the model footprint) and darkness of the soft
//     contact-darkening disc on the ground (props_view.js createBlobs). It is ambient occlusion,
//     so it stays in shade; only a low sky visibility in the bake eases it a little.

import { sampleHeight, sampleNormal } from '../world/level.js';
import { buildWaterField, DEPTH_UNIT } from './water_field.js';
import { bakeAt } from './props_layout.js';

// Per kind prefix. sink: metres ([min, max]) or share of the model height (`share`); tilt: how
// much of the slope the model follows (0 upright, 1 fully); band/dark: the darker foot;
// blob: [radius in metres at scale 1 (or `fit`: times the model's half-width), darkness].
export const GROUNDING = [
  ['pine_', { sink: [0.35, 0.5], tilt: 0, band: 0.35, dark: 0.4 }],
  ['palm_', { sink: [0.15, 0.3], tilt: 0, band: 0.35, dark: 0.35 }],
  ['bush_', { share: [0.15, 0.25], tilt: 0, band: 0.2, dark: 0.45, blob: { fit: 1.3, dark: 0.55 } }],
  ['boulder_', { share: [0.15, 0.28], tilt: 0.6, band: 0.18, dark: 0.35, blob: { fit: 1.35, dark: 0.45 } }],
  ['stone_', { share: [0.2, 0.4], tilt: 0.8, band: 0.08, dark: 0.35, blob: { fit: 1.4, dark: 0.4 } }],
  ['pebbles_', { share: [0.25, 0.45], tilt: 1, band: 0.03, dark: 0.3 }], // a scatter: no single blob
  ['rubble_', { share: [0.12, 0.2], tilt: 0.7, band: 0.1, dark: 0.3 }],
];
const WET_DEPTH = -0.03; // metres: the water field this close to standing water counts as wet
const WET_BAND = 0.18; // metres added to the foot band in wet spots
const WET_DARK = 0.55;
const WET_SINK = 0.25; // extra share of the height a stone sinks in wet spots
const BAND_SHARE = 0.2; // rocks: the foot band also grows with the visible height
// The blob is ambient occlusion, not sun shadow: it stays in cast and hill shade and only eases
// off where the bake's sky visibility is low (in a hollow, under an overhang), which is dark already.
const BLOB_SKY = 0.7; // share of the blob's darkness kept at sky visibility 0

const fields = new WeakMap();

/** The water depth (metres, negative: dry) at the node nearest (x, z), or -1 without ground data. */
export function waterDepthAt(level, x, z) {
  if (!level.ground) return -1;
  if (!fields.has(level)) {
    let f = null;
    try { f = buildWaterField(level); } catch { f = null; }
    fields.set(level, f);
  }
  const f = fields.get(level);
  if (!f) return -1;
  const h = level.height;
  const i = Math.min(h.nx - 1, Math.max(0, Math.round((x - level.minX) / h.cell)));
  const j = Math.min(h.nz - 1, Math.max(0, Math.round((z - level.minZ) / h.cell)));
  // The encoded depth, as the ground shader reads it: off the mud it is capped well below
  // zero. (The raw `depth` is only relative to mud nearby and is positive in any dip next to
  // mud, which flagged dry stones by a tor as wet: darker, sunk deeper.)
  return (f.data[(j * h.nx + i) * 2] - 128) * DEPTH_UNIT;
}

function hash01(id, salt) {
  let h = (Math.imul(id | 0, 0x9e3779b1) ^ Math.imul(salt, 0x85ebca6b)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) >>> 0;
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39) >>> 0;
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

/**
 * How to set prop `p` into the ground. `model` {height, halfWidth} at scale 1 (metres).
 * Returns {surface, y, normal: {x, y, z}|null, band, dark, wet, blob: [x, z, radius, darkness]|null}:
 * `surface` the drawn ground height at the foot, `y` where the model's origin goes.
 */
export function groundingOf(level, p, model = { height: 1, halfWidth: 0.5 }) {
  const surface = sampleHeight(level, p.x, p.z);
  const spec = GROUNDING.find(([prefix]) => p.kind.startsWith(prefix))?.[1];
  if (!spec) return { surface, y: p.y, normal: null, band: 0, dark: 0, wet: false, blob: null };
  const wet = waterDepthAt(level, p.x, p.z) > WET_DEPTH;
  const u = hash01(p.id, 7);
  let sink;
  if (spec.share) sink = model.height * p.scale * Math.min(0.7, spec.share[0] + (spec.share[1] - spec.share[0]) * u + (wet ? WET_SINK : 0));
  else sink = spec.sink[0] + (spec.sink[1] - spec.sink[0]) * u;
  let normal = null;
  if (spec.tilt > 0) {
    const n = sampleNormal(level, p.x, p.z);
    const t = spec.tilt;
    const x = n.x * t, z = n.z * t, y = 1 - t + n.y * t, l = Math.hypot(x, y, z);
    normal = { x: x / l, y: y / l, z: z / l };
  }
  let blob = null;
  if (spec.blob) {
    const b = bakeAt(level, p.x, p.z);
    const shade = BLOB_SKY + (1 - BLOB_SKY) * b.sky;
    blob = [p.x, p.z, model.halfWidth * spec.blob.fit * p.scale, spec.blob.dark * shade];
  }
  return {
    surface, y: surface - sink, normal, wet, blob,
    band: spec.band + (spec.share ? BAND_SHARE * model.height * p.scale : 0) + (wet ? WET_BAND : 0),
    dark: wet ? Math.max(spec.dark, WET_DARK) : spec.dark,
  };
}
