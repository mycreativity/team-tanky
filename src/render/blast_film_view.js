// Draws the explosions of blast_film.js: one instanced quad mesh, so every film and wave on screen together is one draw call, whichever film of the sheet it plays.
// A film is a flat picture turned to the camera and depth-tested at the front of its ball, as the soft discs are (combat_view.js): the ground or a hull does not
// cut it in a straight line. A wave lies on the ground. Colours come out times their opacity (premultiplied), so smoke covers and fire adds in the same draw.
// A big explosion is drawn several times larger than its picture in the sheet. What is missing then comes from a small tiling noise (grain()): it bends the edges
// a little and puts folds in the smoke and the fire, drifting up with them. On a small explosion the noise is finer than a pixel and averages out by itself.
//
//   const films = createBlastFilmView(sunDir); scene.add(films.mesh);
//   films.setSheet({texture, meta});   // once it has loaded (textures.js loadBlastFilm); until then `ready` is false and nothing plays
//   films.textures                     // to the graphics card behind the loading screen (prewarm.js), not in the frame of the first explosion; with the sheet once it is here
//   films.update(dt, camera);          // every frame

import * as THREE from 'three';
import { applyHaze } from './stage.js';
import { FILMS, FILM_KIND, createFilms, stepFilms, filmsActive, clearFilms, filmCell, filmAlpha, filmSize } from './blast_film.js';

const VERTEX = /* glsl */ `
attribute vec4 aAt;     // the point (world), the age in seconds (a wave: -1, a flash: -2)
attribute vec4 aLook;   // size (m), turn (radians), mirrored (-1 / 1), opacity
attribute vec4 aMore;   // how much sun the smoke shows, height for each metre of width, how much of the smoke is earth (below 0: a flame, how much shows through it), how strong the noise is
attribute vec4 aCells;  // the corner of the first picture's cell in the sheet, and of the second's
attribute vec4 aFrame;  // a cell's size in the sheet (across, down), how much of the second picture, heat
attribute vec4 aBox;    // the part of the whole picture to draw: left, top, right, bottom
attribute vec4 aBoxA;   // the part the first picture's cell holds, and the second's
attribute vec4 aBoxB;
varying vec4 vUv;       // where in either cell, 0..1
varying vec4 vCell;     // the corner of either cell in the sheet
varying vec4 vLook;     // how much sun the smoke shows (a wave: -1), opacity, mix, heat
varying vec4 vQ;        // where in the whole picture, -1..1, and a cell's size in the sheet
varying vec4 vGrain;    // where in the noise, how much of the smoke is earth (aMore.z), how strong the noise is
varying vec4 vBend;     // from the whole picture to either cell
void main() {
  bool wave = aAt.w < -0.5 && aAt.w > -1.5, flash = aAt.w < -1.5;
  vec2 u = position.xy * 0.5 + 0.5;
  if (aLook.z < 0.0) u.x = 1.0 - u.x; // mirrored: the other side of the picture on this corner, so that the quad still faces the camera (turned away it is not drawn)
  vec2 p = mix(aBox.xy, aBox.zw, u); // in the whole picture, from its top left
  vec2 q = vec2(p.x - 0.5, 0.5 - p.y);
  vec3 transformed = aAt.xyz;
  if (wave) transformed += vec3(q.x, 0.0, -q.y) * aLook.x;
  #include <project_vertex>
  float c = cos(aLook.y), s = sin(aLook.y);
  q *= vec2(aLook.z, aMore.y);
  if (!wave) mvPosition.xy += vec2(q.x * c - q.y * s, q.x * s + q.y * c) * aLook.x;
  // Depth-tested nearer to the camera, at the same place on screen: a film at the front of its ball, a wave a few metres up.
  mvPosition.xyz *= max(0.5, 1.0 - (wave ? 4.0 : 0.3 * aLook.x) / max(-mvPosition.z, 1e-3));
  gl_Position = projectionMatrix * mvPosition;
  vUv = vec4((p - aBoxA.xy) / (aBoxA.zw - aBoxA.xy), (p - aBoxB.xy) / (aBoxB.zw - aBoxB.xy));
  vCell = aCells;
  vLook = vec4(flash ? -2.0 : wave ? -1.0 : aMore.x, aLook.w, aFrame.z, aFrame.w);
  vQ = vec4(q * 2.0, aFrame.xy);
  vGrain = vec4(q * 3.0 + vec2(aLook.y, -0.09 * aAt.w), aMore.zw);
  vBend = vec4(1.0 / (aBoxA.zw - aBoxA.xy), 1.0 / (aBoxB.zw - aBoxB.xy));
}
`;

