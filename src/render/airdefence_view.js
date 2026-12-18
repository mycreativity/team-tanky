// The Mantis' moving pieces in tank_view.js (#246): what it draws of the model's nodes and how airdefence_pose.js poses them.
//
// The model (tools/blender/kit/airdefence.py) is a truck with a trailer: hull > radar_yaw > radar_mast > radar, radar_yaw > mast_lift; hull > trailer >
// leg_<fl|fr|rl|rr> > foot_*, trailer > turret > gun, turret > lift. Every node is its own pose mesh (one instanced pool per piece, as the Mule's arms);
// the turret is posed here, not by tank_view's turret pivot, since it sits on the trailer. The nodes carry no rotation of their own but the two lifting
// cylinders (lift, mast_lift), whose angle and stretch the pose gives whole.

import * as THREE from 'three';
import { airDefencePose, emptyPose, kickOf, KICK, RADAR_TURN } from './airdefence_pose.js';

const PARENT = Object.freeze({
  radar_yaw: 'hull', radar_mast: 'radar_yaw', radar: 'radar_mast', mast_lift: 'radar_yaw', trailer: 'hull',
  leg_fl: 'trailer', leg_fr: 'trailer', leg_rl: 'trailer', leg_rr: 'trailer',
  foot_fl: 'leg_fl', foot_fr: 'leg_fr', foot_rl: 'leg_rl', foot_rr: 'leg_rr',
  turret: 'trailer', gun: 'turret', lift: 'turret',
});
const ORDER = Object.keys(PARENT); // parents before their children
const TRAILER_EASE = 1.6; // 1/s: how fast the trailer follows the truck's heading (its bend in a turn)
export const AA_KICK_TIME = KICK.time;

const posOf = (p) => new THREE.Vector3().setFromMatrixPosition(p.matrix);

/** The Mantis' pieces of one level {pieces: [{name, parent, geometry, at, quaternion, scale}]} in ORDER, or null when a node is missing (a stand-in). */
export function airDefenceParts(model) {
  const find = (n) => model.parts.find((p) => p.name === n) ?? null;
  if (!find('hull') || !ORDER.every((n) => find(n))) return null;
  const pieces = ORDER.map((name) => {
    const p = find(name), parent = PARENT[name];
    const at = posOf(p).sub(posOf(find(parent)));
    const q = new THREE.Quaternion(), s = new THREE.Vector3();
    p.matrix.decompose(new THREE.Vector3(), q, s);
    return { name, parent, geometry: p.geometry, at, quaternion: q, scale: s };
  });
  return { pieces };
}

/** Every piece's geometry in the order buildAirDefence makes their nodes (tank_view.js partGeometries), after the hull. */
export const airDefenceGeometries = (a) => a.pieces.map((p) => p.geometry);

/** The pose nodes of one level under `hull`, pushed to `nodes` in airDefenceGeometries' order. Returns {name: mesh} with each piece's rest place. */
export function buildAirDefence(a, hull, nodes, material) {
  const rig = { hull };
  for (const p of a.pieces) {
    const m = new THREE.Mesh(p.geometry, material);
    m.position.copy(p.at);
    m.quaternion.copy(p.quaternion);
    m.scale.copy(p.scale);
    m.userData.at = p.at;
    rig[p.parent].add(m);
    rig[p.name] = m;
    nodes.push(m);
  }
  return rig;
}

const _pose = emptyPose(), _in = {};
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/**
 * Poses Mantis `t` (tank_view.js buildTank: t.aa the rigs of its levels) for unit `u`: `unfold` 0..1, the sim's `heading` and `turret` (rad, world),
 * `dt` s on, `wall` the wall clock (s). The trailer lags the truck in a turn, the radar turns while it stands deployed (not in a Bat's dark circle: `t.dark`, issue #264), a launch (t.aaShotAt) kicks
 * the launcher. The caller updates the frames.
 */
export function poseAirDefence(t, unfold, heading, turret, dt, wall) {
  const yaw = -heading; // the model's turn about y
  if (t.trailerYaw === undefined) t.trailerYaw = yaw;
  t.trailerYaw = yaw + wrap(t.trailerYaw - yaw) * Math.exp(-TRAILER_EASE * dt);
  const bend = wrap(t.trailerYaw - yaw);
  if (unfold >= 1 && !t.dark) t.radarTurn = ((t.radarTurn ?? 0) + dt * 2 * Math.PI / RADAR_TURN) % (2 * Math.PI);
  _in.unfold = unfold;
  _in.bend = bend;
  _in.launcher = wrap(-turret - yaw - bend); // the launcher's turn on the trailer
  _in.radar = t.radarTurn ?? 0;
  _in.sinceLaunch = t.aaShotAt ? wall - t.aaShotAt : undefined;
  const p = airDefencePose(_in, _pose);
  for (const rig of t.aa) {
    for (const name of ORDER) {
      const m = rig[name], q = p[name], at = m.userData.at;
      m.position.set(at.x + q.dx, at.y + q.dy, at.z);
      if (name === 'lift' || name === 'mast_lift') { m.rotation.set(0, 0, q.z); m.scale.set(q.sx, 1, 1); } // the cylinders: angle and stretch whole
      else m.rotation.set(0, q.y, q.z, 'YZX');
    }
  }
  return kickOf(_in.sinceLaunch) > 0 || (unfold > 0 && unfold < 1); // it moves by itself (the radar turns in any frame drawn: it alone keeps no frames coming)
}
