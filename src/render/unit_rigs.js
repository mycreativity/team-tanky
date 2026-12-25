// The Heron's, the Rhino's and the Bear's moving parts in tank_view.js (#179 howitzer, #180 breaker, #433 superheavy): which nodes of their models are drawn on their own, and
// what moves them in the match. The poses themselves are howitzer_pose.js, breaker_pose.js and bear_pose.js (pure, shared with the kit and the tests).
//
// Nodes (tools/blender/kit/tracked_units.py UNITS): hull > turret > gun > barrel, and on the hull the Heron's travel_lock and spade, the Rhino's blade
// (the ram) and blade_lift (its cylinders, which turn and stretch). Each is a mesh of its own in tank_view.js's pools: hull, turret, gun, barrel and the
// two hull pieces, six draws per kind, side and level. Both kinds are at most two a side (kinds.js max), so this is a fixed handful of draws.
// The Bear has hull > turret > gun (the barrel, which slides in the turret's shield) and turret > roof_gun: four draws, one a side.
// A model without these nodes (the stand-in boxes) is drawn as any tank: hull and turret with the gun merged.
//
// The state comes from what every page has (no field of its own on the wire): the unit's own movement between frames, the turret's angle,
// its shot events (when, how steep, at what) and the 'felled' events in front of it; offline also
// the sim's `target` where the unit carries it.
//   Heron: `ready` (gun out of its travel lock, lock folded down) goes to 1 while it is engaged: a target, or a shot within ENGAGED s; the
//          spade drops only once it has also stood still for STILL s (the design page: firing while driving, lock down and spade up).
//          The gun takes the elevation of its last shot (the shell's launch direction); the barrel recoils and the hull rocks on each shot.
//   Rhino: the ram goes down while it shoots at a building, up while it fells pines (breaker_pose.js ramTarget), at its
//          RAM_SPEED; the gun takes its last shot's elevation (over the gun floor) and the barrel recoils.
//   Bear:  the gun recoils on a shot of the large gun (one without `roof`); the roof gun points where the sim says (bear_pose.js roofAngle).

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { howitzerPose, emptyPose as emptyHeron, recoilOf as heronRecoil, SPADE_DOWN, RECOIL as HERON_RECOIL } from './howitzer_pose.js';
import { breakerPose, emptyPose as emptyRhino, ramTarget, ramStep, RAM, RECOIL as RHINO_RECOIL } from './breaker_pose.js';
import { recoilOf as bearRecoil, roofAngle, RECOIL as BEAR_RECOIL } from './bear_pose.js';
import { isBuildingId } from '../sim/structures.js';

/** The kinds with a rig, and the nodes on the hull that move (besides turret, gun and barrel). */
export const RIGS = { howitzer: ['travel_lock', 'spade'], breaker: ['blade', 'blade_lift'], superheavy: [] };
const ROOF = 'roof_gun'; // the Bear's own node on the turret
export const RIG_KINDS = new Set(Object.keys(RIGS));

export const ENGAGED = 12; // s after its last shot a Heron stays ready to fire (its reload is 7 s)
export const STILL = 0.6; // s a Heron stands still before the spade drops
export const READY_TIME = 2.5; // s from driving to ready to fire (the lock folds, the gun lifts) and back
export const SPADE_TIME = 1.2; // s the spade takes to swing down or up
export const MOVING = 0.6; // m/s over which a unit counts as driving (its drawn position between frames)
export const GUN_RATE = 0.6; // rad/s the gun lifts or drops to its next elevation
export const AIM_HOLD = 6; // s a Rhino's gun keeps its last shot's elevation before it drops back to level
export const BREAK_HOLD = 8; // s after a shot at a building the Rhino keeps its ram down (its reload is 3.5 s)
export const PINE_HOLD = 1.5; // s after a pine fell in front of it the Rhino keeps its ram raised
export const PINE_REACH = 9; // m from the Rhino's centre, ahead of it, within which a felled pine counts as its own
const HERON_DEFAULT_GUN = 0.35; // rad: the gun's elevation while it is engaged before its first shot shows the angle

const at = (p) => new THREE.Vector3().setFromMatrixPosition(p.matrix);

/**
 * The parts of a rigged kind's level, or null (not a rig kind, or a model without the nodes): {turret, gun: {geometry, at}, barrel: {geometry, at},
 * pieces: [{name, geometry, at, rotation, scale}], rest}. `at` is in the parent's frame (gun in the turret's, barrel in the gun's, the pieces in the hull's);
 * a piece's rest rotation (about z) and stretch (x) are its node's (the Rhino's blade_lift is turned and stretched in the model). `rest` is the turret, gun
 * and barrel merged in the turret's frame, for the bounds. The Bear has no barrel (null) but a `roof` {geometry, at}, in the turret's frame.
 */
