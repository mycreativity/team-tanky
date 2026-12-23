// The Owl's moving pieces in tank_view.js (#404): what it draws of the model's nodes and how radar_pose.js poses them.
//
// The model (tools/blender/kit/radar.py): hull > mast_1 > mast_2 > mast_3 > mast_4 > turn > panel. Every node is its own pose mesh (one instanced
// pool per piece, as the Kestrel's). Each costs draw calls of its own however many Owls there are, so the medium and the far model carry tubes 1 and 2
// together, and 3 and 4, and the far one the turntable on the last tube (radar.py CARRIED): those nodes are empty and have no pool.

import * as THREE from 'three';
import { MAST_X, PIN_Z, STEP, TOP, emptyPose, radarPose } from './radar_pose.js';

const CHAIN = Object.freeze(['hull', 'mast_1', 'mast_2', 'mast_3', 'mast_4', 'turn', 'panel']); // each on the one before

const ALWAYS = Object.freeze(['hull', 'mast_2', 'mast_4', 'panel']); // with a mesh in every level
const PIVOTS = Object.freeze({ mast_1: TOP + STEP, mast_3: TOP + 3 * STEP, turn: PIN_Z }); // the heights of the nodes that may be empty

const posOf = (p) => new THREE.Vector3().setFromMatrixPosition(p.matrix);

/** The Owl's pieces of one level {pieces: [{name, geometry (null: an empty node), at}]} from the hull up, or null when a node is missing (another kind, a stand-in). */
export function radarParts(model) {
  const found = CHAIN.map((n) => model.parts.find((p) => p.name === n));
  if (!ALWAYS.every((n) => found[CHAIN.indexOf(n)])) return null;
  const at = found.map((p, i) => (p ? posOf(p) : new THREE.Vector3(MAST_X, PIVOTS[CHAIN[i]], 0)));
  return { pieces: CHAIN.slice(1).map((name, i) => ({ name, geometry: found[i + 1]?.geometry ?? null, at: at[i + 1].clone().sub(at[i]) })) };
}

/** Every piece's geometry in the order buildRadar makes their nodes (tank_view.js partGeometries), after the hull. */
export const radarGeometries = (a) => a.pieces.flatMap((p) => p.geometry ?? []);

/** The pose nodes of one level under `hull`, pushed to `nodes` in radarGeometries' order. Returns {name: mesh, rest: the tubes' heights with the mast up}. */
export function buildRadar(a, hull, nodes, material) {
  const rig = { hull, rest: [] };
  let on = hull;
  for (const p of a.pieces) {
    const m = p.geometry ? new THREE.Mesh(p.geometry, material) : new THREE.Object3D();
    m.position.copy(p.at);
    if (p.name.startsWith('mast_')) rig.rest.push(p.at.y);
    on.add(m);
    on = rig[p.name] = m;
    if (p.geometry) nodes.push(m);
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
