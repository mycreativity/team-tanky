// The Owl's marks on the ground (issue #390, design J08ab, J08s, J08t), from the model of ui/owl.js (`look`): the targets a selected Viper can reach (a disc in a ring, flat
// on the ground, the same for every unit), the orange ring of the order on one, and the enemy's working Owl (a mast that sends, upright, its foot on the place). All of them
// are one instanced quad with one program: one draw call while anything shows, none otherwise. The shapes are worked out per pixel, so there is no picture to load.
// Their size on the screen is always the design's: a target must stay a target for a finger at any zoom. Houses and trees do not hide them, as the Condor's marks.

import * as THREE from 'three';
import { sampleHeight } from '../world/level.js';
import { OPPONENT, OWN, TARGET_COLOR, isOwn } from '../ui/sides.js';

export const MARKS_MAX = 48; // more enemy units than a side may have, and the rest
// Half the quad per kind, CSS px: a flat one lies along the view's axes on the ground, seen from the game's angle it is about 0.77 as high as wide.
export const HALF_PX = Object.freeze([20, 26, 26]); // the target (its ring 26 across), the mast (its box 36 x 32), the order's ring (42 across), each with room for its dark edge
const FOOT_PX = 14; // the mast's box: its foot lies this far under the quad's middle

const VERTEX = /* glsl */ `
attribute vec4 aAt; // x, y, z of the place, the kind
attribute float aAlpha;
uniform float uHeight; // of the canvas, CSS px
uniform vec2 uRight; // the view's right on the ground
varying vec2 vPx; // CSS px from the mark's middle, y down
varying float vKind;
varying float vAlpha;
void main() {
  vKind = aAt.w;
  vAlpha = aAlpha;
  float half_px = vKind < 0.5 ? ${HALF_PX[0].toFixed(1)} : ${HALF_PX[1].toFixed(1)};
  vPx = position.xy * half_px;
  vec4 middle = projectionMatrix * viewMatrix * vec4(aAt.xyz, 1.0);
  if (vKind > 0.5 && vKind < 1.5) { // upright: beside the place on the screen
    gl_Position = middle;
    gl_Position.xy += vec2(vPx.x, -vPx.y + ${FOOT_PX.toFixed(1)}) * 2.0 * middle.w * vec2(projectionMatrix[0][0] / projectionMatrix[1][1], 1.0) / uHeight;
  } else { // flat: a CSS px at the place is this many metres
    float metres = 2.0 * middle.w / (uHeight * projectionMatrix[1][1]);
    vec2 back = vec2(-uRight.y, uRight.x);
    vec2 off = (uRight * vPx.x + back * vPx.y) * metres;
    gl_Position = projectionMatrix * viewMatrix * vec4(aAt.x + off.x, aAt.y, aAt.z + off.y, 1.0);
  }
}
`;
const FRAGMENT = /* glsl */ `
uniform vec3 uInk;
uniform vec3 uOrder;
varying vec2 vPx;
varying float vKind;
varying float vAlpha;
float line(vec2 p, vec2 a, vec2 b) { vec2 d = b - a, q = p - a; return length(q - d * clamp(dot(q, d) / dot(d, d), 0.0, 1.0)); }
float wave(vec2 p, float r) { // the arc of 42 degrees above and below the right (and the left) of the head
  p.x = abs(p.x);
  float a = clamp(atan(p.y, p.x), -0.733, 0.733);
  return length(p - r * vec2(cos(a), sin(a)));
}
void main() {
  float d, w, fill = 0.0; // px from the line, half its weight
  vec3 ink = uInk;
  float far = length(vPx), flat_ = length(vec2(dFdx(far), dFdy(far))) / max(fwidth(vPx.x), 1e-6); // a ring on the ground is lower than wide, its line keeps its weight all round
  if (vKind < 0.5) { // a target: a ring of 26 with a disc of 10 in it
    w = 0.875 * flat_;
    d = min(abs(far - 12.1), far - 5.0 + w);
    fill = far < 12.1 ? 0.16 : 0.0;
  } else if (vKind < 1.5) { // the mast, in its box of 36 x 32 with the foot at (18, 28)
    vec2 p = vPx + vec2(18.0, 14.0);
    d = min(min(line(p, vec2(12.0, 28.0), vec2(18.0, 11.0)), line(p, vec2(18.0, 11.0), vec2(24.0, 28.0))), line(p, vec2(14.5, 21.0), vec2(21.5, 21.0)));
    d = min(d, min(wave(p - vec2(18.0, 11.0), 7.0), wave(p - vec2(18.0, 11.0), 12.5)));
    d = min(d, length(p - vec2(18.0, 11.0)) - 3.0 + 1.25);
    w = 1.25;
  } else { // the ring of an attack order
    d = abs(far - 19.5);
    w = 1.5 * flat_;
    ink = uOrder;
  }
  float px = max(fwidth(vPx.x), fwidth(vPx.y) * 0.5) * 0.75; // half a pixel of the screen, for a smooth edge
  float on = 1.0 - smoothstep(w - px, w + px, d);
  float dark = 0.65 * (1.0 - smoothstep(w, w + 3.5, d)); // the soft dark round it, that keeps it readable on any ground
  float over = max(on, fill);
  float a = over + dark * (1.0 - over);
  if (a * vAlpha < 0.004) discard;
  gl_FragColor = vec4(ink * (over / a), a * vAlpha);
}
`;

