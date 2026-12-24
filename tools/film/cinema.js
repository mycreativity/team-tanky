// What a film needs that the game does not have (#488), for scenes of tools/film/film.mjs run with --cinema: a camera that flies, motion blur and a finish.
//   lead(shot)              from now on shot(t) says where the camera is: {at: [x, y, z], to: [x, y, z], fov, roll, sharp, lens}; t: seconds of the film. `sharp`: metres to what is in focus, `lens`: the radius of its opening in metres (0: all sharp)
//   path([[t, x, y, z], …]) a smooth line through points in time: (t) => [x, y, z]
//   exposure(ms, n, share)  one picture: the mean of n moments while the shutter is open, each from another spot on the lens (that is depth of field), in light and not in screen values, so that fire leaves bright streaks
//   rate(t)                 set by the scene: how fast the battle goes at t (slow motion); shake(t): metres the camera trembles
import * as THREE from 'three';

const { rig, renderer, scene } = globalThis.wolfram, { camera } = rig;
export const film = { t: 0, rate: () => 1, shake: () => 0, shot: null, flash: () => 0, spot: [0, 0] };

/** Cubic through the points, with even speed at each (a Catmull-Rom in time). `ease`: stands still at both ends. */
export function path(points, ease = false) {
  const n = points.length, slope = points.map((p, i) => {
    const a = points[Math.max(0, i - 1)], b = points[Math.min(n - 1, i + 1)];
    return p.slice(1).map((_, k) => (ease && (i === 0 || i === n - 1) ? 0 : (b[k + 1] - a[k + 1]) / (b[0] - a[0])));
  });
  return (t) => {
    let i = 0; while (i < n - 2 && t > points[i + 1][0]) i++;
    const a = points[i], b = points[i + 1], h = b[0] - a[0], u = Math.min(1, Math.max(0, (t - a[0]) / h)), u2 = u * u, u3 = u2 * u;
    return a.slice(1).map((v, k) => (2 * u3 - 3 * u2 + 1) * v + (u3 - 2 * u2 + u) * h * slope[i][k] + (3 * u2 - 2 * u3) * b[k + 1] + (u3 - u2) * h * slope[i + 1][k]);
  };
}

const wave = (t, k) => Math.sin(t * 31 + k * 2.1) * 0.6 + Math.sin(t * 53 + k * 4.7) * 0.4;
export function lead(shot) {
  film.shot = shot;
  let far = 60;
  rig.update = () => {
    const s = film.shot(film.t), k = film.shake(film.t);
    camera.position.set(s.at[0] + wave(film.t, 0) * k, s.at[1] + wave(film.t, 1) * k, s.at[2] + wave(film.t, 2) * k);
    camera.up.set(0, 1, 0); camera.lookAt(...s.to);
    if (s.lens && (film.spot[0] || film.spot[1])) { // turned about the point that is sharp, so that one stays where it is
      const e = camera.matrixWorld.elements; camera.updateMatrixWorld(true);
      const p = camera.position, d = s.sharp, fx = p.x - e[8] * d, fy = p.y - e[9] * d, fz = p.z - e[10] * d, [a, b] = film.spot, k = s.lens;
      p.set(p.x + (e[0] * a + e[4] * b) * k, p.y + (e[1] * a + e[5] * b) * k, p.z + (e[2] * a + e[6] * b) * k); camera.lookAt(fx, fy, fz);
    }
    if (s.roll) camera.rotateZ(s.roll);
    camera.fov = s.fov ?? 40; camera.near = 0.4; camera.far = 900;
    camera.updateProjectionMatrix(); camera.updateMatrixWorld(true);
    far = Math.hypot(s.to[0] - s.at[0], s.to[1] - s.at[1], s.to[2] - s.at[2]);
    Object.assign(rig.focus, s.focus ?? { x: s.to[0], z: s.to[2] }); rig.viewWidth = Math.max(50, far);
  };
  rig.nudge = () => {}; // the game's own shake
  rig.distance = () => Math.max(120, far * 1.6); // the haze starts from here
  rig.focusPlanePoint = () => ({ x: rig.focus.x + 85, y: 3, z: rig.focus.z }); // how far round the focus there are shadows
  // The game lays its ground out for a camera that looks down and sees no horizon: a stand-in tells it to lay all of it, the finest part round the camera.
  const { terrain } = globalThis.wolfram, lay = terrain.update.bind(terrain), above = new THREE.PerspectiveCamera(90, 1, 1, 500);
  terrain.update = () => {
    const x = camera.position.x, z = camera.position.z - Math.sign(camera.position.z - film.shot(film.t).to[2]) * 30;
    above.position.set(x, 215, z); above.up.set(0, 0, -1); above.lookAt(x, 0, z); above.updateMatrixWorld(true); lay(above, { x, z });
  };
  const { step } = globalThis.__film;
  globalThis.__film.step = (ms) => { film.t += ms / 1000; step(ms * film.rate(film.t)); };
}

