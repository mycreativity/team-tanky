// The unit symbols on the screen (issue #364): one draw call over the finished frame, for any number of units. Which units, where and how visible is
// ui/unit_symbols.js; here are only the sheet with the shapes and the quads.
//
// They were one DOM element per unit before (#260), each a layer of its own for the browser to move: on by default, 40 units cost the page 1 ms a frame at a
// quarter of a laptop's speed and the GPU process a fifth more work. In the canvas they cost a phone next to nothing.
//
// Sharp at every resolution: the canvas has 1 to 2 pixels per CSS pixel (quality.js), so the sheet is drawn at exactly the size the symbols have in it (again
// when the adaptive resolution changes that) and every quad lies on whole pixels: a texel is a pixel, nothing is scaled. Drawn after the screen effects, so
// the tilt-shift and the veil leave them alone.

import * as THREE from 'three';

const VERTEX = `
attribute vec4 aAt; // left and top in pixels of the canvas, the shape's place in the sheet, own 0 or the opponent's 1
uniform vec2 uCanvas; uniform float uCell, uCells; uniform vec3 uTint[2];
varying vec2 vUv; varying vec3 vTint;
void main() {
  vec2 px = aAt.xy + position.xy * uCell;
  gl_Position = vec4(px.x / uCanvas.x * 2.0 - 1.0, 1.0 - px.y / uCanvas.y * 2.0, 0.0, 1.0);
  vUv = vec2((aAt.z + position.x) / uCells, 1.0 - position.y);
  vTint = aAt.w > 0.5 ? uTint[1] : uTint[0];
}`;
// The sheet holds the line white and its dark edge black, so one sheet serves both colours.
const FRAGMENT = `
uniform sampler2D uSheet; uniform vec3 uEdge; uniform float uAlpha;
varying vec2 vUv; varying vec3 vTint;
void main() {
  vec4 t = texture2D(uSheet, vUv);
  gl_FragColor = vec4(mix(uEdge, vTint, t.r), t.a * uAlpha);
}`;
const rgb = (hex) => { const n = parseInt(hex.slice(1), 16); return new THREE.Vector3(n >> 16, (n >> 8) & 255, n & 255).divideScalar(255); };

/**
 * @param {THREE.WebGLRenderer} renderer
 * @param {{paint: ((ctx: CanvasRenderingContext2D) => void)[], size: number, colours: string[], edge: string, max: number}} opts paint: draws shape i into the
 *   unit square, the line white and the edge black; size: CSS px of a symbol; colours: the own tint and the opponent's; max: symbols at once
 */
export function createSymbolView(renderer, { paint, size, colours, edge, max }) {
  const canvas = document.createElement('canvas');
  const sheet = new THREE.CanvasTexture(canvas);
  sheet.minFilter = sheet.magFilter = THREE.NearestFilter;
  sheet.generateMipmaps = false;
  const at = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4).setUsage(THREE.DynamicDrawUsage);
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 0, 0, 1, 0, 1, 1, 0, 1, 0, 0]), 3));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  geometry.setAttribute('aAt', at);
  const uniforms = {
    uSheet: { value: sheet }, uCanvas: { value: new THREE.Vector2(1, 1) }, uCell: { value: 0 }, uCells: { value: paint.length },
    uTint: { value: colours.map(rgb) }, uEdge: { value: rgb(edge) }, uAlpha: { value: 1 },
  };
  const material = new THREE.ShaderMaterial({ vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms, transparent: true, depthTest: false, depthWrite: false });
  const quads = new THREE.Mesh(geometry, material);
  quads.frustumCulled = false;
  const scene = new THREE.Scene(), camera = new THREE.Camera();
  scene.add(quads);
  let ratio = 1;

  /** The canvas's pixels per CSS pixel now; draws the sheet again when a symbol takes another number of them. */
  function measure() {
    ratio = renderer.getPixelRatio();
    renderer.getDrawingBufferSize(uniforms.uCanvas.value);
    const cell = Math.max(1, Math.round(size * ratio));
    if (cell === uniforms.uCell.value) return;
    uniforms.uCell.value = cell;
    canvas.width = cell * paint.length;
    canvas.height = cell;
    const ctx = canvas.getContext('2d');
    paint.forEach((draw, i) => { ctx.setTransform(cell, 0, 0, cell, i * cell, 0); draw(ctx); });
    sheet.dispose(); // another size: a new texture
    sheet.needsUpdate = true;
  }
  measure();
  renderer.compile(scene, camera); // while the page loads, not at the first frame that shows one

  return {
    /** Symbol `i` of this frame: its left and top in CSS px, its shape and its tint (0 own, 1 the opponent's). */
    put(i, left, top, shape, tint) {
      const a = at.array, k = i * 4;
      a[k] = Math.round(left * ratio); a[k + 1] = Math.round(top * ratio); a[k + 2] = shape; a[k + 3] = tint;
    },
    /** Draws the first `n` symbols over what is on the canvas. */
    draw(n, alpha) {
      const { autoClear, info } = renderer, { autoReset } = info;
      geometry.instanceCount = n;
      uniforms.uAlpha.value = alpha;
      at.needsUpdate = true;
      renderer.autoClear = info.autoReset = false; // over the frame, and counted with it
      renderer.setRenderTarget(null);
      renderer.render(scene, camera);
      renderer.autoClear = autoClear; info.autoReset = autoReset;
    },
    measure,
    dispose() { geometry.dispose(); material.dispose(); sheet.dispose(); },
  };
}
