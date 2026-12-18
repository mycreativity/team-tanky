// The Bat's moving pieces in tank_view.js (#264): what it draws of the model's nodes and how jammer_pose.js poses them.
//
// The model (tools/blender/kit/jammer.py): hull > splay_l > mast_l > coil_l and hull > splay_r > mast_r > coil_r, plus the static turret (a roof
// vent) and gun (the GPS aerial), which never move and are merged into the hull's geometry. Every moving node is its own pose mesh (one
// instanced pool per piece, as the Kestrel's): the splays lean about x, the masts rise about z, the coils ride on the masts.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { MAST_UP, SPLAY, WRECK, jammerPose, emptyPose } from './jammer_pose.js';

const PARENT = Object.freeze({ splay_l: 'hull', mast_l: 'splay_l', coil_l: 'mast_l', splay_r: 'hull', mast_r: 'splay_r', coil_r: 'mast_r' });
const ORDER = Object.keys(PARENT); // parents before their children
const STATIC = ['turret', 'gun'];

const posOf = (p) => new THREE.Vector3().setFromMatrixPosition(p.matrix);

/** The Bat's pieces of one level {hull, pieces: [{name, parent, geometry, at}]} in ORDER, or null when a node is missing (another kind, a stand-in). */
export function jammerParts(model) {
  const find = (n) => model.parts.find((p) => p.name === n) ?? null;
  if (![...ORDER, ...STATIC, 'hull'].every(find)) return null;
  const hull = mergeStatic([find('hull'), ...STATIC.map(find)]);
  return { hull, pieces: ORDER.map((name) => ({ name, parent: PARENT[name], geometry: find(name).geometry, at: posOf(find(name)).sub(posOf(find(PARENT[name]))) })) };
}

/** The hull with the vent and the aerial in it (they never move): turret and gun carry their node frames, the hull is already in the vehicle's. */
function mergeStatic(list) {
  return mergeGeometries(list.map((p, i) => (i ? p.geometry.clone().applyMatrix4(p.matrix) : p.geometry)));
}

/** Every piece's geometry in the order buildJammer makes their nodes (tank_view.js partGeometries), after the hull. */
export const jammerGeometries = (a) => a.pieces.map((p) => p.geometry);

/** The pose nodes of one level under `hull`, pushed to `nodes` in jammerGeometries' order. Returns {name: mesh}. */
export function buildJammer(a, hull, nodes, material) {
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

const _pose = emptyPose();

function set(rig, side, rise, lean) {
  rig['splay_' + side].rotation.x = (side === 'l' ? -lean : lean);
  rig['mast_' + side].rotation.z = rise;
}

/** Poses every level's rig of Bat `t` (t.jammers) for `unfold` 0..1. The caller updates the frames. Returns true while the masts move. */
export function poseJammer(t, unfold) {
  const p = jammerPose(unfold, _pose);
  for (const rig of t.jammers) { set(rig, 'l', p.rise, p.lean); set(rig, 'r', p.rise, p.lean); }
  return unfold > 0 && unfold < 1;
}

/** A Bat's wreck: the left mast up and leaning, the right one folded. */
export function poseJammerWreck(t) {
  for (const rig of t.jammers) { set(rig, 'l', WRECK.left.rise, WRECK.left.lean); set(rig, 'r', WRECK.right.rise, WRECK.right.lean); }
}

export { MAST_UP, SPLAY };
