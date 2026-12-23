// The Owl's moving pieces in tank_view.js (#404): what it draws of the model's nodes and how radar_pose.js poses them.
//
// The model (tools/blender/kit/radar.py): hull > mast_1 > mast_2 > mast_3 > mast_4 > turn > panel. Every node is its own pose mesh (one instanced
// pool per piece, as the Kestrel's).

import * as THREE from 'three';
import { STEP, emptyPose, radarPose } from './radar_pose.js';

const CHAIN = Object.freeze(['hull', 'mast_1', 'mast_2', 'mast_3', 'mast_4', 'turn', 'panel']); // each on the one before

const posOf = (p) => new THREE.Vector3().setFromMatrixPosition(p.matrix);

/** The Owl's pieces of one level {pieces: [{name, geometry, at}]} from the hull up, or null when a node is missing (another kind, a stand-in). */
export function radarParts(model) {
  const parts = CHAIN.map((n) => model.parts.find((p) => p.name === n));
  if (!parts.every(Boolean)) return null;
  return { pieces: parts.slice(1).map((p, i) => ({ name: p.name, geometry: p.geometry, at: posOf(p).sub(posOf(parts[i])) })) };
}

/** Every piece's geometry in the order buildRadar makes their nodes (tank_view.js partGeometries), after the hull. */
export const radarGeometries = (a) => a.pieces.map((p) => p.geometry);

/** The pose nodes of one level under `hull`, pushed to `nodes` in radarGeometries' order. Returns {name: mesh, rest: the tubes' heights with the mast up}. */
export function buildRadar(a, hull, nodes, material) {
  const rig = { hull, rest: [] };
  let on = hull;
  for (const p of a.pieces) {
    const m = new THREE.Mesh(p.geometry, material);
    m.position.copy(p.at);
    if (p.name.startsWith('mast_')) rig.rest.push(p.at.y);
    on.add(m);
    on = rig[p.name] = m;
    nodes.push(m);
  }
  return rig;
}

const _in = { unfold: 0, time: 0, heading: 0 };

/**
 * Poses Owl `t` (tank_view.js buildTank: t.radars the rigs of its levels) for `unfold` 0..1 at match time `time`, standing at `heading`. The caller
 * updates the frames. Returns true while the mast moves or the panel turns (a frame is wanted).
 */
export function poseRadar(t, unfold, heading, time) {
  _in.unfold = unfold; _in.time = time; _in.heading = heading;
  const p = radarPose(_in, t.radarPose ??= emptyPose());
  for (const rig of t.radars) {
    for (let k = 0; k < 4; k++) rig[MASTS[k]].position.y = rig.rest[k] - STEP * p.sink;
    rig.turn.rotation.y = -p.yaw; // a heading grows to the right, the model's y turn to the left
    rig.panel.rotation.z = p.tilt; // the pin's axis is z: back is +
  }
  return unfold > 0;
}
const MASTS = Object.freeze(['mast_1', 'mast_2', 'mast_3', 'mast_4']);
