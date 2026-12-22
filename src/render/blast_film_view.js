// Draws the explosions of blast_film.js: one instanced quad mesh, so all the films, glows and rings on screen are one draw call.
// A film is a flat picture turned to the camera and depth-tested at the front of its ball, as the soft discs are (combat_view.js): the ground or a hull does not
// cut it in a straight line. A ring lies on the ground. Colours come out times their opacity (premultiplied), so smoke covers and fire adds in the same draw.

import * as THREE from 'three';
import { applyHaze } from './stage.js';
import { FILM, FILM_KIND, createFilms, stepFilms, filmsActive, clearFilms, filmCell, filmAlpha, filmSize } from './blast_film.js';

const VERTEX = /* glsl */ `
attribute vec4 aAt;    // the point (world), kind
attribute vec4 aLook;  // size (m), turn (radians), mirrored (-1 / 1), opacity
attribute vec4 aFrame; // first cell, second cell, how much of the second, heat
uniform vec2 uCell;    // the size of a cell in the sheet
varying vec2 vUvA;
varying vec2 vUvB;
varying vec4 vLook;    // kind, opacity, mix, heat
varying vec2 vQ;
vec2 cellUv(float i, vec2 q) {
  vec2 c = vec2(mod(i, ${FILM.cols.toFixed(1)}), floor(i / ${FILM.cols.toFixed(1)}));
  return (c + clamp(q * 0.5 + 0.5, ${(1 / FILM.cell).toFixed(6)}, ${(1 - 1 / FILM.cell).toFixed(6)})) * uCell;
}
void main() {
  vec2 q = position.xy;
  vec3 transformed = aAt.xyz;
  bool flat_ = aAt.w > 1.5;
  if (flat_) transformed += vec3(q.x, 0.0, -q.y) * 0.5 * aLook.x;
  #include <project_vertex>
  float c = cos(aLook.y), s = sin(aLook.y);
  if (!flat_) mvPosition.xy += vec2(q.x * c - q.y * s, q.x * s + q.y * c) * 0.5 * aLook.x;
  // Depth-tested nearer to the camera, at the same place on screen: a film at the front of its ball, a ring a few metres up.
  mvPosition.xyz *= max(0.5, 1.0 - (flat_ ? 4.0 : 0.3 * aLook.x) / max(-mvPosition.z, 1e-3));
  gl_Position = projectionMatrix * mvPosition;
  vec2 m = vec2(q.x * aLook.z, -q.y); // the sheet's rows run from the top
  vUvA = cellUv(aFrame.x, m); vUvB = cellUv(aFrame.y, m);
  vLook = vec4(aAt.w, aLook.w, aFrame.z, aFrame.w);
  vQ = q;
}
`;

const FRAGMENT = /* glsl */ `
uniform sampler2D uFilm;
uniform float uFront;  // 0: the sun stands behind the smoke, 1: behind the camera
uniform vec3 uSoot, uLit, uRed, uOrange, uYellow, uDust;
varying vec2 vUvA;
varying vec2 vUvB;
varying vec4 vLook;
varying vec2 vQ;
void main() {
  vec3 own = vec3(0.0); // light of its own: not hazed
  if (vLook.x < 0.5) {
    vec4 t = mix(texture2D(uFilm, vUvA), texture2D(uFilm, vUvB), vLook.z);
    float heat = t.g * t.g * vLook.w;
    float a = max(t.a, smoothstep(0.0, 0.12, heat) * smoothstep(0.0, 0.5, t.a)) * vLook.y; // fire hides what is behind it
    if (a < 0.004) discard;
    gl_FragColor = vec4(uSoot + uLit * (mix(t.r, t.b, uFront) / max(t.a, 0.02)), a);
    // Dark red at the edge, orange, then yellow only in the heart of a lobe.
    own = (uRed * smoothstep(0.0, 0.14, heat) + uOrange * smoothstep(0.06, 0.62, heat) + uYellow * smoothstep(0.5, 1.1, heat)) * a;
  } else if (vLook.x < 1.5) {
    float g = max(0.0, 1.0 - dot(vQ, vQ));
    gl_FragColor = vec4(0.0);
    own = uOrange * (g * g * vLook.y);
  } else {
    float r = length(vQ), ang = atan(vQ.y, vQ.x);
    float band = smoothstep(0.5, 0.86, r) * (1.0 - smoothstep(0.9, 1.0, r)) * (0.75 + 0.25 * sin(ang * 7.0 + r * 9.0) * sin(ang * 3.0));
    float a = band * vLook.y;
    if (a < 0.004) discard;
    gl_FragColor = vec4(uDust, a);
  }
  #include <fog_fragment>
  float a = gl_FragColor.a, k = max(a, 0.02);
  gl_FragColor.rgb += own / k; // tone-mapped as one colour, then times the opacity
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  gl_FragColor.rgb *= k;
}
`;

