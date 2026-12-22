// Draws the explosions of blast_film.js: one instanced quad mesh, so every film and wave on screen together is one draw call.
// A film is a flat picture turned to the camera and depth-tested at the front of its ball, as the soft discs are (combat_view.js): the ground or a hull does not
// cut it in a straight line. A wave lies on the ground. Colours come out times their opacity (premultiplied), so smoke covers and fire adds in the same draw.
//
//   const films = createBlastFilmView(sunDir); scene.add(films.mesh);
//   films.setSheet({texture, meta});   // once it has loaded (textures.js loadBlastFilm); until then `ready` is false and nothing plays
//   films.update(dt, camera);          // every frame

import * as THREE from 'three';
import { applyHaze } from './stage.js';
import { FILM_KIND, createFilms, stepFilms, filmsActive, clearFilms, filmCell, filmAlpha, filmSize } from './blast_film.js';

const VERTEX = /* glsl */ `
attribute vec4 aAt;     // the point (world), kind
attribute vec4 aLook;   // size (m), turn (radians), mirrored (-1 / 1), opacity
attribute vec4 aFrame;  // first picture, second picture, how much of the second, heat
attribute vec4 aBox;    // the part of the whole picture to draw: left, top, right, bottom
attribute vec4 aBoxA;   // the part the first picture's cell holds, and the second's
attribute vec4 aBoxB;
uniform vec2 uGrid;     // columns and rows of the sheet
varying vec4 vUv;       // where in either cell, 0..1
varying vec4 vCell;     // the corner of either cell in the sheet
varying vec4 vLook;     // kind, opacity, mix, heat
varying vec2 vQ;
vec2 cellAt(float i) { return vec2(mod(i, uGrid.x), floor(i / uGrid.x)); }
void main() {
  bool wave = aAt.w > 0.5;
  vec2 p = mix(aBox.xy, aBox.zw, position.xy * 0.5 + 0.5); // in the whole picture, from its top left
  vec2 q = vec2(p.x - 0.5, 0.5 - p.y);
  vec3 transformed = aAt.xyz;
  if (wave) transformed += vec3(q.x, 0.0, -q.y) * aLook.x;
  #include <project_vertex>
  float c = cos(aLook.y), s = sin(aLook.y);
  q.x *= aLook.z;
  if (!wave) mvPosition.xy += vec2(q.x * c - q.y * s, q.x * s + q.y * c) * aLook.x;
  // Depth-tested nearer to the camera, at the same place on screen: a film at the front of its ball, a wave a few metres up.
  mvPosition.xyz *= max(0.5, 1.0 - (wave ? 4.0 : 0.3 * aLook.x) / max(-mvPosition.z, 1e-3));
  gl_Position = projectionMatrix * mvPosition;
  vUv = vec4((p - aBoxA.xy) / (aBoxA.zw - aBoxA.xy), (p - aBoxB.xy) / (aBoxB.zw - aBoxB.xy));
  vCell = vec4(cellAt(aFrame.x), cellAt(aFrame.y));
  vLook = vec4(aAt.w, aLook.w, aFrame.z, aFrame.w);
  vQ = q * 2.0;
}
`;

const FRAGMENT = /* glsl */ `
uniform sampler2D uFilm;
uniform vec2 uGrid;
uniform float uFront;   // 0: the sun stands behind the smoke, 1: behind the camera
uniform vec3 uSoot, uLit, uRed, uOrange, uYellow, uPale, uDust;
varying vec4 vUv;
varying vec4 vCell;
varying vec4 vLook;
varying vec2 vQ;
void main() {
  vec3 own = vec3(0.0); // light of its own: not hazed
  if (vLook.x < 0.5) {
    vec4 t = mix(texture2D(uFilm, (vCell.xy + clamp(vUv.xy, 0.0, 1.0)) / uGrid), texture2D(uFilm, (vCell.zw + clamp(vUv.zw, 0.0, 1.0)) / uGrid), vLook.z);
    float heat = t.g * t.g * vLook.w, lit = mix(t.r, t.b, uFront) / max(t.a, 0.02);
    float a = max(smoothstep(0.04, 0.8, t.a), smoothstep(0.0, 0.12, heat) * smoothstep(0.0, 0.5, t.a)) * vLook.y; // fire hides what is behind it
    if (a < 0.004) discard;
    gl_FragColor = vec4((uSoot + uLit * lit * sqrt(lit)) * (1.0 - smoothstep(0.02, 0.3, heat)), a); // the glowing gas shows no sunlight
    // The game has no tone mapping, so the colours of the fire are set step by step: deep red, orange, yellow, and pale only in the first flash.
    vec3 fire = mix(uRed * smoothstep(0.0, 0.1, heat), uOrange, smoothstep(0.05, 0.26, heat));
    own = mix(mix(fire, uYellow, smoothstep(0.2, 0.55, heat)), uPale, smoothstep(0.45, 0.9, heat)) * a;
  } else {
    // The dust a pressure wave drives out, a ring broken up a little, and inside it the light of the fire on the ground, which goes faster than the dust.
    float r = length(vQ), ang = atan(vQ.y, vQ.x), g = max(0.0, 1.0 - r * r);
    float a = smoothstep(0.55, 0.88, r) * (1.0 - smoothstep(0.92, 1.0, r)) * (0.75 + 0.25 * sin(ang * 7.0 + r * 9.0) * sin(ang * 3.0)) * vLook.y * 0.5;
    own = uOrange * (g * vLook.y * vLook.y * vLook.y * 0.55);
    if (a < 0.004 && own.r < 0.004) discard;
    gl_FragColor = vec4(uDust, a);
  }
  #include <fog_fragment>
  float a = gl_FragColor.a, k = max(a, 0.02);
  gl_FragColor.rgb = gl_FragColor.rgb * (a / k) + own / k; // tone-mapped as one colour, then times the opacity
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  gl_FragColor.rgb *= k;
}
`;

