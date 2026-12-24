// The Condor's drones in the air (issue #375), drawn by drone_view.js for its records with `kind: 'bomber'`: the delta itself, its propeller as a
// see-through disc and its shadow on the ground.
//
// The delta: assets/models/units/bomber/bomber_drone.glb (tools/blender/kit/bomber.py export_drone), 3.5 m long, 2.5 m wide (a real one's size, #469), nose +x, y up, the
// origin in its body. It has the near truck's mask and texture places, and is drawn with the truck's own material (stage.unitLook, tank_view.js),
// so it keeps its camouflage, its side's look and the player's colour on its fins when it leaves the rail, and needs no shader of its own.
// The shadow: a soft dark delta straight under it on the drawn ground, wider and darker as it dives: the warning. It is drawn on every preset.
// At most four of these fly at once (two trucks a side). Up to four draw calls: a delta per side, the discs, the shadows. The meshes are made with
// the view and stay hidden, so prewarm.js compiles them behind the loading screen and not at the first launch.

import * as THREE from 'three';
import { applyHaze } from './stage.js';
import { TERRAIN_GLSL } from './terrain_view.js';

export const BOMBER_DRONE_MODEL = 'units/bomber/bomber_drone';
export const BOMBER_DIVE = (55 * Math.PI) / 180; // rad: the nose down at dive 1
export const PROP = Object.freeze({ x: -1.752, radius: 0.36 }); // the disc in the drone's frame, m: the twin of bomber.py PROP
const ROOM = 8; // drones a mesh holds; doubled when more fly
const ROLL = 0.035, ROLL_RATE = 0.9; // rad, rad/s: a heavy thing, it hardly rocks
const SPIN = 23; // rad/s of the two blades' blur: fast, and not in step with a frame
export const SHADOW = Object.freeze({ dark: [0.42, 0.72], size: [1.5, 2.2], soft: [0.55, 0.25] }); // at dive 0 and 1: darkness, size against the drone (well over life size: it is the warning, #469), the edge's blur (m)

