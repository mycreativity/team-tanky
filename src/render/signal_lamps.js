// The green working lamps of the power buildings (#240): one for each Plant and Tank Works at work, all in one draw call. The glass is in the model
// (dark green, POWER_MODELS.lamp in power_look.js); this draws its light: a small bright disc with a soft glow round it, always turned to the camera.
// The glow is GLOW metres wide, but never under MIN_PX on screen, so it still reads from far; it is hidden behind what stands before it.
//
//   const lamps = createSignalLamps(stage); scene.add(lamps.group);
//   lamps.update([{ x, y, z, level }], camera);   // every drawn frame: world metres, level 0..1 (power_look.js lampPulse); an empty list draws nothing
// Not wired into a match yet (the power task does that).

import * as THREE from 'three';

export const LAMP_MAX = 32; // lamps drawn at once
export const GLOW = 2.8; // metres across
export const MIN_PX = 18; // CSS pixels across at least
export const LAMP_COLOUR = { core: '#8dffa8', glow: '#22e05a' };
export const COIL_COLOUR = { core: '#e8f6ff', glow: '#58c4ff' }; // the Bat's coils while it charges (issue #264)

const VERTEX = /* glsl */ `
attribute float aLevel;
uniform float uScale;  // drawing-buffer pixels per metre at distance 1
uniform float uMinPx;
varying float vLevel;
void main() {
  vec3 transformed = position;
  #include <project_vertex>
  float dist = -mvPosition.z;
  gl_PointSize = max(${GLOW.toFixed(2)} * uScale / max(dist, 1e-3), uMinPx);
  mvPosition.xyz *= max(0.5, 1.0 - 0.6 / max(dist, 1e-3)); // in front of its own glass
  gl_Position = projectionMatrix * mvPosition;
  vLevel = aLevel;
}
`;
const FRAGMENT = /* glsl */ `
uniform vec3 uCore;
uniform vec3 uGlow;
varying float vLevel;
void main() {
  float r = length(gl_PointCoord * 2.0 - 1.0);
  if (r > 1.0) discard;
  float core = 1.0 - smoothstep(0.16, 0.26, r), halo = (1.0 - r) * (1.0 - r);
  // Premultiplied: the disc covers, the halo mostly adds, so it stays green on pale sand too.
  vec3 c = mix(uGlow * halo * 0.9, mix(uGlow, uCore, vLevel), core);
  gl_FragColor = vec4(c, max(core, halo * 0.6)) * vLevel;
  #include <colorspace_fragment>
}
`;

/** @param {object} stage createStage's stage (renderer); `colour` {core, glow} (default the power buildings' green) */
export function createSignalLamps(stage, colour = LAMP_COLOUR) {
  const position = new THREE.BufferAttribute(new Float32Array(LAMP_MAX * 3), 3).setUsage(THREE.DynamicDrawUsage);
  const level = new THREE.BufferAttribute(new Float32Array(LAMP_MAX), 1).setUsage(THREE.DynamicDrawUsage);
  const geometry = new THREE.BufferGeometry().setAttribute('position', position).setAttribute('aLevel', level);
  const material = new THREE.ShaderMaterial({
    uniforms: { uScale: { value: 500 }, uMinPx: { value: MIN_PX }, uCore: { value: new THREE.Color(colour.core) }, uGlow: { value: new THREE.Color(colour.glow) } },
    vertexShader: VERTEX, fragmentShader: FRAGMENT, transparent: true, depthWrite: false, premultipliedAlpha: true,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
  });
  const group = new THREE.Points(geometry, material);
  group.name = 'signal lamps';
  group.frustumCulled = false;
  group.renderOrder = 10; // over the smoke (combat_view.js 8, 9)
  group.visible = false;
  geometry.setDrawRange(0, 0);
  const size = new THREE.Vector2();
  group.onBeforeRender = (renderer, scene, camera) => { // the size on screen also when update() got no camera
    renderer.getDrawingBufferSize(size);
    material.uniforms.uScale.value = (size.y * camera.projectionMatrix.elements[5]) / 2;
  };
  return {
    group,
    update(lamps, camera) {
      let n = 0;
      for (let k = 0; k < lamps.length && n < LAMP_MAX; k++) {
        const l = lamps[k];
        if (!(l.level > 0)) continue;
        position.setXYZ(n, l.x, l.y, l.z); level.setX(n, Math.min(1, l.level)); n++;
      }
      group.visible = n > 0;
      geometry.setDrawRange(0, n);
      if (!n) return;
      position.needsUpdate = true; level.needsUpdate = true;
      stage.renderer.getDrawingBufferSize(size);
      if (camera) material.uniforms.uScale.value = (size.y * camera.projectionMatrix.elements[5]) / 2;
      material.uniforms.uMinPx.value = MIN_PX * stage.renderer.getPixelRatio();
    },
    dispose() { geometry.dispose(); material.dispose(); },
  };
}