const linear = (hex, gain = 1) => new THREE.Color(hex).multiplyScalar(gain);
const WHOLE = [0, 0, 1, 1];

/** `sunDir`: the level's sun {x, y, z} (which side of the smoke it lights for this camera). */
export function createBlastFilmView(sunDir) {
  const pool = createFilms(), n = pool.max;
  let sheet = null;
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, 1, 0, 1, 1, 0, 1, -1, 0, -1, -1, 0]), 3)); // y runs down, as the picture's rows
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  const attrs = ['aAt', 'aLook', 'aFrame', 'aBox', 'aBoxA', 'aBoxB'].map((name) => {
    const a = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4).setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute(name, a);
    return a;
  });
  const [at, look, frame, box, boxA, boxB] = attrs.map((a) => a.array);
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Infinity);
  geometry.instanceCount = 0;
  const material = applyHaze(new THREE.ShaderMaterial({
    uniforms: {
      uFilm: { value: null }, uGrid: { value: new THREE.Vector2(1, 1) }, uFront: { value: 0 },
      uSoot: { value: linear('#0c0a08') }, uLit: { value: linear('#8a7763') }, uDust: { value: linear('#b39a74') },
      uRed: { value: linear('#8a3a10') }, uOrange: { value: linear('#f2600f') }, uYellow: { value: linear('#ffb83a') }, uPale: { value: linear('#fff0b8') },
    },
    vertexShader: VERTEX, fragmentShader: FRAGMENT, transparent: true, depthWrite: false,
    blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor, // what it hides gets no contact shadow (effects.js reads the alpha)
  }));
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'explosions';
  mesh.frustumCulled = false;
  mesh.renderOrder = 11; // over the soft smoke, the sparks, the shells and the lamps (signal_lamps.js 10)
  mesh.visible = false;
  const order = [], depth = new Float32Array(n), cell = {}, ahead = new THREE.Vector3();
  const farFirst = (a, b) => depth[b] - depth[a];
  return {
    mesh, pool,
    get ready() { return sheet !== null; },
    get active() { return filmsActive(pool); },
    /** The sheet has loaded: `texture` (top row first) and `meta` (explosion.json). */
    setSheet({ texture, meta }) {
      sheet = meta;
      material.uniforms.uFilm.value = texture;
      material.uniforms.uGrid.value.set(meta.cols, meta.rows);
    },
    /** One drawn frame, `dt` seconds after the last, seen by `camera`. */
    update(dt, camera) {
      stepFilms(pool, dt);
      order.length = 0;
      if (sheet && camera) {
        camera.getWorldDirection(ahead);
        material.uniforms.uFront.value = 0.5 - 0.5 * ((ahead.x * sunDir.x + ahead.z * sunDir.z) / ((Math.hypot(ahead.x, ahead.z) || 1) * (Math.hypot(sunDir.x, sunDir.z) || 1)));
        for (let i = 0; i < n; i++) {
          if (!pool.live[i]) continue;
          order.push(i); // the waves under every film, then the far ones first, then those that go over all
          depth[i] = pool.x[i] * ahead.x + pool.z[i] * ahead.z + (pool.kind[i] === FILM_KIND.wave ? 1e6 : pool.over[i] ? -1e6 : 0);
        }
        order.sort(farFirst);
      }
      for (let k = 0; k < order.length; k++) {
        const i = order[k], j = k * 4, size = filmSize(pool, i), film = pool.kind[i] === FILM_KIND.film;
        filmCell(sheet, pool.age[i] * pool.rate[i], cell);
        const up = film ? (sheet.aim / sheet.view) * size + pool.rise[i] * pool.age[i] : 0.4, a = film ? sheet.box[cell.a] : WHOLE, b = film ? sheet.box[cell.b] : WHOLE, whole = film ? cell.box : WHOLE;
        at[j] = pool.x[i]; at[j + 1] = pool.y[i] + up; at[j + 2] = pool.z[i]; at[j + 3] = pool.kind[i];
        look[j] = size; look[j + 1] = pool.turn[i]; look[j + 2] = pool.flip[i]; look[j + 3] = filmAlpha(pool, i);
        frame[j] = cell.a; frame[j + 1] = cell.b; frame[j + 2] = cell.mix; frame[j + 3] = pool.heat[i];
        for (let c = 0; c < 4; c++) { box[j + c] = whole[c]; boxA[j + c] = a[c]; boxB[j + c] = b[c]; }
      }
      mesh.visible = order.length > 0;
      geometry.instanceCount = order.length;
      if (order.length) for (const a of attrs) a.needsUpdate = true;
    },
    reset() { clearFilms(pool); mesh.visible = false; },
    dispose() { geometry.dispose(); material.uniforms.uFilm.value?.dispose(); material.dispose(); },
  };
}
