// Screen effects, the `effects` quality layer (on by default; ?q=effects:off draws the scene
// straight to the canvas as before). A minimal own post pipeline rather than three's
// EffectComposer: one multisampled render target with a depth texture, two half-resolution
// passes for the contact shadows and one full-resolution composite to the canvas.
//
//   1. scene  -> sceneTarget (full size, colour + depth texture; 4x MSAA, 2x from a pixel
//              ratio of 1.5 up, none from 2 up: effects_maps.js msaaSamples)
//   2. ao     -> aoTarget (half size): soft contact shadows, a light screen-space ambient
//              occlusion from the depth alone (normals from neighbouring depths)
//   3. aoBlur -> aoBlurTarget (half size): depth-aware 4 x 4 blur, removes the 4 x 4 noise
//   4. composite -> canvas: tilt-shift blur by screen height (and a little by depth), the
//              contact shadows, the atmospheric veil and the sun glow
//
// How much blur, veil and glow each part of the screen gets comes from effects_maps.js
// (no Three.js, tested), baked into a 64 x 36 texture. The page vignette (L6) stays a CSS
// overlay on top.
//
// Colour: the scene shaders mix the haze in plain sRGB after their colour conversion
// (stage.js). three.js compiles them for linear output when they draw into a render target,
// unless the target is flagged isXRRenderTarget; then it uses the target texture's colour
// space, as for the canvas. So the scene target is flagged, its texture is sRGB, and its
// storage is plain RGBA8 (internalFormat), so nothing decodes or encodes it again: the
// target holds exactly the bytes the canvas would have held, and with every effect at zero
// the composite reproduces the plain path's colours: the 8 x 8 probe blocks of checkColour
// agree within CHECK_TOLERANCE. It is no longer pixel for pixel anywhere: with effects:on the
// canvas has no MSAA of its own (stage.js `antialias`, it only receives the composite quad),
// so the plain path drawn for the check has hard edges while the scene target has 4x / 2x /
// no MSAA by pixel ratio; only the edges differ and they average out in the probe blocks.
// This leans on three.js r160 internals (WebGLPrograms and WebGLRenderer pick the output
// colour space by isXRRenderTarget; WebGLTextures honours texture.internalFormat for render
// targets). Pinned with the vendored three (README, "Three.js version"): a different
// REVISION warns at creation, and with ?debug the first frame is checked against the plain
// path (checkColour), which warns if the effects path's colours drift.

import * as THREE from 'three';
import { buildScreenMap, sunScreenDirection, msaaSamples, SEA_SURFACE_Y, SEA_SHADE_MARGIN } from './effects_maps.js';
import { SUN_DIR } from './stage.js';

const PINNED_REVISION = '160'; // the colour trick above is checked against this three.js
const CHECK_TOLERANCE = 3; // levels of 255: mean difference of a probe block (MSAA edges average out)

// Contact shadows. Radius in metres around each point; occluders must rise more than
// AO_BIAS (a cosine, about 17 degrees) above the surface, so open ground and gentle slopes
// get nothing; AO_STRENGTH is the darkening of a fully enclosed point (props already have
// contact blobs and a foot band, so this stays light).
const AO_RADIUS = 1.5;
const AO_BIAS = 0.3;
const AO_STRENGTH = 1.0;
const AO_SAMPLES = 10;
const AO_MIN_PX = 3; // below this radius in half-size pixels (wide zoom) the shadows fade out


// Veil colours, sRGB: milky and light away from the sun, warm towards it (the haze colour
// of stage.js, a little lighter). Glow: the sun's colour.
const VEIL_NEUTRAL = '#dfe0d6';
const VEIL_WARM = '#e8dcc0';
const GLOW_COLOR = '#ffe0b0';

const srgb = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  return new THREE.Vector3(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
};

const VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }`;

// Shared: view-space position from the depth texture.
const DEPTH_PARS = /* glsl */ `
  uniform sampler2D tDepth;
  uniform float uNear, uFar;
  uniform vec2 uProj; // tan(fov / 2) * aspect, tan(fov / 2)
  uniform vec2 uDepthSize; // the depth texture's size in pixels
  uniform vec4 uUpView; // world up in view space (xyz) and the camera's world height (w)
  // Height above the sea surface of a view-space point.
  float aboveSea(vec3 p) { return uUpView.w + dot(p, uUpView.xyz) - ${SEA_SURFACE_Y.toFixed(2)}; }
  float viewZAt(vec2 uv) {
    float d = texture2D(tDepth, uv).x;
    return (uNear * uFar) / ((uFar - uNear) * d - uFar);
  }
  // At the centre of the depth pixel that is read, so position and depth belong together
  // (otherwise a slope seen from far away steps and fakes occlusion).
  vec3 viewPosAt(vec2 uv) {
    uv = (floor(uv * uDepthSize) + 0.5) / uDepthSize;
    float z = viewZAt(uv);
    return vec3((uv * 2.0 - 1.0) * uProj * -z, z);
  }`;

const AO_FRAGMENT = /* glsl */ `
  ${DEPTH_PARS}
  uniform vec2 uTexel; // one half-size pixel in uv
  uniform float uRadius, uPxPerMetre, uBias, uStrength, uMinPx;
  varying vec2 vUv;
  void main() {
    if (texture2D(tDepth, vUv).x >= 1.0) { gl_FragColor = vec4(1.0); return; } // sky
    vec3 p = viewPosAt(vUv);
    // Nothing at or below the sea surface gets contact shadows: under the shallow water the
    // depth is the seabed's (the blended water pass writes no depth), and the water must not
    // be darkened by what lies under it or by a rock standing in it.
    if (aboveSea(p) < ${SEA_SHADE_MARGIN.toFixed(2)}) { gl_FragColor = vec4(1.0); return; }
    // Normal from the neighbours on the nearer side, so silhouettes do not tilt it.
    vec3 pr = viewPosAt(vUv + vec2(uTexel.x, 0.0)), pl = viewPosAt(vUv - vec2(uTexel.x, 0.0));
    vec3 pu = viewPosAt(vUv + vec2(0.0, uTexel.y)), pd = viewPosAt(vUv - vec2(0.0, uTexel.y));
    vec3 dx = abs(pr.z - p.z) < abs(p.z - pl.z) ? pr - p : p - pl;
    vec3 dy = abs(pu.z - p.z) < abs(p.z - pd.z) ? pu - p : p - pd;
    vec3 n = normalize(cross(dx, dy));
    float rPx = uRadius * uPxPerMetre / -p.z;
    float fade = smoothstep(uMinPx * 0.5, uMinPx, rPx);
    if (fade <= 0.0) { gl_FragColor = vec4(1.0); return; }
    // 4 x 4 interleaved rotation of the sample spiral; the blur pass averages it out.
    vec2 cell = mod(floor(gl_FragCoord.xy), 4.0);
    float rot = (cell.x * 4.0 + mod(cell.y * 3.0 + cell.x, 4.0)) * 0.3927; // 2 pi / 16
    float occ = 0.0;
    for (int i = 0; i < ${AO_SAMPLES}; i++) {
      float t = (float(i) + 0.5) / ${AO_SAMPLES}.0;
      float a = rot + float(i) * 2.39996; // golden angle
      vec2 off = vec2(cos(a), sin(a)) * sqrt(t) * rPx * uTexel;
      vec3 v = viewPosAt(vUv + off) - p;
      float l = length(v);
      float rise = dot(v, n) / max(l, 1e-4);
      occ += max(rise - uBias, 0.0) * (1.0 - smoothstep(uRadius, 2.0 * uRadius, l));
    }
    occ /= ${AO_SAMPLES}.0 * (1.0 - uBias);
    gl_FragColor = vec4(vec3(1.0 - uStrength * fade * occ), 1.0);
  }`;

const AO_BLUR_FRAGMENT = /* glsl */ `
  ${DEPTH_PARS}
  uniform sampler2D tAO;
  uniform vec2 uTexel;
  varying vec2 vUv;
  void main() {
    float z0 = viewZAt(vUv);
    float sum = 0.0, wsum = 0.0;
    for (int j = 0; j < 4; j++) {
      for (int i = 0; i < 4; i++) {
        vec2 uv = vUv + (vec2(float(i), float(j)) - 1.5) * uTexel;
        float w = max(0.0, 1.0 - abs(viewZAt(uv) - z0) / (0.02 * -z0 + 0.2));
        sum += texture2D(tAO, uv).r * w;
        wsum += w;
      }
    }
    gl_FragColor = vec4(vec3(wsum > 0.0 ? sum / wsum : 1.0), 1.0);
  }`;

const COMPOSITE_FRAGMENT = /* glsl */ `
  ${DEPTH_PARS}
  uniform sampler2D tColor, tAO, tMap;
  uniform vec2 uTexel; // one full-size pixel in uv
  uniform float uSigmaPx; // map R = 1 means this sigma in pixels
  uniform float uFocus; // camera distance to the focus, metres
  uniform vec3 uVeilNeutral, uVeilWarm, uGlow;
  uniform vec4 uMix; // blur, contact shadows, veil, glow (1 = on; for checks)
  uniform int uShow; // 0 the picture; checks: 1 contact shadows, 2 veil, 3 blur sigma, 4 glow
  varying vec2 vUv;
  void main() {
    vec4 m = texture2D(tMap, vUv);
    bool sky = texture2D(tDepth, vUv).x >= 1.0;
    float rel = sky ? 2.0 : -viewZAt(vUv) / uFocus; // about 0.8 at the bottom, 1.4 at the top
    float sigma = m.r * uSigmaPx * mix(0.85, 1.15, smoothstep(0.8, 1.6, rel)) * uMix.x;
    vec4 scene = texture2D(tColor, vUv);
    vec3 c = scene.rgb;
    if (sigma > 0.1) {
      // Gaussian from a 12-tap golden-angle spiral out to 2.2 sigma, plus the centre.
      vec3 sum = c;
      float wsum = 1.0;
      for (int i = 0; i < 12; i++) {
        float r = 2.2 * sqrt((float(i) + 0.5) / 12.0);
        float a = float(i) * 2.39996;
        float w = exp(-0.5 * r * r);
        sum += texture2D(tColor, vUv + vec2(cos(a), sin(a)) * r * sigma * uTexel).rgb * w;
        wsum += w;
      }
      c = sum / wsum;
    }
    float shade = sky || aboveSea(viewPosAt(vUv)) < ${SEA_SHADE_MARGIN.toFixed(2)} ? 1.0 : texture2D(tAO, vUv).r; // never on the sea
    c *= mix(1.0, shade, uMix.y * scene.a); // alpha is 1 but where an explosion hides the ground (blast_film_view.js): no contact shadow shows through it
    float veil = m.g * mix(0.6, 1.0, smoothstep(0.8, 1.5, rel)) * uMix.z;
    c = mix(c, mix(uVeilNeutral, uVeilWarm, m.a), veil);
    c = 1.0 - (1.0 - c) * (1.0 - uGlow * (m.b * uMix.w));
    if (uShow == 1) c = vec3(shade);
    if (uShow == 2) c = vec3(veil / 0.4);
    if (uShow == 3) c = vec3(sigma / 3.0);
    if (uShow == 4) c = vec3(m.b / 0.15);
    gl_FragColor = vec4(c, 1.0);
  }`;

/**
 * @param {THREE.WebGLRenderer} renderer
 * @param {THREE.Scene} scene
 * @param {THREE.PerspectiveCamera} camera
 * @param {object} quality the parsed quality layers (the caller creates the effects only with
 *   effects:on; nothing else reads them yet)
 * @param {{focusDistance?: () => number, checkHide?: THREE.Object3D[]}} [opts] focusDistance:
 *   camera distance to the focus, metres (the depth terms are relative to it); default: the
 *   distance to the point the centre looks at. checkHide: objects hidden while checkColour
 *   draws its two pictures, because their thin high-contrast edges differ by MSAA alone (the
 *   ?sandbox tanks: masts and guns)
 * @returns {{render(): void, resize(w: number, h: number): void, dispose(): void, mix: THREE.Vector4, show(n: number): void,
 *   checkColour(): {ok: boolean, maxDiff: number}}}
 */
export function createEffects(renderer, scene, camera, quality, opts = {}) {
  if (THREE.REVISION !== PINNED_REVISION) {
    console.warn(`effects: three.js r${THREE.REVISION}, but the render-target colour handling was checked on r${PINNED_REVISION}; run wolfram.effects.checkColour() with ?debug`);
  }
  const size = new THREE.Vector2();
  renderer.getDrawingBufferSize(size);

  const depthTexture = new THREE.DepthTexture(size.x, size.y, THREE.UnsignedInt248Type); // with a stencil: the hidden-unit outline (tank_view.js) tests it
  depthTexture.format = THREE.DepthStencilFormat;
  const sceneTarget = new THREE.WebGLRenderTarget(size.x, size.y, {
    samples: msaaSamples(renderer.getPixelRatio()), depthTexture, stencilBuffer: true, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
  });
  sceneTarget.texture.colorSpace = THREE.SRGBColorSpace;
  sceneTarget.texture.internalFormat = 'RGBA8';
  sceneTarget.isXRRenderTarget = true; // see the header: compile the scene as for the canvas
  const half = () => [Math.max(1, Math.ceil(size.x / 2)), Math.max(1, Math.ceil(size.y / 2))];
  const aoTarget = new THREE.WebGLRenderTarget(...half(), { depthBuffer: false });
  const aoBlurTarget = new THREE.WebGLRenderTarget(...half(), { depthBuffer: false });

  const map = new THREE.DataTexture(new Uint8Array(4), 1, 1);
  map.minFilter = map.magFilter = THREE.LinearFilter;
  let mapSigmaScale = 0;
  let mapAspect = 0, mapYaw = NaN; // what the map was made for

  const proj = new THREE.Vector2();
  const near = { value: 1 }, far = { value: 1000 };
  const depthSize = new THREE.Vector2(1, 1);
  const upView = new THREE.Vector4();
  const depthUniforms = {
    tDepth: { value: depthTexture }, uNear: near, uFar: far, uProj: { value: proj }, uDepthSize: { value: depthSize },
    uUpView: { value: upView },
  };
  const halfTexel = new THREE.Vector2();
  const fullTexel = new THREE.Vector2();

  const pass = (fragmentShader, uniforms) => new THREE.ShaderMaterial({
    vertexShader: VERTEX, fragmentShader, uniforms: { ...depthUniforms, ...uniforms }, depthTest: false, depthWrite: false,
  });
  const aoMaterial = pass(AO_FRAGMENT, {
    uTexel: { value: halfTexel }, uRadius: { value: AO_RADIUS }, uPxPerMetre: { value: 1 },
    uBias: { value: AO_BIAS }, uStrength: { value: AO_STRENGTH }, uMinPx: { value: AO_MIN_PX },
  });
  const aoBlurMaterial = pass(AO_BLUR_FRAGMENT, { tAO: { value: aoTarget.texture }, uTexel: { value: halfTexel } });
  const mix = new THREE.Vector4(1, 1, 1, 1);
  const compositeMaterial = pass(COMPOSITE_FRAGMENT, {
    tColor: { value: sceneTarget.texture }, tAO: { value: aoBlurTarget.texture }, tMap: { value: map },
    uTexel: { value: fullTexel }, uSigmaPx: { value: 0 }, uFocus: { value: 100 },
    uVeilNeutral: { value: srgb(VEIL_NEUTRAL) }, uVeilWarm: { value: srgb(VEIL_WARM) }, uGlow: { value: srgb(GLOW_COLOR) },
    uMix: { value: mix }, uShow: { value: 0 },
  });

  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), compositeMaterial);
  quad.frustumCulled = false;
  const quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  renderer.info.autoReset = false; // the debug panel counts the scene and the passes together

  const right = new THREE.Vector3(), up = new THREE.Vector3(), fwd = new THREE.Vector3();

  function rebuildMap() {
    camera.updateMatrixWorld();
    right.setFromMatrixColumn(camera.matrixWorld, 0).normalize();
    up.setFromMatrixColumn(camera.matrixWorld, 1).normalize();
    const sunDir = sunScreenDirection(SUN_DIR.toArray(), right.toArray(), up.toArray());
    const m = buildScreenMap(camera.aspect, sunDir);
    map.image = { data: m.data, width: m.width, height: m.height };
    map.needsUpdate = true;
    mapSigmaScale = m.sigmaScale;
    mapAspect = camera.aspect;
    mapYaw = camera.rotation.y;
  }

  /**
   * After the renderer was resized or its pixel ratio changed (the adaptive resolution, main.js):
   * follows its drawing buffer (CSS size times pixel ratio), and the MSAA samples follow the
   * pixel ratio as at creation, so a session that dropped from 2 to 1 draws like a fresh load at 1.
   */
  function resize() {
    renderer.getDrawingBufferSize(size);
    const samples = msaaSamples(renderer.getPixelRatio());
    if (samples !== sceneTarget.samples) {
      sceneTarget.samples = samples;
      sceneTarget.dispose(); // the GPU buffers are made again, with the new samples, on next use
    }
    sceneTarget.setSize(size.x, size.y);
    const [hw, hh] = half();
    aoTarget.setSize(hw, hh);
    aoBlurTarget.setSize(hw, hh);
    halfTexel.set(1 / hw, 1 / hh);
    fullTexel.set(1 / size.x, 1 / size.y);
    depthSize.copy(size);
    compositeMaterial.uniforms.uSigmaPx.value = 0; // set with the map in render()
  }
  resize();

  function focusDistance() {
    if (opts.focusDistance) return opts.focusDistance();
    fwd.setFromMatrixColumn(camera.matrixWorld, 2).negate();
    return fwd.y < -1e-3 ? camera.position.y / -fwd.y : 100;
  }

  function drawPass(material, target) {
    quad.material = material;
    renderer.setRenderTarget(target);
    renderer.render(quad, quadCamera);
  }

  /** What prewarm.js asks for with the rest: at the first frame the three would be made one after another (#415). */
  const passes = [[aoMaterial, aoTarget], [aoBlurMaterial, aoBlurTarget], [compositeMaterial, null]]
    .map(([material, target]) => ({ root: new THREE.Mesh(quad.geometry, material), camera: quadCamera, target }));

  let checkPending = typeof location !== 'undefined' && new URLSearchParams(location.search).has('debug');

  function render() {
    draw();
    if (checkPending) {
      checkPending = false;
      checkColour();
    }
  }

  /**
   * Guard for the colour trick (header): draws the frame on the plain path and on the effects
   * path with every effect at zero, compares the means of five 8 x 8 probe blocks and warns
   * when they differ by more than CHECK_TOLERANCE. Runs once on the first frame with ?debug.
   * Leaves the effects as they were and the picture drawn with them.
   * @returns {{ok: boolean, maxDiff: number}}
   */
  function checkColour() {
    const gl = renderer.getContext();
    const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight, n = 8;
    const spots = [[0.5, 0.5], [0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]];
    const px = new Uint8Array(n * n * 4);
    const probe = () => spots.map(([u, v]) => {
      gl.readPixels(Math.floor(u * w) - n / 2, Math.floor(v * h) - n / 2, n, n, gl.RGBA, gl.UNSIGNED_BYTE, px);
      const m = [0, 0, 0];
      for (let i = 0; i < px.length; i += 4) for (let c = 0; c < 3; c++) m[c] += px[i + c] / (n * n);
      return m;
    });
    const previousTarget = renderer.getRenderTarget();
    const hidden = (opts.checkHide ?? []).filter((o) => o.visible);
    for (const o of hidden) o.visible = false;
    renderer.setRenderTarget(null);
    renderer.render(scene, camera);
    const plain = probe();
    const kept = mix.clone(), shown = compositeMaterial.uniforms.uShow.value;
    mix.set(0, 0, 0, 0);
    compositeMaterial.uniforms.uShow.value = 0;
    draw();
    const viaEffects = probe();
    for (const o of hidden) o.visible = true;
    mix.copy(kept);
    compositeMaterial.uniforms.uShow.value = shown;
    draw();
    renderer.setRenderTarget(previousTarget);
    let maxDiff = 0;
    plain.forEach((m, i) => m.forEach((c, k) => { maxDiff = Math.max(maxDiff, Math.abs(c - viaEffects[i][k])); }));
    const ok = maxDiff <= CHECK_TOLERANCE;
    if (!ok) console.warn(`effects: with every effect at zero the effects path differs from the plain path by ${maxDiff.toFixed(1)} levels; the render-target colour handling (effects.js header) no longer holds`);
    return { ok, maxDiff };
  }

  function draw() {
    renderer.info.reset();
    if (camera.aspect !== mapAspect || camera.rotation.y !== mapYaw) rebuildMap(); // the sun's side of the screen turns with the view
    const tanHalf = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
    proj.set(tanHalf * camera.aspect, tanHalf);
    near.value = camera.near;
    far.value = camera.far;
    camera.updateMatrixWorld();
    const e = camera.matrixWorld.elements; // columns right, up, back: world up in view space is their y
    upView.set(e[1], e[5], e[9], e[13]); // w: the camera's world height
    aoMaterial.uniforms.uPxPerMetre.value = (size.y / 2) / (2 * tanHalf);
    compositeMaterial.uniforms.uSigmaPx.value = mapSigmaScale * size.y;
    compositeMaterial.uniforms.uFocus.value = focusDistance();

    const previous = renderer.getRenderTarget();
    renderer.setRenderTarget(sceneTarget);
    renderer.render(scene, camera);
    drawPass(aoMaterial, aoTarget);
    drawPass(aoBlurMaterial, aoBlurTarget);
    drawPass(compositeMaterial, null);
    renderer.setRenderTarget(previous);
  }

  function dispose() {
    for (const t of [sceneTarget, aoTarget, aoBlurTarget]) t.dispose();
    for (const m of [aoMaterial, aoBlurMaterial, compositeMaterial]) m.dispose();
    depthTexture.dispose();
    map.dispose();
    quad.geometry.dispose();
    renderer.info.autoReset = true;
  }

  return {
    render, resize, dispose,
    /** Strength of each effect (blur, contact shadows, veil, glow), 1 = as tuned; for checks. */
    mix,
    /** Shows one effect's amount in grey instead of the picture (1 contact shadows, 2 veil, 3 blur, 4 glow; 0 the picture). */
    show(n) { compositeMaterial.uniforms.uShow.value = n | 0; },
    /** The colour guard (runs once by itself with ?debug); returns {ok, maxDiff}. */
    checkColour,
    /** The target the scene is drawn into (prewarm.js compiles under it, #117). */
    get sceneTarget() { return sceneTarget; },
    passes,
  };
}
