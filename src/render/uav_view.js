// The Kestrel's moving pieces in tank_view.js (#263): what it draws of the model's nodes and how uav_pose.js poses them.
//
// The model (tools/blender/kit/uav.py): hull > bank_l > drone_1, drone_3; hull > bank_r > drone_2, drone_4. Every node is its own pose mesh (one
// instanced pool per piece, as the Mantis' and the Mule's): the banks turn about x at their hinges, a drone that has left its cell is drawn at
// HIDE scale (the pools keep a slot per piece; a vanishing scale draws nothing).

import * as THREE from 'three';
import { DRONES, emptyPose, uavPose } from './uav_pose.js';

const PARENT = Object.freeze({ bank_l: 'hull', bank_r: 'hull', drone_1: 'bank_l', drone_3: 'bank_l', drone_2: 'bank_r', drone_4: 'bank_r' });
const ORDER = Object.keys(PARENT); // parents before their children
const HIDE = 1e-4;

const posOf = (p) => new THREE.Vector3().setFromMatrixPosition(p.matrix);

/** The Kestrel's pieces of one level {pieces: [{name, parent, geometry, at}]} in ORDER, or null when a node is missing (another kind, a stand-in). */
export function uavParts(model) {
  const find = (n) => model.parts.find((p) => p.name === n) ?? null;
  if (!find('hull') || !ORDER.every((n) => find(n))) return null;
  return { pieces: ORDER.map((name) => ({ name, parent: PARENT[name], geometry: find(name).geometry, at: posOf(find(name)).sub(posOf(find(PARENT[name]))) })) };
}

/** Every piece's geometry in the order buildUav makes their nodes (tank_view.js partGeometries), after the hull. */
export const uavGeometries = (a) => a.pieces.map((p) => p.geometry);

/** The pose nodes of one level under `hull`, pushed to `nodes` in uavGeometries' order. Returns {name: mesh}. */
export function buildUav(a, hull, nodes, material) {
  const rig = { hull };
  for (const p of a.pieces) {
    const m = new THREE.Mesh(p.geometry, material);
    m.position.copy(p.at);
    rig[p.parent].add(m);
    rig[p.name] = m;
    nodes.push(m);
  }
  return rig;
}

const _pose = emptyPose(), _in = { unfold: 0, aboard: 4 };

/**
 * Poses Kestrel `t` (tank_view.js buildTank: t.uavs the rigs of its levels) for `unfold` 0..1 and `aboard` drones in the rack. The caller updates
 * the frames. Returns true while the rack moves (a frame is wanted).
 */
export function poseUav(t, unfold, aboard) {
  _in.unfold = unfold; _in.aboard = aboard;
  const p = uavPose(_in, _pose);
  for (const rig of t.uavs) {
    rig.bank_l.rotation.x = p.bank_l;
    rig.bank_r.rotation.x = p.bank_r;
    for (let i = 0; i < DRONES.length; i++) rig[DRONES[i]].scale.setScalar(p.show[i] ? 1 : HIDE);
  }
  return unfold > 0 && unfold < 1;
}