// ---- the finish, on a canvas of its own over the game's
const VERT = '#version 300 es\nin vec2 p; out vec2 uv; void main() { uv = p * 0.5 + 0.5; gl_Position = vec4(p, 0.0, 1.0); }';
const ADD = '#version 300 es\nprecision highp float; in vec2 uv; uniform sampler2D a; uniform float k; out vec4 o; void main() { vec3 c = texture(a, uv).rgb; c = pow(c, vec3(2.2)); c += 3.0 * pow(max(c - 0.72, 0.0), vec3(1.4)); o = vec4(c * k, 1.0); }';
const FINISH = `#version 300 es
precision highp float; in vec2 uv; uniform sampler2D a; uniform float seed, flash, aspect; out vec4 o;
float noise(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233)) + seed) * 43758.5453); }
vec3 glow(vec2 p) { vec3 g = vec3(0.0); for (int i = 3; i < 8; i++) { float l = float(i), r = exp2(l) * 0.5; vec2 px = r / vec2(textureSize(a, 0));
  for (int k = 0; k < 4; k++) { vec2 d = vec2(k < 2 ? -1.0 : 1.0, (k & 1) == 0 ? -1.0 : 1.0); g += max(textureLod(a, p + d * px, l).rgb - 0.55, 0.0) * 0.25; } } return g / 5.0; }
void main() {
  vec2 c = uv - 0.5; float edge = dot(c * vec2(aspect, 1.0) / aspect, c * vec2(aspect, 1.0) / aspect) * 4.0;
  vec3 v = vec3(texture(a, uv - c * 0.0022 * edge).r, texture(a, uv).g, texture(a, uv + c * 0.0022 * edge).b); // the lens parts the colours a little at the edge
  v += glow(uv) * 1.1 + flash * vec3(1.0, 0.82, 0.55);
  float l = dot(v, vec3(0.2126, 0.7152, 0.0722));
  v = mix(vec3(l), v, 1.1);
  v *= mix(vec3(0.90, 1.0, 1.10), vec3(1.05, 1.0, 0.93), smoothstep(0.02, 0.45, l)); // cool shadows, warm light
  v = max(v, 0.0) * 1.24; v = mix(v, 1.0 - exp(-(v - 0.6) / 0.4 ) * 0.4, step(0.6, v)); // bright light bends off softly
  v = pow(v, vec3(1.0 / 2.2)); v = mix(v, v * v * (3.0 - 2.0 * v), 0.2);
  v *= 1.0 - 0.26 * smoothstep(0.4, 1.3, edge);
  v += (noise(uv * vec2(1920.0, 1080.0)) - 0.5) * 0.028;
  o = vec4(v, 1.0);
}`;
let lab = null;
function makeLab() {
  const canvas = document.createElement('canvas'), w = renderer.domElement.width, h = renderer.domElement.height;
  Object.assign(canvas, { width: w, height: h }); canvas.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;z-index:2147483647';
  document.body.append(canvas);
  const gl = canvas.getContext('webgl2', { preserveDrawingBuffer: true, alpha: false }); gl.getExtension('EXT_color_buffer_float'); gl.getExtension('OES_texture_float_linear'); gl.getExtension('EXT_float_blend');
  const program = (frag) => { const p = gl.createProgram(); for (const [k, s] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, frag]]) { const x = gl.createShader(k); gl.shaderSource(x, s); gl.compileShader(x); if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(x)); gl.attachShader(p, x); } gl.bindAttribLocation(p, 0, 'p'); gl.linkProgram(p); return p; };
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const tex = (min) => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, min); for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE); return t; };
  const shot = tex(gl.LINEAR), sum = tex(gl.LINEAR_MIPMAP_LINEAR); gl.texStorage2D(gl.TEXTURE_2D, Math.floor(Math.log2(Math.max(w, h))) + 1, gl.RGBA16F, w, h);
  const target = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, target); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, sum, 0);
  gl.viewport(0, 0, w, h);
  return { gl, shot, sum, target, add: program(ADD), finish: program(FINISH), w, h, n: 0 };
}

export function exposure(ms, n, share) {
  const L = (lab ??= makeLab()), { gl } = L, open = (ms * share) / n;
  gl.bindFramebuffer(gl.FRAMEBUFFER, L.target); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT);
  for (let i = 0; i < n; i++) {
    const k = (i * 7 + 3) % n, turn = k * 2.39996 + L.n * 1.7, far = Math.sqrt((k + 0.5) / n); film.spot = [Math.cos(turn) * far, Math.sin(turn) * far]; // spread evenly over the opening
    globalThis.wolfram.render(); globalThis.__film.step(open);
    gl.bindTexture(gl.TEXTURE_2D, L.shot); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, renderer.domElement);
    gl.useProgram(L.add); gl.uniform1f(gl.getUniformLocation(L.add, 'k'), 1 / n);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.disable(gl.BLEND);
  }
  film.spot = [0, 0];
  gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.bindTexture(gl.TEXTURE_2D, L.sum); gl.generateMipmap(gl.TEXTURE_2D);
  gl.useProgram(L.finish);
  for (const [k, v] of [['seed', (L.n++ * 0.731) % 97], ['flash', film.flash(film.t)], ['aspect', L.w / L.h]]) gl.uniform1f(gl.getUniformLocation(L.finish, k), v);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  if (share < 1) { globalThis.wolfram.render(); globalThis.__film.step(ms * (1 - share)); }
}