const clamp01 = (v) => Math.min(1, Math.max(0, v || 0));
const _e = new THREE.Euler(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _one = new THREE.Vector3(1, 1, 1);
const _m = new THREE.Matrix4(), _spin = new THREE.Matrix4();

/** The pose of drone `d` {x, y, z, heading, dive} at `time` into `m`: a slow roll that stops in the dive, the nose down with it, or up while it climbs (`dive` below 0, the same scale). Pure but for `m`. */
export function bomberDroneMatrix(d, time, m, i = 0) {
  const dive = clamp01(d.dive), nose = Math.max(-1, Math.min(1, d.dive || 0));
  _e.set(ROLL * (nose < 0 ? 1 + nose : 1 - dive) * Math.sin(time * ROLL_RATE + i * 1.7), -(d.heading ?? 0), -Math.atan(Math.tan(BOMBER_DIVE) * nose), 'YXZ');
  return m.compose(_p.set(d.x, d.y, d.z), _q.setFromEuler(_e), _one);
}

/** What the shadow of a drone looks like at `dive` 0..1: {dark, size, soft}. */
export function shadowOf(dive, out = {}) {
  const k = clamp01(dive);
  for (const n of ['dark', 'size', 'soft']) out[n] = SHADOW[n][0] + (SHADOW[n][1] - SHADOW[n][0]) * k;
  return out;
}

/** The propeller: a faint dark disc about x with two denser blades opposite each other. */
function discGeometry() {
  const segs = 20, pos = [0, 0, 0], col = [0.05, 0.05, 0.05, 0.3], idx = [];
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * 2 * Math.PI, blade = i % (segs / 2) < 2;
    pos.push(0, PROP.radius * Math.cos(a), PROP.radius * Math.sin(a));
    col.push(0.05, 0.05, 0.05, blade ? 0.75 : 0.2);
    idx.push(0, 1 + i, 1 + ((i + 1) % segs));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
  g.setIndex(idx);
  return g;
}

// The shadow's outline is the drone's: |across| against the wing's two edges, on the grid its part is drawn on (tools/sculta/units/bomber: x 0.6, across 0.38), and the body as an ellipse.
const SHADOW_VERTEX = /* glsl */ `
attribute vec4 aAt;   // x, z, heading, darkness
attribute vec2 aLook; // size, blur (m)
varying vec2 vQ;
varying vec2 vLook;
void main() {
  vQ = position.xz;
  vLook = vec2(aAt.w, aLook.y / aLook.x);
  vec2 q = position.xz * aLook.x;
  float c = cos(aAt.z), s = sin(aAt.z);
  vec2 wxz = aAt.xy + vec2(q.x * c - q.y * s, q.x * s + q.y * c);
  gl_Position = projectionMatrix * viewMatrix * vec4(wxz.x, terrainSurface(wxz) + 0.15, wxz.y, 1.0); // a little over the ground: a road's edge between two vertices may not cut through it
}
`;
const DRONE_OUTLINE = /* glsl */ `
float inside(vec2 p) {
  float x = p.x / 0.6, side = abs(p.y) / 0.38;
  float wing = min(min((1.5 - 1.046 * side - x) * 0.31, (x + 2.2 + 0.24 * side) * 0.6), (3.3 - side) * 0.38);
  float body = 0.26 - length(vec2(max(abs(p.x) - 1.03, 0.0) * 0.43, p.y)); // narrower to nose and tail; its softest edge ends just inside the plane
  return max(wing, body);
}
`;
const SHADOW_FRAGMENT = /* glsl */ `
varying vec2 vQ;
varying vec2 vLook;
void main() {
  float a = smoothstep(-vLook.y, vLook.y, inside(vQ));
  gl_FragColor = vec4(vec3(1.0 - vLook.x * a), 1.0);
}
`;

/** The shadows of a kind of flyer straight under it on the drawn ground, one draw call. `u`: the terrain's uniforms; `size`: metres of the plane along and across it; `outline`: GLSL
 * `float inside(vec2 p)`, metres inside its outline at p (nose +x). {mesh, fit(room), set(i, x, z, heading, dark, scale, soft), show(count)}; the Vulture's too (airstrike_view.js). */
export function createFlyerShadows(u, { size = [5, 3.7], outline = DRONE_OUTLINE, grid = 16 } = {}) {
  const plane = new THREE.PlaneGeometry(size[0], size[1], grid, grid);
  plane.rotateX(-Math.PI / 2);
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute('position', plane.getAttribute('position'));
  geometry.setIndex(plane.getIndex());
  const material = new THREE.ShaderMaterial({
    uniforms: { uHeight: u.uHeight, uHeightOffset: u.uHeightOffset, uGrid: u.uGrid, uGridSize: u.uGridSize, uPlace: u.uPlace, uRings: u.uRings, uStripRect: u.uStripRect, uStripStep: u.uStripStep, uStripN: u.uStripN },
    vertexShader: TERRAIN_GLSL.vertexPars + SHADOW_VERTEX, fragmentShader: outline + SHADOW_FRAGMENT,
    transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.ZeroFactor, blendDst: THREE.SrcColorFactor, // ground * shadow
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'bomber drone shadows';
  mesh.renderOrder = 3; // over the contact blobs
  mesh.frustumCulled = false; mesh.matrixAutoUpdate = false;
  let at = null, look = null;
  return {
    mesh,
    fit(room) {
      const attr = (name, n) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(room * n), n).setUsage(THREE.DynamicDrawUsage); geometry.setAttribute(name, a); return a; };
      at = attr('aAt', 4); look = attr('aLook', 2);
      geometry.instanceCount = 0; mesh.visible = false;
    },
    set(i, x, z, heading, dark, scale, soft) { at.setXYZW(i, x, z, heading, dark); look.setXY(i, scale, soft); },
    show(count) { geometry.instanceCount = count; mesh.visible = count > 0; if (count) at.needsUpdate = look.needsUpdate = true; },
  };
}

/**
 * @param {{scene: THREE.Scene, unitLook?: {materialOf(kind: string, side: number): THREE.Material, terrain: object|null}}} stage `unitLook` from createTankView
 *   (made before this view); without it (a test) the delta is drawn in its plain vertex colours and has no shadow
 * @param {{parts: {geometry: THREE.BufferGeometry, matrix: THREE.Matrix4}[]}} model
 */
export function createBomberDrones(stage, model) {
  const base = model.parts[0].geometry.clone().applyMatrix4(model.parts[0].matrix), look = stage.unitLook ?? null;
  const plain = look ? null : new THREE.MeshLambertMaterial({ vertexColors: true });
  const discMaterial = applyHaze(new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true })); // flat: one pass shows both sides
  let cap = 0, bodies = [], discs = null;
  const shadows = look?.terrain ? createFlyerShadows(look.terrain) : null;
  if (shadows) stage.scene.add(shadows.mesh);

  const instanced = (geometry, material, name) => {
    const mesh = new THREE.InstancedMesh(geometry, material, cap);
    mesh.name = name;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false; // the instances spread over the map
    mesh.count = 0;
    mesh.visible = false;
    stage.scene.add(mesh);
    return mesh;
  };
  const clear = () => { for (const m of [...bodies, discs]) if (m) { stage.scene.remove(m); m.geometry.dispose(); m.dispose(); } };
  function make(room) {
    clear();
    cap = room;
    bodies = [0, 1].map((side) => {
      const g = base.clone(), fill = (name, v) => {
        const a = new Float32Array(cap * 4);
        for (let i = 0; i < cap; i++) a.set(v, i * 4);
        g.setAttribute(name, new THREE.InstancedBufferAttribute(a, 4));
      };
      fill('aTankBake', [-1000, 0, 1, 1]); // high over the ground: the whole sun and sky, no mud
      fill('aTankLook', [0, 0, 1, 0]);
      fill('aTankPlate', [-1, 0, -1, 0]);
      const mesh = instanced(g, look ? look.materialOf('bomber', side) : plain, `bomber drones ${side}`);
      mesh.receiveShadow = true; // as the trucks' pools: the same program
      return mesh;
    });
    discs = instanced(discGeometry(), discMaterial, 'bomber drone propellers');
    discs.renderOrder = 9; // see-through: after the ground's marks
    shadows?.fit(cap);
  }
  make(ROOM);
  const _s = {};
  let flying = 0;

  return {
    get bodies() { return bodies; },
    get discs() { return discs; },
    get shadows() { return shadows?.mesh ?? null; },
    get flying() { return flying; },
    /** Draws the records of `list` with kind 'bomber' (the others are drone_view.js's). */
    update(list, time) {
      let n = 0;
      for (const d of list) if (d.kind === 'bomber') n++;
      if (!n && !flying) return;
      if (n > cap) make(Math.max(n, cap * 2));
      flying = 0;
      const each = [0, 0];
      for (const d of list) {
        if (d.kind !== 'bomber') continue;
        const side = d.side === 1 ? 1 : 0, i = flying++;
        bodies[side].setMatrixAt(each[side]++, bomberDroneMatrix(d, time, _m, i));
        _spin.makeRotationX(time * SPIN + i).setPosition(PROP.x, 0, 0);
        discs.setMatrixAt(i, _m.multiply(_spin));
        if (!shadows) continue;
        shadowOf(d.dive, _s);
        shadows.set(i, d.x, d.z, d.heading ?? 0, _s.dark, _s.size, _s.soft);
      }
      bodies.forEach((m, side) => { m.count = each[side]; m.visible = each[side] > 0; m.instanceMatrix.needsUpdate = true; });
      discs.count = flying; discs.visible = flying > 0; discs.instanceMatrix.needsUpdate = true;
      shadows?.show(flying);
    },
    dispose() {
      clear();
      if (shadows) { stage.scene.remove(shadows.mesh); shadows.mesh.geometry.dispose(); shadows.mesh.material.dispose(); }
      base.dispose(); plain?.dispose(); discMaterial.dispose();
      flying = 0;
    },
  };
}