const FRAGMENT = /* glsl */ `
uniform sampler2D uFilm;
uniform sampler2D uGrain;
uniform vec3 uFine;     // how much the noise bends (share of the picture), folds the smoke, folds the fire
uniform float uFront;   // 0: the sun stands behind the smoke, 1: behind the camera
uniform vec3 uSoot, uLit, uClod, uClay, uRed, uOrange, uYellow, uPale, uDust;
varying vec4 vUv;
varying vec4 vCell;
varying vec4 vLook;
varying vec4 vQ;
varying vec4 vGrain;
varying vec4 vBend;
void main() {
  vec3 own = vec3(0.0); // light of its own: not hazed
  if (vLook.x >= 0.0) {
    vec3 fine = (texture2D(uGrain, vGrain.xy).rgb - 0.5) * vGrain.w;
    vec4 at = clamp(vUv + (fine.rg * uFine.x).xyxy * vBend, 0.0, 1.0);
    vec4 t = mix(texture2D(uFilm, vCell.xy + at.xy * vQ.zw), texture2D(uFilm, vCell.zw + at.zw * vQ.zw), vLook.z);
    float heat = t.g * t.g * vLook.w * (1.0 + fine.b * uFine.z), lit = mix(t.r, t.b, uFront) / max(t.a, 0.02) * (1.0 + fine.b * uFine.y);
    float a = max(smoothstep(0.04, 0.8, t.a), smoothstep(0.0, 0.12, heat) * smoothstep(0.0, 0.5, t.a)) * vLook.y, earth = max(vGrain.z, 0.0); // fire hides what is behind it
    if (a < 0.004) discard;
    gl_FragColor = vec4((mix(uSoot, uClod, earth) + mix(uLit, uClay, earth) * (vLook.x * lit * sqrt(lit))) * (1.0 - smoothstep(0.0, 0.07, heat)), a); // glowing gas shows no sunlight: black soot round the last of the fire, not pink smoke
    // The game has no tone mapping, so the colours of the fire are set step by step: deep red, orange, yellow, and pale only in the first flash.
    vec3 fire = mix(uRed * smoothstep(0.0, 0.14, heat), uOrange, smoothstep(0.06, 0.32, heat));
    own = mix(mix(fire, uYellow, smoothstep(0.24, 0.58, heat)), uPale, smoothstep(0.5, 0.95, heat)) * a;
    gl_FragColor.a *= 1.0 + min(vGrain.z, 0.0); // a flame is light: the ground shows through it
  } else if (vLook.x < -1.5) { // a flash (#375): white, soft at its edge, over everything
    float g = max(0.0, 1.0 - dot(vQ.xy, vQ.xy)), a = min(1.0, 1.6 * g * g) * vLook.y;
    if (a < 0.004) discard;
    gl_FragColor = vec4(vec3(0.0), a);
    own = mix(uPale, vec3(1.0), smoothstep(0.1, 0.6, g)) * a;
  } else {
    // The dust a pressure wave drives out, a ring broken up a little, and inside it the light of the fire on the ground, which goes faster than the dust.
    float r = length(vQ.xy), ang = atan(vQ.y, vQ.x), g = max(0.0, 1.0 - r * r);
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

const EARTH_BACK = 4; // metres: what a shell throws up is drawn as though it stood this much further off, so under the fire of that shell in the middle of it

const GRAIN = 128; // texels across the noise
/** Noise that tiles, for uGrain: r and g which way a spot is bent, b the folds (round lumps with dark creases between them). Made here: nothing to download. */
function grain() {
  let seed = 7;
  const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }; // the same noise every time
  const wrap = (v, n) => ((v % n) + n) % n, ease = (t) => t * t * t * (t * (t * 6 - 15) + 10);
  const layer = (cells) => { // gradient noise with `cells` lumps across, about -1..1, at (x, y) in 0..1
    const turn = Float32Array.from({ length: cells * cells }, () => rand() * Math.PI * 2);
    return (x, y) => {
      const px = wrap(x, 1) * cells, py = wrap(y, 1) * cells, i = Math.floor(px), j = Math.floor(py), u = px - i, v = py - j, a = ease(u), b = ease(v);
      const n = (p, q) => { const t = turn[wrap(j + q, cells) * cells + wrap(i + p, cells)]; return Math.cos(t) * (u - p) + Math.sin(t) * (v - q); };
      return 1.5 * ((n(0, 0) * (1 - a) + n(1, 0) * a) * (1 - b) + (n(0, 1) * (1 - a) + n(1, 1) * a) * b);
    };
  };
  const bend = [0, 1].map(() => [layer(7), layer(15), layer(31)]), folds = [layer(6), layer(13), layer(27)], data = new Uint8Array(GRAIN * GRAIN * 4), byte = (v) => 127.5 + 127.5 * Math.min(1, Math.max(-1, v));
  for (let j = 0; j < GRAIN; j++) for (let i = 0; i < GRAIN; i++) {
    const x = i / GRAIN, y = j / GRAIN, [r, g] = bend.map(([a, b, c]) => a(x, y) * 0.55 + b(x, y) * 0.3 + c(x, y) * 0.15), p = x + 0.09 * r, q = y + 0.09 * g; // the folds lie along no axis: they are bent themselves
    const crease = Math.abs(folds[0](p, q)) * 0.5 + Math.abs(folds[1](p, q)) * 0.32 + Math.abs(folds[2](p, q)) * 0.18; // 0 in a crease
    data.set([byte(r * 1.6), byte(g * 1.6), byte(crease * 5 - 1.1), 255], (j * GRAIN + i) * 4);
  }
  const t = new THREE.DataTexture(data, GRAIN, GRAIN, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

const linear = (hex, gain = 1) => new THREE.Color(hex).multiplyScalar(gain);
const WHOLE = [0, 0, 1, 1];

/** `sunDir`: the level's sun {x, y, z} (which side of the smoke it lights for this camera). */
export function createBlastFilmView(sunDir) {
  const pool = createFilms(), n = pool.max;
  let sheet = null;
  const reel = []; // its films, by the number a slot keeps
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, 1, 0, 1, 1, 0, 1, -1, 0, -1, -1, 0]), 3)); // y runs down, as the picture's rows
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  const attrs = ['aAt', 'aLook', 'aCells', 'aFrame', 'aBox', 'aBoxA', 'aBoxB'].map((name) => {
    const a = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4).setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute(name, a);
    return a;
  });
  const [at, look, cells, frame, box, boxA, boxB] = attrs.map((a) => a.array), more = new Float32Array(n * 4);
  const aMore = new THREE.InstancedBufferAttribute(more, 4).setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('aMore', aMore); attrs.push(aMore);
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Infinity);
  geometry.instanceCount = 1; // until the first explosion one picture without size, hidden: prewarm.js draws it, so that the card has all this before a battle
  const material = applyHaze(new THREE.ShaderMaterial({
    uniforms: {
      uFilm: { value: null }, uGrain: { value: grain() }, uFine: { value: new THREE.Vector3(0.016, 0.5, 1) }, uFront: { value: 0 },
      uSoot: { value: linear('#0c0a08') }, uLit: { value: linear('#8a7763') }, uDust: { value: linear('#b39a74') },
      uClod: { value: linear('#2a1d12') }, uClay: { value: linear('#94764f') }, // thrown earth: dark clods, the dust of the valley's ground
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
    get textures() { return [material.uniforms.uGrain.value, material.uniforms.uFilm.value].filter(Boolean); },
    /** What it plays from (explosion.json), null until it has loaded. */
    get sheet() { return sheet; },
    get ready() { return sheet !== null; },
    get active() { return filmsActive(pool); },
    /** True while an explosion plays (not only a ruin that burns). */
    get busy() { return filmsActive(pool, true); },
    /** The sheet has loaded: `texture` (top row first) and `meta` (explosion.json). */
    setSheet({ texture, meta }) {
      sheet = meta;
      reel.length = 0;
      for (const name of FILMS) reel.push(meta.films[name] ?? meta.films.hq);
      material.uniforms.uFilm.value = texture;
    },
    /** One drawn frame, `dt` seconds after the last, seen by `camera`. */
    update(dt, camera) {
      stepFilms(pool, dt);
      order.length = 0;
      if (sheet && camera) {
        camera.getWorldDirection(ahead);
        material.uniforms.uFront.value = 0.5 - 0.5 * ((ahead.x * sunDir.x + ahead.z * sunDir.z) / ((Math.hypot(ahead.x, ahead.z) || 1) * (Math.hypot(sunDir.x, sunDir.z) || 1)));
        for (let i = 0; i < n; i++) {
          if (!pool.live[i] || pool.age[i] < 0) continue; // not there, or it starts a moment later
          order.push(i); // the waves under every film, then the far ones first, then those that go over all
          depth[i] = pool.x[i] * ahead.x + pool.z[i] * ahead.z + (pool.kind[i] === FILM_KIND.wave ? 1e6 : pool.over[i] ? -1e6 : reel[pool.film[i]].earth ? EARTH_BACK : 0);
        }
        order.sort(farFirst);
      }
      for (let k = 0; k < order.length; k++) {
        const i = order[k], j = k * 4, size = filmSize(pool, i), film = pool.kind[i] === FILM_KIND.film, f = reel[pool.film[i]], w = f.cell / sheet.width, h = f.cell / sheet.height;
        const time = pool.skip[i] + pool.age[i] * pool.rate[i]; // of the simulation
        filmCell(f, time, cell);
        const up = film ? (f.aim / f.view) * size + pool.rise[i] * pool.age[i] : pool.kind[i] === FILM_KIND.flash ? 0 : 0.4, a = film ? f.box[cell.a] : WHOLE, b = film ? f.box[cell.b] : WHOLE, whole = film ? cell.box : WHOLE;
        at[j] = pool.x[i]; at[j + 1] = pool.y[i] + up; at[j + 2] = pool.z[i]; at[j + 3] = film ? pool.age[i] : -pool.kind[i];
        look[j] = size; look[j + 1] = pool.turn[i]; look[j + 2] = pool.flip[i]; look[j + 3] = filmAlpha(pool, i);
        cells[j] = f.x / sheet.width + (cell.a % f.cols) * w; cells[j + 1] = f.y / sheet.height + Math.floor(cell.a / f.cols) * h;
        cells[j + 2] = f.x / sheet.width + (cell.b % f.cols) * w; cells[j + 3] = f.y / sheet.height + Math.floor(cell.b / f.cols) * h;
        frame[j] = w; frame[j + 1] = h; frame[j + 2] = cell.mix; frame[j + 3] = pool.heat[i];
        more[j] = pool.light[i] * (f.earth ? 1 : 0.4 + 0.6 * Math.min(1, time / 1.8)); more[j + 1] = pool.tall[i]; more[j + 2] = f.earth ?? -pool.clear[i]; more[j + 3] = f.grain ?? 1; // sooty while it burns, paler as it thins; earth is lit from the start
        for (let c = 0; c < 4; c++) { box[j + c] = whole[c]; boxA[j + c] = a[c]; boxB[j + c] = b[c]; }
      }
      mesh.visible = order.length > 0;
      geometry.instanceCount = order.length;
      if (order.length) for (const a of attrs) a.needsUpdate = true;
    },
    reset() { clearFilms(pool); mesh.visible = false; },
    dispose() { geometry.dispose(); material.uniforms.uFilm.value?.dispose(); material.uniforms.uGrain.value.dispose(); material.dispose(); },
  };
}
