// The Vulture's strips on the ground (issue #437, design J08ad to J08af), from the model of ui/vulture.js (`look`): the ground its bombs reach, a dot where each falls
// and an arrow the way it flies; yellow, red while its side does not see the middle. Draped as the game's other rings (tank_view.js createGroundMarks), in a mesh of
// its own: one draw call while a strip shows, none otherwise. Written only when look.rev changes.

import * as THREE from 'three';
import { RULES } from '../sim/rules.js';
import { createGroundMarks } from './tank_view.js';

const YELLOW = '#f5c400', RED = '#d9483b', DARK = '#101112';
const LOOK = {
  linePx: 1.5, arrowPx: 1.9, fill: 0.2,
  edgePx: 1.4, edge: 0.3, // the dark edge under a line, as condor_marks.js
  dot: 0.7, dotPx: 3, // the bombs' radius: metres, and at least so many pixels
  arrow: [1.5, 9, 4, 3.5], // metres: from the strip's end, to its tip, the head's length and half its width
};
export const CAPACITY = 8192; // vertices: a strip takes about 1900 (tests/vulture_ui.test.js), so the one drawn and three on their way

/** @param {object} terrainUniforms terrain_view.js `uniforms` */
export function createStrikeMarks(terrainUniforms) {
  const group = new THREE.Group();
  group.name = 'strike marks';
  const { mesh, builder: m } = createGroundMarks(terrainUniforms, CAPACITY);
  mesh.name = 'strike strips';
  mesh.visible = false;
  mesh.material.depthTest = false; // as the design: houses and trees do not hide it
  group.add(mesh);
  let rev = 0;

  function line(points, px, hex) {
    const path = points.slice(1);
    m.line(points[0].x, points[0].z, path, px + LOOK.edgePx, DARK, LOOK.edge);
    m.line(points[0].x, points[0].z, path, px, hex, 1);
  }
  function draw(s, hex) {
    const r = RULES.airstrike.blastRadius, cos = Math.cos(s.heading), sin = Math.sin(s.heading);
    const at = (u, v) => ({ x: s.x + u * cos - v * sin, z: s.z + u * sin + v * cos }); // metres along the strip and beside it
    m.capsule(s.x, s.z, s.heading, s.length, r, hex, LOOK.fill);
    const loop = [at(s.length / 2, -r)], N = 16; // begins on a straight side, so its ends meet without a corner
    for (let k = 0; k <= N; k++) { const a = (k / N) * Math.PI; loop.push(at(s.length - r + r * Math.sin(a), -r * Math.cos(a))); }
    for (let k = 0; k <= N; k++) { const a = (k / N) * Math.PI; loop.push(at(r - r * Math.sin(a), r * Math.cos(a))); }
    loop.push(loop[0]);
    line(loop, LOOK.linePx, hex);
    for (const b of s.bombs) m.fillDisc(b.x, b.z, LOOK.dot, LOOK.dotPx, hex, 1, 1);
    const [from, to, head, half] = LOOK.arrow, tip = s.length + to;
    line([at(s.length + from, 0), at(tip, 0)], LOOK.arrowPx, hex);
    line([at(tip - head, -half), at(tip, 0), at(tip - head, half)], LOOK.arrowPx, hex);
  }

  return {
    group,
    /** Every frame with ui/vulture.js `look`. */
    update(look) {
      if (look.rev === rev) return;
      rev = look.rev;
      m.begin();
      for (let i = look.strips.length - 1; i >= 0; i--) draw(look.strips[i].strip, look.strips[i].red ? RED : YELLOW); // the one being drawn first: it always has room
      m.end();
    },
    dispose() { mesh.geometry.dispose(); mesh.material.dispose(); },
  };
}