const raw = (hex) => new THREE.Color().setStyle(hex, THREE.LinearSRGBColorSpace); // the hex's own components, as the ground marks write them

/** @param {object | null} level */
export function createContactMarks(level) {
  const group = new THREE.Group();
  group.name = 'contact marks';
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  const at = new THREE.InstancedBufferAttribute(new Float32Array(MARKS_MAX * 4), 4), alpha = new THREE.InstancedBufferAttribute(new Float32Array(MARKS_MAX), 1);
  at.setUsage(THREE.DynamicDrawUsage); alpha.setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('aAt', at);
  geometry.setAttribute('aAlpha', alpha);
  geometry.instanceCount = 0;
  const material = new THREE.ShaderMaterial({
    uniforms: { uHeight: { value: 390 }, uRight: { value: new THREE.Vector2(1, 0) }, uInk: { value: raw(OPPONENT.mark) }, uOrder: { value: raw(TARGET_COLOR) } },
    vertexShader: VERTEX, fragmentShader: FRAGMENT, transparent: true, depthWrite: false, depthTest: false, side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'contacts';
  mesh.frustumCulled = false;
  mesh.renderOrder = 59; // over the ground, the units and the fog; under a Condor's handle
  mesh.visible = false;
  const size = new THREE.Vector2(), own = raw(OWN.mark), opponent = raw(OPPONENT.mark);
  mesh.onBeforeRender = (renderer, scene, camera) => {
    material.uniforms.uHeight.value = renderer.getSize(size).y;
    const e = camera.matrixWorld.elements, l = Math.hypot(e[0], e[2]) || 1;
    material.uniforms.uRight.value.set(e[0] / l, e[2] / l);
    material.uniformsNeedUpdate = true;
  };
  group.add(mesh);

  return {
    group, mesh,
    /** Every frame with ui/owl.js `look`. */
    update(look) {
      const n = Math.min(look.count, MARKS_MAX);
      mesh.visible = n > 0;
      geometry.instanceCount = n;
      if (!n) return;
      material.uniforms.uInk.value = isOwn(look.foe) ? own : opponent; // the enemy's colour (blue only in the sandbox, seen from side 1)
      for (let i = 0; i < n; i++) {
        const m = look.marks[i];
        at.setXYZW(i, m.x, (level ? sampleHeight(level, m.x, m.z) : 0) + 0.3, m.z, m.kind);
        alpha.setX(i, m.alpha);
      }
      at.needsUpdate = true; alpha.needsUpdate = true;
    },
    dispose() { geometry.dispose(); material.dispose(); },
  };
}
