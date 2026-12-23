// The soft shadows a unit lays on the painted floor (#272): what the render script's shadow catcher shows, here as the unit's shape
// thrown onto the floor from many points of the two big lights (the door: 48 points, weighted by how much each lights the floor;
// the hall's daylight from above: 24), each copy added once into a small texture over the floor (R: the door's light taken, G: the
// hall's, B: the air's all round), then blurred a little. Near the tracks every copy overlaps (a dark, sharp contact), further out fewer do (the penumbra of
// an area light). The floor and the turntable's top darken by it (materials.js floorMaterial).
//
// Each copy is one instance of the unit's lod2 shape, projected onto the floor in homogeneous coordinates (a point above the light
// is clipped by the GPU). That a copy counts once where the shape overlaps itself: every instance writes its own depth, and the depth
// test lets the first fragment of an instance through and stops the rest of the same instance.

import * as THREE from 'three';
import { DOOR } from './frames.js';

const SIZE = 512;

/** Points of the door, of an overhead light and of a dome of sky round `sky` {x, z, r}, and their weights: [x, y, z, weight, channel] per point. */
export function lightPoints(hall, sky, { doorCols = 8, doorRows = 6, hallCols = 6, hallRows = 4, skyCols = 12, skyRows = 3 } = {}) {
  const pts = [];
  let wsum = 0;
  const jitter = (i, j) => (Math.sin(i * 12.9898 + j * 78.233) * 43758.5453) % 1;
  for (let i = 0; i < doorCols; i++) for (let j = 0; j < doorRows; j++) {
    const x = DOOR.x0 + (DOOR.x1 - DOOR.x0) * (i + 0.5 + 0.3 * jitter(i, j)) / doorCols;
    const y = DOOR.y0 + 0.2 + (DOOR.y1 - DOOR.y0 - 0.2) * (j + 0.5 + 0.3 * jitter(j, i)) / doorRows;
    pts.push([x, y, DOOR.z, y, 0]); wsum += y; // the floor's light from a point of the door grows with its height
  }
  for (const p of pts) p[3] /= wsum;
  for (let i = 0; i < hallCols; i++) for (let j = 0; j < hallRows; j++) {
    pts.push([hall.x + hall.w * ((i + 0.5) / hallCols - 0.5), hall.y, hall.z + hall.d * ((j + 0.5) / hallRows - 0.5), 1 / (hallCols * hallRows), 1]);
  }
  // the hall's air all round (walls, roof, the open door's sky): a dome of points, weighted by how much each lights the floor
  const dome = [];
  let dsum = 0;
  for (let i = 0; i < skyCols; i++) for (let j = 0; j < skyRows; j++) {
    const turn = (i + 0.5 * (j % 2)) / skyCols * 2 * Math.PI, up = (0.18 + 0.62 * (j + 0.5) / skyRows) * Math.PI / 2;
    const w = Math.sin(up) * Math.cos(up); dsum += w;
    dome.push([sky.x + sky.r * Math.cos(up) * Math.cos(turn), sky.r * Math.sin(up), sky.z + sky.r * Math.cos(up) * Math.sin(turn), w, 2]);
  }
  for (const p of dome) { p[3] /= dsum; pts.push(p); }
  return pts;
}

const VERTEX = /* glsl */ `
attribute vec4 aLight; // x, y, z, weight
attribute vec2 aSlot;  // channel, depth
uniform vec4 uRect;    // minX, minZ, size
varying vec3 vColour;
varying float vDepth;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vec3 L = aLight.xyz;
  float den = L.y - w.y;
  float X = w.x * L.y - L.x * w.y, Z = w.z * L.y - L.z * w.y;
  gl_Position = vec4(2.0 * (X - uRect.x * den) / uRect.z - den, 2.0 * (Z - uRect.y * den) / uRect.z - den, 0.0, den);
  vColour = aSlot.x < 0.5 ? vec3(aLight.w, 0.0, 0.0) : aSlot.x < 1.5 ? vec3(0.0, aLight.w, 0.0) : vec3(0.0, 0.0, aLight.w);
  vDepth = aSlot.y;
}`;
const FRAGMENT = /* glsl */ `
varying vec3 vColour;
varying float vDepth;
void main() { gl_FragDepth = vDepth; gl_FragColor = vec4(vColour, 1.0); }`;

const BLUR = /* glsl */ `
uniform sampler2D uTex;
uniform vec2 uStep;
varying vec2 vUv;
void main() {
  vec4 s = texture2D(uTex, vUv) * 0.2270270270;
  s += (texture2D(uTex, vUv + uStep * 1.3846153846) + texture2D(uTex, vUv - uStep * 1.3846153846)) * 0.3162162162;
  s += (texture2D(uTex, vUv + uStep * 3.2307692308) + texture2D(uTex, vUv - uStep * 3.2307692308)) * 0.0702702703;
  gl_FragColor = s;
}`;

/**
 * One shadow texture over a square of the floor: `rect` [minX, minZ, size] in metres. add(object3d, shape, hall) puts the shape of a unit
 * (position-only geometry in the unit's frame) under `object3d`'s transform, lit by the door and by its `hall` light; draw(renderer) renders it.
 * `texture` and `rect` are {value} uniforms for the floor.
 */
