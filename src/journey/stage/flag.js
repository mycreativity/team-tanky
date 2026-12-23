// The player's flag (J03a): a cloth of 4.2 x 2.8 m on a steel tube under the crane beam, the sticker on it in full colour, the daylight
// of the door shining a little through it. Its folds are those of the design's (render_unit-park.patch hang_flag); the sway is a light
// movement of the folds that comes to rest (motion.js swayAt), so that the hangar can stand still and draw nothing.

import * as THREE from 'three';
import { FLAG } from './frames.js';
import { LIGHT_PARS } from './materials.js';

const CLOTH = '#27384a'; // the design's navy (art/brand-v2/img/flag-anchor.png)
const TEX = [768, 512];
const STICKER = 0.72; // the sticker's height, of the cloth's (#450: 15 % smaller than it was)

const VERTEX = /* glsl */ `
uniform float uSway, uTime;
varying vec3 vP, vN;
varying vec2 vUv;
vec3 cloth(vec2 uv) {
  float u = uv.x, v = 1.0 - uv.y; // v: 0 at the tube, 1 at the hem
  float sag = 0.05 * abs(sin(3.14159 * u * 6.0)) * pow(1.0 - v, 3.0);
  float wave = uSway * (0.10 * sin(6.2832 * (u * 1.3 - uTime * 0.45)) + 0.05 * sin(6.2832 * (u * 2.9 + uTime * 0.7))) * v;
  float fold = (0.20 * sin(6.2832 * (u * 3.2 + 0.16 * v) + 0.6) + 0.10 * sin(6.2832 * (u * 5.7 - 0.30 * v) + 1.1) + 0.03 * sin(6.2832 * (u * 11.0 + 0.8 * v))) * (0.25 + 0.75 * pow(v, 0.7));
  float curl = 0.16 * max(0.0, u - 0.8) / 0.2 * v * v;
  float x = (u - 0.5) * ${FLAG.w.toFixed(2)} * (1.0 - 0.035 * v) + 0.03 * sin(5.0 * v + 4.0 * u) * v;
  return vec3(x, -0.1 - sag - v * ${FLAG.h.toFixed(2)} + 0.05 * v * sin(6.2832 * u * 1.3), -(fold + wave - curl));
}
void main() {
  vec3 p = cloth(uv), du = cloth(uv + vec2(0.004, 0.0)) - p, dv = cloth(uv + vec2(0.0, 0.004)) - p;
  vec4 w = modelMatrix * vec4(p, 1.0);
  vP = w.xyz; vN = normalize(mat3(modelMatrix) * cross(du, dv)); vUv = uv;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const FRAGMENT = /* glsl */ `
${LIGHT_PARS}
uniform sampler2D uMap;
varying vec3 vP, vN;
varying vec2 vUv;
float fHash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
float fNoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(fHash(i), fHash(i + vec2(1, 0)), f.x), mix(fHash(i + vec2(0, 1)), fHash(i + 1.0), f.x), f.y); }
void main() {
  vec3 albedo = texture2D(uMap, gl_FrontFacing ? vUv : vec2(1.0 - vUv.x, vUv.y)).rgb; // from behind the sticker reads the right way round too (#275)
  float dirt = fNoise(vUv * vec2(6.0, 4.0)) * 0.6 + fNoise(vUv * vec2(19.0, 13.0)) * 0.4;
  albedo *= mix(0.5, 0.82, smoothstep(0.35, 0.6, dirt)) / 0.82 * 0.9;
  vec3 N = normalize(vN), V = normalize(cameraPosition - vP);
  N = faceforward(N, -V, N);
  vec3 c = hangarLight(vP, N, V, albedo, 0.95, 0.0, 1.0, 1.0);
  c += albedo * 0.05 * hangarLight(vP, -N, V, vec3(1.0), 1.0, 0.0, 1.0, 1.0); // the door's light through the cloth
  gl_FragColor = vec4(hangarAir(c), 1.0);
  #include <colorspace_fragment>
}`;

export function createFlag({ light }) {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = TEX;
  const ctx = canvas.getContext('2d');
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const uniforms = { ...light, uMap: { value: map }, uSway: { value: 0 }, uTime: { value: 0 } };
  const cloth = new THREE.Mesh(new THREE.PlaneGeometry(1, 1, 60, 40), new THREE.ShaderMaterial({ uniforms, vertexShader: VERTEX, fragmentShader: FRAGMENT, side: THREE.DoubleSide }));
  cloth.frustumCulled = false;
  const steel = new THREE.MeshBasicMaterial({ color: 0x1a1b1c });
  const rod = (len, r) => new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 10), steel);
  const tube = rod(FLAG.w + 0.3, 0.035);
  tube.rotation.z = Math.PI / 2;
  const group = new THREE.Group();
  group.add(cloth, tube);
  for (const k of [-0.42, 0.42]) { const h = rod(0.55, 0.012); h.position.set(k * FLAG.w, 0.27, 0); group.add(h); }
  for (let k = 0; k < 7; k++) { const t = rod(0.18, 0.018); t.position.set((k / 6 - 0.5) * FLAG.w * 0.985, -0.05, 0); group.add(t); }
  group.position.set(FLAG.x, FLAG.y, FLAG.z);
  let asked = 0, colour = CLOTH, shown = null;
  return {
    group,
    /** The sticker's picture (an <img> or ImageBitmap) on the cloth, in full colour; null: the cloth alone. */
    setSticker(img) {
      shown = img;
      ctx.fillStyle = colour;
      ctx.fillRect(0, 0, TEX[0], TEX[1]);
      if (img) {
        const h = TEX[1] * STICKER, w = h * (img.width / img.height);
        ctx.drawImage(img, (TEX[0] - w) / 2, (TEX[1] - h) / 2, w, h);
      }
      map.needsUpdate = true;
      asked++;
    },
    /** The cloth's colour (sRGB hex): the darkest tone of the player's camo (#313), so the camo sets the army's colour; null: the navy. */
    setCloth(hex) {
      const next = hex ?? CLOTH;
      if (next === colour) return;
      colour = next;
      this.setSticker(shown);
    },
    get version() { return asked; },
    sway(amount, timeS) { uniforms.uSway.value = amount; uniforms.uTime.value = timeS; },
    dispose() { cloth.geometry.dispose(); cloth.material.dispose(); map.dispose(); steel.dispose(); group.traverse((o) => o.geometry?.dispose()); },
  };
}