export function rigParts(model, kind) {
  const names = RIGS[kind];
  if (!names || !model) return null;
  const find = (n) => model.parts.find((p) => p.name === n) ?? null;
  const turret = find('turret'), gun = find('gun'), barrel = find('barrel'), pieces = names.map(find);
  if (kind === 'superheavy') {
    const roof = find(ROOF);
    if (!turret || !gun || !roof) return null;
    const g = { geometry: gun.geometry, at: at(gun).sub(at(turret)) }, o = { geometry: roof.geometry, at: at(roof).sub(at(turret)) };
    const rest = mergeGeometries([turret.geometry, ...[g, o].map((p) => p.geometry.clone().translate(p.at.x, p.at.y, p.at.z))]);
    rest.computeBoundingBox();
    return { turret: turret.geometry, gun: g, barrel: null, roof: o, pieces: [], rest };
  }
  if (!turret || !gun || !barrel || pieces.some((p) => !p)) return null;
  const tAt = at(turret), gAt = at(gun), bAt = at(barrel);
  const q = new THREE.Quaternion(), s = new THREE.Vector3(), e = new THREE.Euler(), v = new THREE.Vector3();
  const rest = mergeGeometries([turret.geometry, gun.geometry.clone().translate(gAt.x - tAt.x, gAt.y - tAt.y, gAt.z - tAt.z), barrel.geometry.clone().translate(bAt.x - tAt.x, bAt.y - tAt.y, bAt.z - tAt.z)]);
  rest.computeBoundingBox();
  return {
    turret: turret.geometry,
    gun: { geometry: gun.geometry, at: gAt.clone().sub(tAt) },
    barrel: { geometry: barrel.geometry, at: bAt.clone().sub(gAt) },
    pieces: pieces.map((p) => { p.matrix.decompose(v, q, s); e.setFromQuaternion(q); return { name: p.name, geometry: p.geometry, at: at(p), rotation: e.z, scale: s.x }; }),
    rest,
  };
}

/** The rig's geometries in the order buildRig makes its nodes (tank_view.js partGeometries): after hull and turret, the gun, the barrel or the roof gun, the pieces. */
export function rigGeometries(r) {
  return [r.gun.geometry, (r.barrel ?? r.roof).geometry, ...r.pieces.map((p) => p.geometry)];
}

/** The pose nodes of one level: the gun under `top` (the turret), the barrel under the gun (the Bear's roof gun under the turret), the pieces under `hull`; pushed to `nodes` in rigGeometries' order. */
export function buildRig(r, hull, top, nodes, material) {
  const mesh = (geometry, parent, p) => { const o = new THREE.Mesh(geometry, material); o.position.copy(p); parent.add(o); nodes.push(o); return o; };
  const gun = mesh(r.gun.geometry, top, r.gun.at);
  if (r.roof) return { hull, top, gun, gunX: r.gun.at.x, roof: mesh(r.roof.geometry, top, r.roof.at) };
  const barrel = mesh(r.barrel.geometry, gun, r.barrel.at);
  const pieces = {};
  for (const p of r.pieces) {
    const o = mesh(p.geometry, hull, p.at);
    o.rotation.z = p.rotation; o.scale.x = p.scale;
    pieces[p.name] = o;
  }
  return { hull, top, gun, barrel, barrelX: r.barrel.at.x, pieces };
}

/** A tank's rig state (one per tank, reused): see the header. */
export function createRigState() {
  return { ready: 0, spade: 0, gun: 0, gunTo: 0, ram: RAM.drive, shotAt: -Infinity, aimAt: -Infinity, buildingAt: -Infinity, pineAt: -Infinity, still: 0, speed: 0, roof: 0, pose: null };
}

/** What a shot event `e` of this unit tells its rig: when, how steep (the shell's launch direction), and whether at a building. `now` wall seconds. */
export function rigShot(s, e, now) {
  if (e.roof) return; // the Bear's small gun: only the large one slides back
  s.shotAt = now;
  if (e.to) {
    const dx = e.to.x - e.x, dz = e.to.z - e.z, dy = e.to.y - e.y + 4 * (e.arc ?? 0);
    s.gunTo = Math.atan2(dy, Math.hypot(dx, dz) || 1);
    s.aimAt = now;
  }
  if (isBuildingId(e.target)) s.buildingAt = now;
}

/** A 'felled' pine at (x, z), ahead of a Rhino at (ux, uz) facing `heading` (sim: atan2(dz, dx)) within PINE_REACH: its ram goes up. */
export function rigFelled(s, ux, uz, heading, x, z, now) {
  const dx = x - ux, dz = z - uz;
  if (Math.hypot(dx, dz) <= PINE_REACH && dx * Math.cos(heading) + dz * Math.sin(heading) > -1) s.pineAt = now;
}

