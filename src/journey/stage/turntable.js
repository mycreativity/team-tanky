// The turntable (#208) at its new size (#272, J04e and J04h): a platform of 4.60 m set into the floor, its worn steel rim, the fixed
// ring round it out to 5.19 m, the pit in the gap, and under it the lift's shaft. The profiles are those of the Sculta parts
// tools/sculta/hangar/turntable_disc and turntable_ring (feat/t208-turntable), scaled from 4.22 to 4.60 m in radius only: so plain
// geometry, no model file. The platform's top is the painted floor (materials.js floorMaterial with TOP), turned and sunk with it.
// The floor round the ring is drawn too: it writes the depth that hides the shaft and a sinking unit outside the hole.

import * as THREE from 'three';
import { TABLE } from './frames.js';
import { steelMaterial, floorMaterial } from './materials.js';

const K = TABLE.r / 4.22;
const SEGS = 160;
const lathe = (pts, mat) => new THREE.Mesh(new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r * K, y)), SEGS), mat);

function bolts(count, r, h, offset, mat) {
  const g = new THREE.CylinderGeometry(0.055, 0.06, h, 10).translate(0, h / 2, 0);
  const m = new THREE.InstancedMesh(g, mat, count);
  const o = new THREE.Object3D();
  for (let i = 0; i < count; i++) {
    const a = 2 * Math.PI * (i + offset) / count;
    o.position.set(r * K * Math.cos(a), 0, r * K * Math.sin(a));
    o.updateMatrix();
    m.setMatrixAt(i, o.matrix);
  }
  return m;
}

/** `light`: createLightUniforms(); `floor`: {plate, blur, occ, plateMatrix} for floorMaterial. */
export function createTurntable({ light, floor }) {
  const steel = steelMaterial(light, 'steel', floor.occ), pitMat = steelMaterial(light, 'pit'), shaftMat = steelMaterial(light, 'shaft');
  shaftMat.side = THREE.BackSide;
  const spin = { value: 0 }, lift = { value: 0 };
  const root = new THREE.Group();
  root.position.set(TABLE.x, 0, TABLE.z);

  // fixed: the ring, the pit, the shaft, the floor round it
  const ring = lathe([[4.5, -0.4], [4.76, -0.4], [4.76, 0.0], [4.74, 0.01], [4.52, 0.01], [4.5, -0.01], [4.5, -0.4]], steel);
  const pit = new THREE.Mesh(new THREE.RingGeometry(TABLE.r, TABLE.hole, SEGS).rotateX(-Math.PI / 2).translate(0, -0.42, 0), pitMat);
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(TABLE.hole, TABLE.hole, 6.4, SEGS, 1, true).translate(0, -0.4 - 3.2, 0), shaftMat);
  const bottom = new THREE.Mesh(new THREE.CircleGeometry(TABLE.hole, 48).rotateX(-Math.PI / 2).translate(0, -6.8, 0), pitMat);
  const floorMesh = new THREE.Mesh(new THREE.RingGeometry(TABLE.ring - 0.004, 70, SEGS, 1).rotateX(-Math.PI / 2), floorMaterial({ ...floor, spin, lift }));
  floorMesh.position.set(0, 0, 0);
  shaft.visible = bottom.visible = false;
  root.add(ring, pit, shaft, bottom, floorMesh);

  // the platform: turns and sinks
  const platform = new THREE.Group();
  const rim = lathe([[4.22, -0.4], [4.4, -0.4], [4.4, -0.006], [4.38, 0.015], [4.22, 0.015], [4.22, -0.4]], steel);
  const top = new THREE.Mesh(new THREE.CircleGeometry(TABLE.r, SEGS).rotateX(-Math.PI / 2).translate(0, TABLE.top, 0), floorMaterial({ ...floor, spin, lift, top: true }));
  const under = new THREE.Mesh(new THREE.CircleGeometry(TABLE.rim, 48).rotateX(Math.PI / 2).translate(0, -0.4, 0), pitMat); // its underside, seen from the shaft
  // the design's bolts: dark heads a quarter metre in from the top's edge (the ring's own bolts do not show in the pictures)
  const discBolts = bolts(56, (TABLE.r - 0.26) / K, 0.03, 0, pitMat);
  discBolts.position.y = TABLE.top - 0.012;
  platform.add(rim, top, under, discBolts);
  root.add(platform);
  root.traverse((o) => { o.matrixAutoUpdate = true; });

  return {
    root, platform, floor: floorMesh,
    /** The platform's turn (radians, positive to the right as seen from the camera, as the unit's spin) and depth below the floor (m). */
    set(turn, depth) {
      platform.rotation.y = turn;
      platform.position.y = -depth;
      spin.value = turn;
      lift.value = depth;
      const open = depth > 0.001;
      pit.visible = !open;
      shaft.visible = bottom.visible = open || light.uGlow.value > 0;
    },
    dispose() {
      root.traverse((o) => { o.geometry?.dispose(); });
      for (const m of [steel, pitMat, shaftMat, floorMesh.material, top.material]) m.dispose();
    },
  };
}
