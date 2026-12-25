// The impostor atlas bake (issue #87), run in headless Chrome by tools/impostor_atlas.mjs: every kind
// of one atlas, its near model (assets/models/<kind>.glb) drawn from every view of src/render/impostor_layout.js
// with an orthographic camera, once for its albedo (the vertex colours) and once for its normal (in
// the tree's frame) and depth (towards the camera, in radii), each at SUPERSAMPLE x SUPERSAMPLE
// samples per atlas pixel into a float target, then reduced, dilated and encoded by
// tools/impostor_lib.mjs. window.bake(kinds) returns the metadata; window.chunk(name, from, to) hands the
// atlas bytes over as base64.

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import {
  atlasSize, CELL_H, CELL_W, cellOrigin, frameDirection, frameFor, IMPOSTOR_AZIMUTHS, IMPOSTOR_ELEVATIONS, SUPERSAMPLE,
} from '/src/render/impostor_layout.js';
import { dilateView, downsampleView, writeView } from '/tools/impostor_lib.mjs';

const W = CELL_W * SUPERSAMPLE, H = CELL_H * SUPERSAMPLE;
const round = (v) => Math.round(v * 1e4) / 1e4;

const COLOR_PASS = new THREE.ShaderMaterial({
  side: THREE.DoubleSide, // foliage blades are single triangles, drawn from both sides as in the game (#526)
  vertexColors: true,
  vertexShader: `varying vec3 vC;
    void main() { vC = color; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: 'varying vec3 vC; void main() { gl_FragColor = vec4(vC, 1.0); }',
});
const NORMAL_PASS = new THREE.ShaderMaterial({
  side: THREE.DoubleSide,
  uniforms: { uDcam: { value: 0 }, uR: { value: 1 } },
  vertexShader: `uniform float uDcam, uR; varying vec3 vN; varying float vD;
    void main() {
      vN = normalize(mat3(modelMatrix) * normal);
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      vD = (mv.z + uDcam) / uR;
      gl_Position = projectionMatrix * mv;
    }`,
  fragmentShader: 'varying vec3 vN; varying float vD; void main() { gl_FragColor = vec4(normalize(vN), vD); }',
});

async function loadModel(kind) {
  const gltf = await new GLTFLoader().loadAsync(`/assets/models/${kind}.glb`);
  gltf.scene.updateMatrixWorld(true);
  const parts = [];
  gltf.scene.traverse((o) => { if (o.isMesh) parts.push({ geometry: o.geometry, matrix: o.matrixWorld.clone() }); });
  return parts;
}

/** Every vertex of the model in its own frame (the parts' node transforms applied). */
function points(parts) {
  const out = [], v = new THREE.Vector3();
  for (const p of parts) {
    const pos = p.geometry.getAttribute('position');
    for (let i = 0; i < pos.count; i++) out.push(v.fromBufferAttribute(pos, i).applyMatrix4(p.matrix).clone());
  }
  return out;
}

const out = { color: null, normal: null };

window.bake = async function bake(atlasKinds) {
  const renderer = new THREE.WebGLRenderer({ antialias: false });
  renderer.setPixelRatio(1);
  renderer.setSize(W, H);
  renderer.setClearColor(0x000000, 0);
  const target = new THREE.WebGLRenderTarget(W, H, {
    type: THREE.FloatType, format: THREE.RGBAFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: true,
  });
  const { width, height } = atlasSize(atlasKinds.length);
  out.color = new Uint8Array(width * height * 4);
  out.normal = new Uint8Array(width * height * 4);
  const color = new Float32Array(W * H * 4), normal = new Float32Array(W * H * 4);
  const kinds = [];
  for (let k = 0; k < atlasKinds.length; k++) {
    const kind = atlasKinds[k];
    const parts = await loadModel(kind);
    const pts = points(parts);
    const box = new THREE.Box3().setFromPoints(pts);
    const centre = box.getCenter(new THREE.Vector3());
    const radius = Math.max(...pts.map((p) => p.distanceTo(centre)));
    // the frame holds the tree in every view
    const extent = { right: 0, up: 0 };
    const views = [];
    for (let e = 0; e < IMPOSTOR_ELEVATIONS.length; e++) {
      for (let a = 0; a < IMPOSTOR_AZIMUTHS; a++) {
        const dir = new THREE.Vector3(...frameDirection(a, e));
        const right = new THREE.Vector3(0, 1, 0).cross(dir).normalize();
        const up = dir.clone().cross(right);
        for (const p of pts) {
          const q = p.clone().sub(centre);
          extent.right = Math.max(extent.right, Math.abs(q.dot(right)));
          extent.up = Math.max(extent.up, Math.abs(q.dot(up)));
        }
        views.push({ a, e, dir });
      }
    }
    const frame = frameFor(extent);
    const scene = new THREE.Scene();
    for (const p of parts) {
      const mesh = new THREE.Mesh(p.geometry, COLOR_PASS);
      mesh.matrixAutoUpdate = false;
      mesh.matrix.copy(p.matrix);
      scene.add(mesh);
    }
    const dcam = radius + 1;
    const camera = new THREE.OrthographicCamera(-frame.halfW, frame.halfW, frame.halfH, -frame.halfH, 0.01, 2 * radius + 2);
    NORMAL_PASS.uniforms.uDcam.value = dcam;
    NORMAL_PASS.uniforms.uR.value = radius;
    for (const { a, e, dir } of views) {
      camera.position.copy(centre).addScaledVector(dir, dcam);
      camera.up.set(0, 1, 0);
      camera.lookAt(centre);
      camera.updateMatrixWorld();
      for (const [material, buffer] of [[COLOR_PASS, color], [NORMAL_PASS, normal]]) {
        scene.overrideMaterial = material;
        renderer.setRenderTarget(target);
        renderer.clear();
        renderer.render(scene, camera);
        renderer.readRenderTargetPixels(target, 0, 0, W, H, buffer);
      }
      const view = dilateView(downsampleView(color, normal));
      const o = cellOrigin(k, a, e);
      writeView(view, out.color, out.normal, width, o.x, o.y);
    }
    kinds.push({
      kind, row: k * IMPOSTOR_ELEVATIONS.length, centre: centre.toArray().map(round), radius: round(radius),
      halfW: round(frame.halfW), halfH: round(frame.halfH), height: round(box.max.y),
    });
  }
  renderer.setRenderTarget(null);
  return {
    azimuths: IMPOSTOR_AZIMUTHS, elevations: [...IMPOSTOR_ELEVATIONS], cell: [CELL_W, CELL_H], size: [width, height], kinds,
    gl: renderer.getContext().getParameter(renderer.getContext().VERSION),
  };
};

/** Bytes [from, to) of out[name] as base64. */
window.chunk = function chunk(name, from, to) {
  const b = out[name].subarray(from, to);
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
  return btoa(s);
};
window.bakeReady = true;
