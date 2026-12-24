// What a Condor's launch shows on the ground (issue #375, design J08m and J08n), from the model of ui/condor.js (`look`): each loaded truck's reach while [Condor] is
// armed (solid at reachMax, dashed at reachMin), the planned route, the blast's circle at its end and on every target a drone is on its way to, and the handle.
// Draped as the game's other rings (tank_view.js createGroundMarks), in a mesh of its own: one draw call while anything shows, and one more for the handle and the
// target's dot while a launch is planned. Written only when look.rev changes; nothing is drawn or runs otherwise.

import * as THREE from 'three';
import { RULES } from '../sim/rules.js';
import { sampleHeight } from '../world/level.js';
import { createGroundMarks } from './tank_view.js';

const PALE = '#f1ece2', YELLOW = '#f5c400', DARK = '#101112';
const LOOK = {
  ringPx: 1, reach: [0.7, 0.5], dash: [0.5, 0.35], // alpha of the solid and the dashed ring: armed, planning
  dashM: 1.5, // metres of a dash and of a gap
  linePx: 1.6, blastPx: 1.3, fill: 0.2,
  edgePx: 1.4, edge: 0.3, // the dark edge under a line, that keeps it readable on any ground
};
export const CAPACITY = 12288; // vertices: both trucks' rings at 150 and 80 m (3900 each) and seven blasts (580 each), or one truck's, the longest route and more, each with its edge; what is over is left out (tests/condor_ui.test.js)

const POINT_VERTEX = /* glsl */ `
attribute float aKind;
uniform float uRatio;
varying float vKind;
varying float vSize;
void main() {
  vKind = aKind;
  vSize = aKind > 0.5 ? 26.0 : 12.0;
  gl_PointSize = vSize * uRatio;
  gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
}
`;
const POINT_FRAGMENT = /* glsl */ `
uniform vec3 uPale;
uniform vec3 uYellow;
uniform vec3 uDark;
varying float vKind;
varying float vSize;
void main() {
  float r = length(gl_PointCoord - 0.5) * vSize; // CSS px from the middle
  vec3 c;
  float a;
  if (vKind > 0.5) { // the handle: a dark disc of 22 px with a yellow ring of 3 px and a pale dot of 7 px
    c = mix(uPale, uDark, smoothstep(3.0, 4.0, r));
    c = mix(c, uYellow, smoothstep(7.5, 8.5, r));
    c = mix(c, uDark, smoothstep(10.5, 11.5, r));
    a = r < 11.0 ? 1.0 : 0.6 * (1.0 - smoothstep(11.0, 13.0, r));
  } else { // the target: a yellow dot of 8 px with a dark rim
    c = mix(uYellow, uDark, smoothstep(2.5, 3.5, r));
    a = 1.0 - smoothstep(4.0, 5.0, r);
  }
  if (a <= 0.0) discard;
  gl_FragColor = vec4(c, a);
}
`;

const raw = (hex) => new THREE.Color().setStyle(hex, THREE.LinearSRGBColorSpace); // the hex's own components, as the ground marks write them

/** @param {object} level @param {object} terrainUniforms terrain_view.js `uniforms` */
export function createCondorMarks(level, terrainUniforms) {
  const group = new THREE.Group();
  group.name = 'condor marks';
  const { mesh, builder: m } = createGroundMarks(terrainUniforms, CAPACITY);
  mesh.name = 'condor rings and route';
  mesh.visible = false;
  mesh.material.depthTest = false; // as the design: houses and trees do not hide the line a finger drags, nor the target
  const at = new THREE.BufferAttribute(new Float32Array(6), 3), geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', at);
  geometry.setAttribute('aKind', new THREE.BufferAttribute(new Float32Array([0, 1]), 1));
  const material = new THREE.ShaderMaterial({
    uniforms: { uRatio: { value: 1 }, uPale: { value: raw(PALE) }, uYellow: { value: raw(YELLOW) }, uDark: { value: raw(DARK) } },
    vertexShader: POINT_VERTEX, fragmentShader: POINT_FRAGMENT, transparent: true, depthWrite: false, depthTest: false,
  });
  const points = new THREE.Points(geometry, material);
  points.name = 'condor handle';
  points.frustumCulled = false;
  points.renderOrder = 60; // over everything: a finger must find it
  points.visible = false;
  points.onBeforeRender = (renderer) => { material.uniforms.uRatio.value = renderer.getPixelRatio(); };
  group.add(mesh, points);
  let rev = 0;

  function circle(x, z, r, px, hex, alpha) {
    m.circleLine(x, z, r, px + LOOK.edgePx, DARK, LOOK.edge * alpha);
    m.circleLine(x, z, r, px, hex, alpha);
  }
  function dashes(x, z, r, alpha) {
    const n = Math.round((Math.PI * r) / LOOK.dashM), step = (Math.PI * 2) / n, path = [{ x: 0, z: 0 }];
    for (const [px, hex, a] of [[LOOK.ringPx + LOOK.edgePx, DARK, LOOK.edge * alpha], [LOOK.ringPx, PALE, alpha]]) for (let k = 0; k < n; k++) {
      path[0].x = x + Math.cos((k + 0.5) * step) * r; path[0].z = z + Math.sin((k + 0.5) * step) * r;
      m.line(x + Math.cos(k * step) * r, z + Math.sin(k * step) * r, path, px, hex, a);
    }
  }
  function blast(p) {
    const r = RULES.bomber.blastRadius;
    m.disc(p.x, p.z, r, YELLOW, LOOK.fill);
    circle(p.x, p.z, r, LOOK.blastPx, YELLOW, 1);
  }

  return {
    group,
    /** Every frame with ui/condor.js `look`. */
    update(look) {
      if (look.rev === rev) return;
      rev = look.rev;
      const k = look.dim ? 1 : 0, rule = RULES.bomber, route = look.route;
      m.begin();
      if (route) blast(look.target);
      for (const p of look.marks) blast(p);
      if (route) {
        const path = route.slice(1);
        m.line(route[0].x, route[0].z, path, LOOK.linePx + LOOK.edgePx, DARK, LOOK.edge);
        m.line(route[0].x, route[0].z, path, LOOK.linePx, YELLOW, 1);
      }
      for (const p of look.rings) { circle(p.x, p.z, rule.reachMax, LOOK.ringPx, PALE, LOOK.reach[k]); dashes(p.x, p.z, rule.reachMin, LOOK.dash[k]); }
      m.end();
      points.visible = !!route;
      if (route) {
        const y = (p) => sampleHeight(level, p.x, p.z) + 0.3;
        at.setXYZ(0, look.target.x, y(look.target), look.target.z);
        at.setXYZ(1, look.handle.x, y(look.handle), look.handle.z);
        at.needsUpdate = true;
      }
    },
    dispose() { mesh.geometry.dispose(); mesh.material.dispose(); geometry.dispose(); material.dispose(); },
  };
}