export function createFloorShadow(rect) {
  // half floats: one point's share is 1/48, which 8 bits would round away
  const target = new THREE.WebGLRenderTarget(SIZE, SIZE, { depthBuffer: true, type: THREE.HalfFloatType });
  const blurred = new THREE.WebGLRenderTarget(SIZE, SIZE, { depthBuffer: false, type: THREE.HalfFloatType });
  const scene = new THREE.Scene();
  const camera = new THREE.Camera();
  const material = new THREE.ShaderMaterial({
    vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms: { uRect: { value: new THREE.Vector4(...rect, 0) } },
    blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    depthTest: true, depthWrite: true, depthFunc: THREE.LessDepth, side: THREE.DoubleSide,
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    uniforms: { uTex: { value: null }, uStep: { value: new THREE.Vector2() } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: BLUR, depthTest: false, depthWrite: false,
  }));
  const quadScene = new THREE.Scene();
  quadScene.add(quad);
  const casters = new Set();
  const uniforms = { texture: { value: blurred.texture }, rect: { value: new THREE.Vector4(rect[0], rect[1], 1 / rect[2], 0) } };
  return {
    ...uniforms,
    add(holder, shape, hall, sky) {
      const pts = lightPoints(hall, sky);
      const g = new THREE.InstancedBufferGeometry();
      g.setAttribute('position', shape.getAttribute('position'));
      g.setAttribute('aLight', new THREE.InstancedBufferAttribute(new Float32Array(pts.flatMap((p) => p.slice(0, 4))), 4));
      g.setAttribute('aSlot', new THREE.InstancedBufferAttribute(new Float32Array(pts.flatMap((p, i) => [p[4], 1 - (i + 1) / (pts.length + 2)])), 2));
      g.instanceCount = pts.length;
      const mesh = new THREE.Mesh(g, material);
      mesh.frustumCulled = false;
      mesh.matrixAutoUpdate = false;
      const proxy = { mesh, holder };
      casters.add(proxy);
      scene.add(mesh);
      return () => { casters.delete(proxy); scene.remove(mesh); g.dispose(); };
    },
    /** What draw() draws, for programs.js: a shape without points, and the blur. */
    jobs: () => [{ root: new THREE.Mesh(new THREE.BufferGeometry(), material), camera, target }, { root: quadScene, camera, target: blurred }],
    /** Frees the two targets on the GPU (around a battle); the next draw() makes them again. */
    release() { target.dispose(); blurred.dispose(); },
    clear() { for (const c of casters) { scene.remove(c.mesh); c.mesh.geometry.dispose(); } casters.clear(); },
    get empty() { return casters.size === 0; },
    /** For tests: the sum of R and G over the texture, and the number of casters. */
    read(renderer) { const raw = new Uint16Array(SIZE * SIZE * 4); renderer.readRenderTargetPixels(blurred, 0, 0, SIZE, SIZE, raw); const px = Uint8Array.from(raw, (h) => Math.min(255, Math.round(THREE.DataUtils.fromHalfFloat(h) * 255))); let r = 0, g = 0, b = 0; for (let i = 0; i < px.length; i += 4) { r += px[i]; g += px[i + 1]; b += px[i + 2]; } return { r, g, b, casters: casters.size, png: (() => { const c = document.createElement('canvas'); c.width = c.height = SIZE; const x = c.getContext('2d'); const d = x.createImageData(SIZE, SIZE); for (let i = 0; i < px.length; i += 4) { d.data[i] = px[i]; d.data[i + 1] = px[i + 1]; d.data[i + 2] = px[i + 2]; d.data[i + 3] = 255; } x.putImageData(d, 0, 0); return c.toDataURL(); })() }; },
    draw(renderer) {
      const clear = renderer.getClearColor(new THREE.Color()), alpha = renderer.getClearAlpha();
      for (const c of casters) { c.holder.updateWorldMatrix(true, false); c.mesh.matrix.copy(c.holder.matrixWorld); c.mesh.matrixWorldNeedsUpdate = true; c.mesh.visible = c.holder.visible; }
      renderer.setClearColor(0x000000, 0);
      renderer.setRenderTarget(target);
      renderer.clear(true, true, false);
      renderer.render(scene, camera);
      quad.material.uniforms.uTex.value = target.texture; quad.material.uniforms.uStep.value.set(1 / SIZE, 0);
      renderer.setRenderTarget(blurred); renderer.render(quadScene, camera);
      quad.material.uniforms.uTex.value = blurred.texture; quad.material.uniforms.uStep.value.set(0, 1 / SIZE);
      renderer.setRenderTarget(target); renderer.render(quadScene, camera);
      quad.material.uniforms.uTex.value = target.texture; quad.material.uniforms.uStep.value.set(1.5 / SIZE, 1.5 / SIZE);
      renderer.setRenderTarget(blurred); renderer.render(quadScene, camera);
      renderer.setClearColor(clear, alpha);
    },
    dispose() { target.dispose(); blurred.dispose(); material.dispose(); quad.material.dispose(); quad.geometry.dispose(); },
  };
}
