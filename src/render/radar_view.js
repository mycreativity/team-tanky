// The Owl's moving pieces in tank_view.js (#404): what it draws of the model's nodes and how radar_pose.js poses them.
//
// The model (tools/blender/kit/radar.py): hull > mast_1 > mast_2 > mast_3 > mast_4 > turn > panel > wing_l, wing_r. Every node is its own pose mesh (one
// instanced pool per piece, as the Kestrel's). Each costs draw calls of its own however many Owls there are. So the wings are one geometry, the right one
// turned half round about the forward axis (one pool with two places, tank_view.js lookFor), and the medium and the far model carry tubes and the
// turntable on another tube (radar.py CARRIED): those nodes are empty and have no pool.

import * as THREE from 'three';
import { FOLD, HINGE_X, HINGE_Y, MAST_X, PIN_Z, STEP, TOP, emptyPose, radarPose } from './radar_pose.js';

const PARENT = Object.freeze({ mast_1: 'hull', mast_2: 'mast_1', mast_3: 'mast_2', mast_4: 'mast_3', turn: 'mast_4', panel: 'turn', wing_l: 'panel', wing_r: 'panel' });
const ORDER = Object.freeze(Object.keys(PARENT)); // parents before their children
const ALWAYS = Object.freeze(['hull', 'mast_4', 'panel', 'wing_l', 'wing_r']); // with a mesh in every level
/** The nodes' places in the hull's frame, everything at 0 (x forward, y up, z to the right). */
const PIVOTS = Object.freeze({ hull: [0, 0, 0], ...Object.fromEntries([1, 2, 3, 4].map((k) => [`mast_${k}`, [MAST_X, TOP + k * STEP, 0]])), turn: [MAST_X, PIN_Z, 0], panel: [MAST_X, PIN_Z, 0],
  wing_l: [MAST_X + HINGE_X, PIN_Z, -HINGE_Y], wing_r: [MAST_X + HINGE_X, PIN_Z, HINGE_Y] });

/** The Owl's pieces of one level {pieces: [{name, parent, geometry (null: an empty node), at}]}, or null when a node is missing (another kind, a stand-in). */
export function radarParts(model) {
  const found = (n) => model.parts.find((p) => p.name === n);
  if (!ALWAYS.every(found)) return null;
  return { pieces: ORDER.map((name) => ({ name, parent: PARENT[name], geometry: found(name)?.geometry ?? null, at: new THREE.Vector3(...PIVOTS[name]).sub(new THREE.Vector3(...PIVOTS[PARENT[name]])) })) };
}

/** Every piece's geometry in the order buildRadar makes their nodes (tank_view.js partGeometries), after the hull; the wings' twice. */
export const radarGeometries = (a) => a.pieces.flatMap((p) => p.geometry ?? []);

/** The pose nodes of one level under `hull`, pushed to `nodes` in radarGeometries' order. Returns {name: mesh, rest: the tubes' heights with the mast up}. */
export function buildRadar(a, hull, nodes, material) {
  const rig = { hull, rest: [] };
  for (const p of a.pieces) {
    const m = p.geometry ? new THREE.Mesh(p.geometry, material) : new THREE.Object3D();
    m.position.copy(p.at);
    if (p.name.startsWith('mast_')) rig.rest.push(p.at.y);
    if (p.name === 'wing_r') m.rotation.x = Math.PI; // the left wing's mesh
    rig[p.parent].add(m);
    rig[p.name] = m;
    if (p.geometry) nodes.push(m);
  }
  return rig;
}

const _in = { unfold: 0, time: 0, heading: 0 };

/**
 * Poses Owl `t` (tank_view.js buildTank: t.radars the rigs of its levels) for `unfold` 0..1 at match time `time`, standing at `heading`. The caller
 * updates the frames. `still`: one remembered under the fog, which keeps the pose it was last seen in. Returns true while the mast moves or the panel turns (a frame is wanted).
 */
export function poseRadar(t, unfold, heading, time, still = false) {
  if (still && t.radarPose) return false;
  _in.unfold = unfold; _in.time = time; _in.heading = heading;
  const p = radarPose(_in, t.radarPose ??= emptyPose());
  for (const rig of t.radars) {
    for (let k = 0; k < 4; k++) rig[MASTS[k]].position.y = rig.rest[k] - STEP * p.sink;
    rig.turn.rotation.y = -p.yaw; // a heading grows to the right, the model's y turn to the left
    rig.panel.rotation.z = p.tilt; // the pin's axis is z: back is +
    rig.wing_l.rotation.y = rig.wing_r.rotation.y = -FOLD * (1 - p.wing); // the right one's half turn mirrors it
  }
  return unfold > 0 && !still;
}
const MASTS = Object.freeze(['mast_1', 'mast_2', 'mast_3', 'mast_4']);
