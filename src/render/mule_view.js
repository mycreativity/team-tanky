// The Mule's extra pieces in tank_view.js (#241): what it draws of the model's nodes besides hull, turret and jib, and how mule_pose.js turns them.
//
// At rest (nearly always) the arms and the reel are merged into the hull, so a Mule costs what any unit with a moving gun costs: hull, crane, jib. While it
// works or lays cable the hull is drawn bare and the two arms (three pieces each) and the reel on their own. The resting pieces stand exactly where the
// merged one has them, so the change never shows.
// The nodes named up_* are the upgrade's (#242): merged into a second geometry of the piece they belong to, drawn in place of the plain one when the Mule is
// upgraded (mule_pose.js isUpgraded). No extra draw.
//
// Nodes (tools/blender/kit/tanks.py mule_nodes): reel; arm_<tool> (turns about y) > arm_<tool>_upper > arm_<tool>_fore (about z), tool torch | gripper;
// up_<tool>_upper, up_<tool>_fore at their arm part's origin; up_beacon at the turret's; up_mark at the hull's.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createMulePose, isUpgraded, muleInput, stepMule } from './mule_pose.js';

const TOOLS = ['torch', 'gripper'];
const TIP = new THREE.Vector3(-1.6, -1.1, 0); // the torch's tip from the elbow (tools/sculta/units/salvage/lod1/salvage_arm_torch_fore.sculta)
const at = (p) => new THREE.Vector3().setFromMatrixPosition(p.matrix);

/** The geometries of a Mule's level, or null for a model without arms (the stand-in boxes): see the header. `turretAt` the turret node's place. */
export function muleParts(model, turretAt) {
  const find = (n) => model.parts.find((p) => p.name === n) ?? null;
  if (!find('reel') || !TOOLS.every((t) => find(`arm_${t}`) && find(`arm_${t}_upper`) && find(`arm_${t}_fore`))) return null;
  /** `parts` in one geometry, each where its node stands, in the frame of `origin`. Null when there are none. */
  const merge = (parts, origin) => {
    const list = parts.filter(Boolean).map((p) => { const a = at(p).sub(origin); return p.geometry.clone().translate(a.x, a.y, a.z); });
    if (!list.length) return null;
    const g = list.length === 1 ? list[0] : mergeGeometries(list);
    g.computeBoundingSphere();
    return g;
  };
  const zero = new THREE.Vector3(), hull = find('hull'), turret = find('turret'), reel = find('reel');
  const arms = TOOLS.flatMap((t) => [find(`arm_${t}`), find(`arm_${t}_upper`), find(`arm_${t}_fore`)]);
  const ups = TOOLS.flatMap((t) => [find(`up_${t}_upper`), find(`up_${t}_fore`)]), mark = find('up_mark'), beacon = find('up_beacon');
  const own = (p, up) => ({ geometry: p.geometry, up: up ? merge([p, up], at(p)) : null, at: at(p) });
  return {
    rest: { geometry: merge([hull, reel, ...arms], zero), up: merge([hull, reel, ...arms, mark, ...ups], zero) },
    bare: { geometry: hull.geometry, up: merge([hull, mark], zero) },
    topUp: beacon ? merge([turret, beacon], turretAt) : null,
    reel: own(reel, null),
    arms: TOOLS.map((t) => ({ tool: t, foot: own(find(`arm_${t}`), null), upper: own(find(`arm_${t}_upper`), find(`up_${t}_upper`)), fore: own(find(`arm_${t}_fore`), find(`up_${t}_fore`)) })),
  };
}

/** Every piece's geometries in the order buildMule makes their nodes (tank_view.js partGeometries): after hull (at rest), turret and jib. */
export function muleGeometries(m) {
  const both = (p) => (p.up ? [p.geometry, p.up] : [p.geometry]);
  return [...(m.rest.up ? [m.rest.up] : []), ...both(m.bare), ...(m.topUp ? [m.topUp] : []), ...both(m.reel), ...m.arms.flatMap((a) => [...both(a.foot), ...both(a.upper), ...both(a.fore)])];
}

