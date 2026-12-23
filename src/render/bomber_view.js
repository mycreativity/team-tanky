// The Condor's moving pieces in tank_view.js (#375): what it draws of the model's nodes and how bomber_pose.js poses them.
//
// The model (tools/blender/kit/bomber.py): hull > rail > drone; hull > ram_cylinder; hull > ram_rod. Every node is its own pose mesh (one instanced
// pool per piece, as the Kestrel's). A drone that has left the rail is switched off (userData.off): the pools skip it, so an empty truck costs a
// piece less. In the air drone_view.js draws it.

import * as THREE from 'three';
import { bomberPose, emptyPose } from './bomber_pose.js';

const PARENT = Object.freeze({ rail: 'hull', drone: 'rail', ram_cylinder: 'hull', ram_rod: 'hull' });
const ORDER = Object.keys(PARENT); // parents before their children

const posOf = (p) => new THREE.Vector3().setFromMatrixPosition(p.matrix);

/** The Condor's pieces of one level {pieces: [{name, parent, geometry, at}]} in ORDER, or null when a node is missing (another kind, a stand-in). */
export function bomberParts(model) {
  const find = (n) => model.parts.find((p) => p.name === n) ?? null;
  if (!find('hull') || !ORDER.every((n) => find(n))) return null;
  return { pieces: ORDER.map((name) => ({ name, parent: PARENT[name], geometry: find(name).geometry, at: posOf(find(name)).sub(posOf(find(PARENT[name]))) })) };
}

/** Every piece's geometry in the order buildBomber makes their nodes (tank_view.js partGeometries), after the hull. */
export const bomberGeometries = (a) => a.pieces.map((p) => p.geometry);

/** The pose nodes of one level under `hull`, pushed to `nodes` in bomberGeometries' order. Returns {name: mesh}. */
export function buildBomber(a, hull, nodes, material) {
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

const _pose = emptyPose(), _in = { unfold: 0, aboard: 1 };

/**
 * Poses Condor `t` (tank_view.js buildTank: t.bombers the rigs of its levels) for `unfold` 0..1 and `aboard` 1 or 0. The caller updates the
 * frames. Returns true while the rail moves (a frame is wanted).
 */
export function poseBomber(t, unfold, aboard) {
  _in.unfold = unfold; _in.aboard = aboard;
  const p = bomberPose(_in, _pose);
  for (const rig of t.bombers) {
    rig.rail.rotation.z = p.rail;
    rig.ram_cylinder.rotation.z = p.ram;
    rig.ram_rod.rotation.z = p.ram;
    rig.ram_rod.position.x = p.headX;
    rig.ram_rod.position.y = p.headY;
    rig.drone.userData.off = !p.drone;
  }
  return unfold > 0 && unfold < 1;
}
