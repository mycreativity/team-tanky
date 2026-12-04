// The spray pool (spray.js) as one point cloud: SPRAY_MAX points, one draw call, drawn only
// while a particle lives (a tank moves, or just stopped). Clods are small firm dark lumps,
// drops lighter brown specks, dust and grass puffs large soft discs that fade as they grow.
// Unlit colours picked to sit on the lit ground under the island's sun (PARTICLE_COLORS),
// dimmed a little where the bake says the ground is in a hill's shadow, and hazed like
// everything else (stage.js applyHaze: the haze replaces <fog_fragment>).

import * as THREE from 'three';
import { applyHaze } from './stage.js';
import { sampleHeight, GROUND } from '../world/level.js';
import { mudAt } from '../world/navgrid.js';
import { GAUGE, LENGTH } from './wear_stamp.js';
import { SPRAY_MAX, KINDS, createSprayPool, emitSpray, stepSpray, sprayAlive, sprayKind, sprayAlpha } from './spray.js';

const WET_MUD = 127; // mud weight above which the ground is wet (as src/sim/drive.js)
const PARTICLE_COLORS = { clod: '#3f3226', drop: '#6a5643', dust: '#cdbc9d', puff: '#b9ae8a' }; // sRGB
const SHADE_DIM = 0.55; // colour in full baked shade

const VERTEX = /* glsl */ `
attribute vec4 aParams; // size (m), opacity, kind, light
uniform float uScale;   // pixels per metre at distance 1
varying vec4 vParams;
void main() {
  vec3 transformed = position;
  #include <project_vertex>
  gl_PointSize = aParams.x > 0.0 && aParams.y > 0.0 ? max(1.5, aParams.x * uScale / -mvPosition.z) : 0.0;
  vParams = aParams;
}
`;

const FRAGMENT = /* glsl */ `
uniform vec3 uColors[4];
varying vec4 vParams;
void main() {
  vec2 q = gl_PointCoord * 2.0 - 1.0;
  float r = dot(q, q);
  int kind = int(vParams.z + 0.5);
  float soft = max(1.0 - r, 0.0);
  float edge = kind < 2 ? 1.0 - smoothstep(0.55, 1.0, r) : soft * soft;
  float a = vParams.y * clamp(edge, 0.0, 1.0);
  if (a < 0.01) discard;
  vec3 c = uColors[kind] * vParams.w;
  if (kind == 0) c *= 0.8 + 0.35 * (1.0 - q.y) * 0.5; // a lit top on the lumps
  gl_FragColor = vec4(c, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}
`;

/**
 * @param {object} level the Level
 * @param {object} nav its navigation grid (mud)
 * @returns {{points: THREE.Points, update(tanks, dt, viewportHeight, camera): void, readonly active: boolean}}
 */
export function createSprayView(level, nav) {
  const pool = createSprayPool();
  const positions = new Float32Array(SPRAY_MAX * 3);
  const params = new Float32Array(SPRAY_MAX * 4);
  const light = new Float32Array(SPRAY_MAX).fill(1);
  const geometry = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage);
  const parAttr = new THREE.BufferAttribute(params, 4).setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('position', posAttr);
  geometry.setAttribute('aParams', parAttr);
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Infinity);
  const material = new THREE.ShaderMaterial({
    uniforms: {
      uScale: { value: 500 },
      uColors: { value: KINDS.map((k) => new THREE.Color(PARTICLE_COLORS[k])) },
    },
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    transparent: true,
    depthWrite: false,
  });
  applyHaze(material);
  const points = new THREE.Points(geometry, material);
  points.name = 'spray';
  points.frustumCulled = false;
  points.visible = false;
  points.renderOrder = 2;

  const g = level.ground;
  const weights = [0, 0, 0, 0, 0, 0, 0, 0];
  // One reused answer each, so a frame allocates nothing (emitSpray reads them at once).
  const groundOut = { kind: null, y: 0 }, trackOut = { back: 0, gauge: 0 };
  const ground = (x, z) => {
    const i = Math.min(g.nx - 1, Math.max(0, Math.round((x - level.minX) / g.cell)));
    const j = Math.min(g.nz - 1, Math.max(0, Math.round((z - level.minZ) / g.cell)));
    for (let k = 0; k < GROUND.length; k++) weights[k] = g.data[(j * g.nx + i) * 8 + k];
    groundOut.kind = sprayKind(mudAt(nav, x, z) > WET_MUD, weights);
    groundOut.y = sampleHeight(level, x, z);
    return groundOut;
  };
  // Just behind the ends of the tracks, so the hull does not hide where the spray starts.
  const trackOf = (t) => {
    trackOut.back = (LENGTH[t.kind] ?? LENGTH.unknown) / 2 + 0.2;
    trackOut.gauge = GAUGE[t.kind] ?? GAUGE.unknown;
    return trackOut;
  };
  /** Baked sun visibility (0 to 1) at the nearest bake texel. */
  const bake = level.bake;
  const sunAt = (x, z) => {
    const i = Math.min(bake.nx - 1, Math.max(0, Math.round((x - level.minX) / bake.cell)));
    const j = Math.min(bake.nz - 1, Math.max(0, Math.round((z - level.minZ) / bake.cell)));
    return bake.data[(j * bake.nx + i) * 4] / 255;
  };
  let alive = 0;

  /**
   * One drawn frame: throw spray for `tanks` over `dt` seconds and move it on. `viewportHeight`
   * (drawing-buffer pixels) and `camera` size the points.
   */
  function update(tanks, dt, viewportHeight, camera) {
    dt = Math.min(Math.max(dt, 0), 0.1);
    if (dt > 0) {
      const before = pool.next;
      emitSpray(pool, tanks, dt, ground, trackOf);
      for (let i = before; i !== pool.next; i = (i + 1) % pool.max) {
        light[i] = SHADE_DIM + (1 - SHADE_DIM) * sunAt(pool.x[i], pool.z[i]);
      }
      stepSpray(pool, dt);
    }
    alive = sprayAlive(pool);
    points.visible = alive > 0;
    if (!points.visible) return;
    for (let i = 0; i < pool.max; i++) {
      positions[i * 3] = pool.x[i]; positions[i * 3 + 1] = pool.y[i]; positions[i * 3 + 2] = pool.z[i];
      params[i * 4] = pool.kind[i] >= 0 ? pool.size[i] : 0;
      params[i * 4 + 1] = sprayAlpha(pool, i);
      params[i * 4 + 2] = Math.max(0, pool.kind[i]);
      params[i * 4 + 3] = light[i];
    }
    posAttr.needsUpdate = true;
    parAttr.needsUpdate = true;
    material.uniforms.uScale.value = viewportHeight * camera.projectionMatrix.elements[5] / 2;
  }

  return {
    points, update,
    get active() { return alive > 0; },
    get count() { return alive; },
  };
}