/**
 * The pose nodes of one level: adds them under `hull` and `top` (the turret) and pushes them to `nodes` in muleGeometries' order. Returns what poseMule turns:
 * each joint is a holder with its plain and its upgraded mesh in it.
 */
export function buildMule(m, hull, top, nodes, material) {
  const sets = { rest: [hull], restUp: [], work: [], workUp: [], top: [top], topUp: [] };
  const mesh = (geometry, parent, set) => { const o = new THREE.Mesh(geometry, material); parent.add(o); nodes.push(o); sets[set].push(o); return o; };
  const joint = (p, parent, from) => {
    const j = new THREE.Object3D();
    j.position.copy(p.at).sub(from);
    parent.add(j);
    const plain = mesh(p.geometry, j, 'work');
    if (p.up) { mesh(p.up, j, 'workUp'); plain.userData.plain = true; }
    return j;
  };
  const zero = new THREE.Vector3();
  if (m.rest.up) mesh(m.rest.up, hull, 'restUp');
  mesh(m.bare.geometry, hull, 'work').userData.plain = !!m.bare.up;
  if (m.bare.up) mesh(m.bare.up, hull, 'workUp');
  if (m.topUp) mesh(m.topUp, top, 'topUp');
  const reel = joint(m.reel, hull, zero);
  const arms = {};
  for (const a of m.arms) {
    const foot = joint(a.foot, hull, zero), upper = joint(a.upper, foot, a.foot.at), fore = joint(a.fore, upper, a.upper.at);
    arms[a.tool] = { foot, upper, fore };
  }
  const tip = new THREE.Object3D();
  tip.position.copy(TIP);
  arms.torch.fore.add(tip);
  const rig = { sets, reel, arms, tip, look: -1 };
  showMule(rig, true, false);
  return rig;
}

/** Which pieces are drawn: one resting truck or its separate pieces, plain or upgraded. A node's `userData.off` keeps it out of the pools (packTank). */
function showMule(rig, rest, up) {
  const look = (rest ? 1 : 0) + (up ? 2 : 0);
  if (rig.look === look) return;
  rig.look = look;
  const s = rig.sets, hasUp = up && s.restUp.length > 0;
  for (const o of s.rest) o.userData.off = !rest || hasUp;
  for (const o of s.restUp) o.userData.off = !rest || !hasUp;
  for (const o of s.work) o.userData.off = rest || (hasUp && o.userData.plain === true);
  for (const o of s.workUp) o.userData.off = rest || !hasUp;
  for (const o of s.top) o.userData.off = up && s.topUp.length > 0;
  for (const o of s.topUp) o.userData.off = !up;
}

/** A new tank's or wreck's pieces: at rest, plain or upgraded. */
export function showUpgrade(rigs, up) {
  for (const rig of rigs) showMule(rig, true, up);
}

const _in = {};
/** Poses Mule `t` (tank_view.js buildTank) for unit `u`, `dt` seconds on, its hull at (x, z) turned `heading`. The caller updates the frames. */
export function poseMule(t, u, x, z, heading, dt) {
  const p = t.mulePose ?? (t.mulePose = createMulePose());
  const moved = (x - t.drawn.x) * Math.cos(heading) + (z - t.drawn.z) * Math.sin(heading);
  stepMule(p, muleInput(u, _in), heading, Math.abs(moved) < 5 ? moved : 0, dt); // (a jump of 5 m is a new place, not a drive)
  const up = isUpgraded(u);
  for (let k = 0; k < t.mules.length; k++) {
    const rig = t.mules[k];
    showMule(rig, p.rest, up);
    if (p.rest) continue;
    rig.reel.rotation.z = p.reel;
    for (let i = 0; i < TOOLS.length; i++) {
      const a = p[TOOLS[i]], arm = rig.arms[TOOLS[i]];
      arm.foot.rotation.y = a.yaw; arm.upper.rotation.z = a.upper; arm.fore.rotation.z = a.fore;
    }
  }
}