const approach = (v, to, step) => v + Math.max(-step, Math.min(step, to - v));
const _bear = { turret: 0, gunBack: 0, roof: 0 }; // read at once by poseRigs
const _heron = emptyHeron(), _rhino = emptyRhino();
const _hIn = { ready: 0, turret: 0, gun: 0, sinceShot: undefined }, _rIn = { turret: 0, gun: 0, ram: 0, sinceShot: undefined }, _ram = { breaking: false, pines: false };

/**
 * Steps the state `s` of a unit `u` of `kind` by `dt` s at wall time `now`: `speed` its drawn speed (m/s), `turret` the turret against the hull (rad,
 * + to the left: the model's frame), `alpha` how far the page is between the sim's last two steps, `aim` the turret's sim angle as drawn. Returns whether anything still moves (the view keeps drawing).
 */
export function stepRig(s, kind, u, speed, turret, dt, now, alpha = 1, aim = 0) {
  if (kind === 'superheavy') {
    s.roof = -(roofAngle(u, alpha, aim) - aim);
    s.pose = _bear; _bear.turret = turret; _bear.gunBack = BEAR_RECOIL.back * bearRecoil(now - s.shotAt); _bear.roof = s.roof;
    return now - s.shotAt < BEAR_RECOIL.time;
  }
  s.speed = speed;
  s.still = speed > MOVING ? 0 : s.still + dt;
  let busy = false;
  if (kind === 'howitzer') {
    const engaged = (u.target ?? -1) >= 0 || now - s.shotAt < ENGAGED;
    const ready = approach(s.ready, engaged ? 1 : 0, dt / READY_TIME), spade = approach(s.spade, engaged && s.still >= STILL ? 1 : 0, dt / SPADE_TIME);
    const gunTo = engaged ? (s.aimAt > -Infinity ? s.gunTo : HERON_DEFAULT_GUN) : 0;
    const gun = approach(s.gun, gunTo, GUN_RATE * dt);
    busy = ready !== s.ready || spade !== s.spade || gun !== s.gun || now - s.shotAt < HERON_RECOIL.time;
    s.ready = ready; s.spade = spade; s.gun = gun;
    _hIn.ready = ready; _hIn.turret = turret; _hIn.gun = gun; _hIn.sinceShot = now - s.shotAt;
    s.pose = howitzerPose(_hIn, _heron);
    s.pose.spade.z = SPADE_DOWN * spade * spade * (3 - 2 * spade); // the spade by standstill, not by `ready` (see the header)
    const kick = heronRecoil(now - s.shotAt); // a shot before it is ready (the first one, seen only by its shot event) recoils too: howitzerPose kicks only at ready 1
    s.pose.barrel.dx = -HERON_RECOIL.back * kick;
    s.pose.hull.z = HERON_RECOIL.nod * kick * Math.cos(s.pose.turret.y) * spade; // the hull rocks on its spade, not on its tracks
  } else {
    _ram.breaking = isBuildingId(u.target) || (now - s.buildingAt < BREAK_HOLD && s.still > 0); // (a shot at a building holds the ram down until it drives off)
    _ram.pines = now - s.pineAt < PINE_HOLD;
    const ram = ramStep(s.ram, ramTarget(_ram), dt);
    const gun = approach(s.gun, now - s.aimAt < AIM_HOLD ? s.gunTo : 0, GUN_RATE * dt);
    busy = ram !== s.ram || gun !== s.gun || now - s.shotAt < RHINO_RECOIL.time;
    s.ram = ram; s.gun = gun;
    _rIn.turret = turret; _rIn.gun = gun; _rIn.ram = ram; _rIn.sinceShot = now - s.shotAt;
    s.pose = breakerPose(_rIn, _rhino);
  }
  return busy;
}

/** Puts the pose of `s` (stepRig) on the rig's nodes of every level (`rigs`, buildRig); the caller updates the frames. */
export function poseRigs(rigs, kind, s) {
  const p = s.pose;
  if (!p) return;
  for (let k = 0; k < rigs.length; k++) {
    const r = rigs[k];
    if (kind === 'superheavy') { r.top.rotation.y = p.turret; r.gun.position.x = r.gunX - p.gunBack; r.roof.rotation.y = p.roof; continue; }
    r.top.rotation.y = p.turret.y;
    r.gun.rotation.z = p.gun.z;
    r.barrel.position.x = r.barrelX + p.barrel.dx;
    if (kind === 'howitzer') {
      r.hull.rotation.z = p.hull.z;
      r.pieces.travel_lock.rotation.z = p.travel_lock.z;
      r.pieces.spade.rotation.z = p.spade.z;
    } else {
      r.pieces.blade.rotation.z = p.blade.z;
      r.pieces.blade_lift.rotation.z = p.blade_lift.z;
      r.pieces.blade_lift.scale.x = p.blade_lift.sx;
    }
  }
}
