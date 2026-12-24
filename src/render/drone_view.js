// The Kestrel's flying drones (issue #263): every drone in the air in ONE THREE.InstancedMesh, so a sky full of them costs one draw call
// (two with the shadow pass; see SHADOW). The model is assets/models/units/uav/uav_drone.glb (tools/blender/kit/uav.py export_drone): one
// mesh, 2.4 m across, nose +x, y up, origin at the body's centre, its own colours (dark olive, opaque dark rotor discs) and a small mark on
// top (_part 6) that takes the side's accent per instance.
//
//   const drones = createDroneView(stage, models);   // stage: {scene}; models: Map(name -> loadKitModel result), with DRONE_MODEL
//   drones.update(list, wallTime);                    // list: [{x, y, z, heading, side, dive}], every frame; wallTime in seconds
//   drones.dispose();
//
// (`dive` of a Condor's goes below 0 while it climbs: its nose is up, bomber_drone_view.js.)
//
// `heading` is the sim's (0 along +x, turning towards +z, as a tank's); `dive` 0..1 is how far a drone is in its dive: the nose follows
// the arc (uav.js legAt), down to DIVE at the end. A gentle bob and roll keep a hovering drone alive; it is a look only (the sim's y stays where the sim put it).
// A record with `kind: 'bomber'` is a Condor's (#375): one large delta with a propeller and a shadow on the ground, drawn by bomber_drone_view.js
// from the same list; every other record is a Kestrel's.
// The mesh grows (doubling) when more drones fly than it holds; a missing model draws nothing and warns once.

import * as THREE from 'three';
import { sideAccent } from './tank_view.js';
import { BOMBER_DRONE_MODEL, createBomberDrones } from './bomber_drone_view.js';

export const DRONE_MODEL = 'units/uav/uav_drone';
/** Every model this view draws: main.js loads them. */
export const DRONE_MODELS = Object.freeze([DRONE_MODEL, BOMBER_DRONE_MODEL]);
export const DIVE = (60 * Math.PI) / 180; // rad: the nose down at dive 1
const START = 8; // instances at first
const BOB = 0.22, BOB_RATE = 2.1; // metres up and down, rad/s
const ROLL = 0.06, ROLL_RATE = 1.3; // rad, rad/s
const SHADOW = false; // measured (#263, phone, preset medium): 8 drones add 1 draw call (24 -> 25), a shadow 1 more (26); 16 m up the shadow lands far from its drone and reads as a stray mark, so none

/** The pose of drone `d` at `time` into `m` (a THREE.Matrix4): position, heading, dive and the hover's bob and roll. Pure but for `m`. */
export function droneMatrix(d, time, m, i = 0) {
  const phase = i * 1.7, dive = Math.min(1, Math.max(0, d.dive ?? 0)), still = 1 - dive;
  _e.set(ROLL * still * Math.sin(time * ROLL_RATE + phase), -(d.heading ?? 0), -Math.atan(Math.tan(DIVE) * dive), 'YXZ');
  _q.setFromEuler(_e);
  _p.set(d.x, d.y + BOB * still * Math.sin(time * BOB_RATE + phase), d.z);
  return m.compose(_p, _q, _one);
}
const _e = new THREE.Euler(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _one = new THREE.Vector3(1, 1, 1);

/** The drone's material: its own vertex colours, the mark (_part 6) in the instance's `side` colour. */
function droneMaterial() {
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float _part;\nattribute vec3 sideColor;')
      .replace('#include <color_vertex>', '#include <color_vertex>\n  if (abs(_part - 6.0) < 0.5) vColor.rgb = sideColor;');
  };
  mat.customProgramCacheKey = () => 'drone';
  return mat;
}

/**
 * @param {{scene: THREE.Scene}} stage
 * @param {Map<string, {parts: {geometry: THREE.BufferGeometry, matrix: THREE.Matrix4}[]}|null>} models with DRONE_MODEL
 * @param {{shadow?: boolean}} [opts] shadow: cast one (default SHADOW)
 * @returns {{update(list: object[], wallTime: number): void, dispose(): void, readonly animating: boolean, readonly mesh: THREE.InstancedMesh|null}}
 */
export function createDroneView(stage, models, opts = {}) {
  const model = models.get(DRONE_MODEL);
  if (!model) console.warn(`drones: ${DRONE_MODEL} is not loaded; the drones are not drawn`);
  const geometry = model ? model.parts[0].geometry.clone().applyMatrix4(model.parts[0].matrix) : null;
  const material = droneMaterial();
  const m = new THREE.Matrix4();
  let mesh = null, cap = 0;
  const bomberModel = models.get(BOMBER_DRONE_MODEL), bombers = bomberModel ? createBomberDrones(stage, bomberModel) : null;
  const small = []; // the Kestrels' of this frame, reused

  function grow(need) {
    let n = Math.max(START, cap);
    while (n < need) n *= 2;
    if (mesh) { stage.scene.remove(mesh); mesh.dispose(); }
    const g = geometry.clone(); // its own copy: the instance attribute belongs to one mesh
    g.setAttribute('sideColor', new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3));
    mesh = new THREE.InstancedMesh(g, material, n);
    mesh.name = 'drones';
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.castShadow = opts.shadow ?? SHADOW;
    mesh.receiveShadow = false;
    mesh.frustumCulled = false; // the instances spread over the map; the geometry's own sphere says nothing of them
    mesh.count = 0;
    stage.scene.add(mesh);
    cap = n;
  }

  return {
    get mesh() { return mesh; },
    /** True while a drone flies: its hover moves every frame. */
    get animating() { return (!!mesh && mesh.count > 0) || (bombers?.flying ?? 0) > 0; },
    get bombers() { return bombers; },
    /** For prewarm.js `once` (#359, #415): everything it draws later, made now, so that the first drone of a battle holds no frame. */
    prewarm() {
      if (geometry && !mesh) { grow(START); mesh.visible = false; }
      return [mesh, ...(bombers ? [...bombers.bodies, bombers.discs, bombers.shadows] : [])].filter(Boolean);
    },
    update(all, wallTime) {
      bombers?.update(all, wallTime);
      if (!geometry) return;
      small.length = 0;
      for (const d of all) if (d.kind !== 'bomber') small.push(d);
      const list = small;
      if (list.length > cap) grow(list.length);
      if (!mesh) { if (!list.length) return; grow(list.length); }
      const colors = mesh.geometry.getAttribute('sideColor');
      for (let i = 0; i < list.length; i++) {
        const d = list[i];
        mesh.setMatrixAt(i, droneMatrix(d, wallTime, m, i));
        const c = sideAccent(d.side); // its player's colour, read every frame (sides.js colourOf)
        colors.setXYZ(i, c.r, c.g, c.b);
      }
      mesh.count = list.length;
      mesh.visible = list.length > 0;
      mesh.instanceMatrix.needsUpdate = true;
      colors.needsUpdate = true;
    },
    dispose() {
      bombers?.dispose();
      if (mesh) { stage.scene.remove(mesh); mesh.geometry.dispose(); mesh.dispose(); mesh = null; }
      geometry?.dispose();
      material.dispose();
      cap = 0;
    },
  };
}