const linear = (hex, gain = 1) => new THREE.Color(hex).multiplyScalar(gain);

/** `texture`: the sheet (NoColorSpace, top row first, not premultiplied by the loader). `sunDir`: the level's sun {x, y, z}. */
export function createBlastFilmView(texture, sunDir) {
  const pool = createFilms(), n = pool.max;
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  const attrs = ['aAt', 'aLook', 'aFrame'].map((name) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4).setUsage(THREE.DynamicDrawUsage); geometry.setAttribute(name, a); return a; });
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Infinity);
  const material = applyHaze(new THREE.ShaderMaterial({
    uniforms: {
      uFilm: { value: texture }, uCell: { value: new THREE.Vector2(1 / FILM.cols, 1 / FILM.rows) }, uFront: { value: 0 },
      uSoot: { value: linear('#100d0b') }, uLit: { value: linear('#8c7b67') }, uRed: { value: linear('#8a1a05', 1.1) }, uOrange: { value: linear('#ff6a14', 1.5) }, uYellow: { value: linear('#ffc860', 2.2) }, uDust: { value: linear('#b39a74') },
    },
    vertexShader: VERTEX, fragmentShader: FRAGMENT, transparent: true, depthWrite: false,
    blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor, // what it hides gets no contact shadow (effects.js reads the alpha)
  }));
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'explosions';
  mesh.frustumCulled = false;
  mesh.renderOrder = 8.5; // over the soft smoke, under the sparks and the shells
  mesh.visible = false;
  const order = [], depth = new Float32Array(n), cell = {}, ahead = new THREE.Vector3();
  const view = {
    mesh, pool,
    get active() { return filmsActive(pool); },
    reset() { clearFilms(pool); mesh.visible = false; },
    /** One drawn frame, `dt` seconds after the last, seen by `camera`. */
    update(dt, camera) {
      stepFilms(pool, dt);
      camera.getWorldDirection(ahead);
      const flat = Math.hypot(ahead.x, ahead.z) || 1, sun = Math.hypot(sunDir.x, sunDir.z) || 1;
      material.uniforms.uFront.value = 0.5 - 0.5 * ((ahead.x * sunDir.x + ahead.z * sunDir.z) / (flat * sun));
      order.length = 0;
      for (let i = 0; i < n; i++) if (pool.live[i] && !(pool.wait[i] > 0)) { order.push(i); depth[i] = (pool.x[i] * ahead.x + pool.z[i] * ahead.z) - (pool.kind[i] === FILM_KIND.film ? 0 : 1000 * (3 - pool.kind[i])); }
      order.sort((a, b) => depth[b] - depth[a]); // far ones first; rings and glows lie under them all
      order.sort((a, b) => pool.kind[b] - pool.kind[a]);
      for (let k = 0; k < order.length; k++) {
        const i = order[k], size = filmSize(pool, i), film = pool.kind[i] === FILM_KIND.film;
        filmCell(pool.age[i] * pool.rate[i], cell);
        const up = film ? (FILM.aim / FILM.view) * size + pool.rise[i] * pool.age[i] : 0.4;
        attrs[0].array.set([pool.x[i], pool.y[i] + up, pool.z[i], pool.kind[i]], k * 4);
        attrs[1].array.set([size, pool.turn[i], pool.flip[i], filmAlpha(pool, i)], k * 4);
        attrs[2].array.set([cell.a, cell.b, cell.mix, pool.heat[i]], k * 4);
      }
      mesh.visible = order.length > 0;
      geometry.instanceCount = order.length;
      if (order.length) for (const a of attrs) { a.clearUpdateRanges?.(); a.needsUpdate = true; }
    },
    dispose() { geometry.dispose(); material.dispose(); },
  };
  return view;
}
