// The hub models' tyres are closed on the inner side too (#441): the hangar's camera sees it under the nose and between the wheels, and a tyre
// without its back is a hole (the game draws front faces only). For every wheel of every wheeled unit with a hub model, and the
// road wheels of the Lynx.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { UNITS, modelName } from '../src/render/model_files.js';
import { cross, nodeTriangles } from './helpers/glb.js';

const row = (xs, height, y, node = 'hull', from = [0, 0], radius = height) => xs.map((x) => ({ x: x - from[0], up: height - from[1], radius, y, node }));
// the wheels as the kit places them (tanks.py LIGHT_WHEELS_X, buggy.py and raider.py WHEEL_X, airdefence.py and bomber.py WHEELS): x, the axle's height (also
// the radius, unless it is given), the middle's distance from the centre line, the node they are in
// (the trailer's wheels in its own frame, from the hitch at x -1.2, height 0.9)
const WHEELS = {
  light: row([-1.74, -0.58, 0.58, 1.74], 0.5, 1.24),
  buggy: row([1.22, -1.18], 0.48, 0.9),
  airdefence: [...row([4.5, 3.2, 0.7, -0.55], 0.55, 1.22), ...row([-3.3, -4.35], 0.45, 1.03, 'trailer', [-1.2, 0.9])],
  lynx: row([1.6, 0.7, -0.2, -1.1], 0.395, 1.07, 'hull', [0, 0], 0.3), // tracked, without skirts (#449): tanks.py LYNX_ROAD
  raider: [...row([1.27], 0.5, 0.93), ...row([-1.22], 0.5, 1.02)],
  bomber: row([2.3, 0.95, -2, -3.35], 0.6, 1.18),
};

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a, b) => a.map((v, i) => v - b[i]);

/** The nearest face that a line from `o` along `dir` meets: {t, front} (front: its lit side is towards `o`), or null. */
function firstFace(tris, o, dir) {
  let best = null;
  for (const { p } of tris) {
    const n = cross(sub(p[1], p[0]), sub(p[2], p[0])), d = dot(n, dir);
    if (Math.abs(d) < 1e-9) continue;
    const t = dot(n, sub(p[0], o)) / d;
    if (t < 0 || (best && t >= best.t)) continue;
    const q = o.map((v, i) => v + dir[i] * t);
    if ([0, 1, 2].every((k) => dot(cross(sub(p[(k + 1) % 3], p[k]), sub(q, p[k])), n) >= -1e-9)) best = { t, front: d < 0 };
  }
  return best;
}

for (const [kind, wheels] of Object.entries(WHEELS)) {
  test(`${kind}'s hub model: no tyre is open on its inner side`, () => {
    const name = modelName(UNITS, kind, 0), open = [];
    for (const node of new Set(wheels.map((w) => w.node))) {
      const tyres = nodeTriangles(name, node).filter((t) => t.part === 1); // rubber and what sits on it
      for (const w of wheels.filter((v) => v.node === node)) for (const side of [1, -1]) {
        // from the wheel's inner face outwards, at three distances from the axle and eight ways round it
        for (const share of [0.3, 0.55, 0.8]) for (let k = 0; k < 8; k++) {
          const a = (k + 0.37) * Math.PI / 4, r = share * w.radius;
          const hit = firstFace(tyres, [w.x + r * Math.cos(a), w.up + r * Math.sin(a), side * (w.y - 0.35)], [0, 0, side]);
          if (!hit?.front || hit.t > 0.25) open.push(`${node} x ${w.x.toFixed(2)}, side ${side}, ${share} r, ${k}`);
        }
      }
    }
    assert.deepEqual(open.slice(0, 5), [], `${name}: ${open.length} places where you look into a tyre`);
  });
}
