// The hub models' tyres are closed on the inner side too (#441): the hangar's camera sees it under the nose and between the wheels, and a tyre
// without its back is a hole (the game draws front faces only). For every wheel of every wheeled unit with a hub model, the
// road wheels of the Lynx, and the running gear of the Viper (#458: road wheels, idler, sprocket and track links). At the end (#479) a check
// that needs no positions, over every unit that has a hub model: a new one cannot miss it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { UNITS, modelName } from '../src/render/model_files.js';
import { cross, nodeTriangles, readGlb } from './helpers/glb.js';

const row = (xs, height, y, node = 'hull', from = [0, 0], radius = height) => xs.map((x) => ({ x: x - from[0], up: height - from[1], radius, y, node }));
// the wheels as the kit places them (tanks.py LIGHT_WHEELS_X, buggy.py and raider.py WHEEL_X, airdefence.py, bomber.py and uav.py WHEELS): x, the axle's height (also
// the radius, unless it is given), the middle's distance from the centre line, the node they are in
// (the trailer's wheels in its own frame, from the hitch at x -1.2, height 0.9)
const WHEELS = {
  light: row([-1.74, -0.58, 0.58, 1.74], 0.5, 1.24),
  buggy: row([1.22, -1.18], 0.48, 0.9),
  airdefence: [...row([4.5, 3.2, 0.7, -0.55], 0.55, 1.22), ...row([-3.3, -4.35], 0.45, 1.03, 'trailer', [-1.2, 0.9])],
  lynx: row([1.6, 0.7, -0.2, -1.1], 0.395, 1.07, 'hull', [0, 0], 0.3), // tracked, without skirts (#449): tanks.py LYNX_ROAD
  raider: [...row([1.27], 0.5, 0.93), ...row([-1.22], 0.5, 1.02)],
  bomber: row([0.85, -1.08, -2.2], 0.54, 1.02),
  uav: row([2.55, -1.3, -2.6], 0.54, 1.04), // the Kestrel (#290)
  mortar: row([1.95, -1.45], 0.6, 1.02), // the Beetle (#201)
  // the Lynx's gear, moved back 0.33 (atgm.py GEAR_DX): road wheels, idler, sprocket; `deep`: the rays start between the arms and the wheels
  atgm: [...row([1.27, 0.37, -0.53, -1.43], 0.395, 1.07, 'hull', [0, 0], 0.3), ...row([2.02], 0.55, 1.07, 'hull', [0, 0], 0.18),
    ...row([-2.16], 0.62, 1.07, 'hull', [0, 0], 0.24)].map((w) => ({ ...w, deep: 0.18 })),
};

// the tracks on the Lynx's gear: the belt's middle (|y|), the x of the road wheels' span, the idler and sprocket tops ([x, z])
const TRACKS = {
  lynx: { y: 1.07, from: -1.1, to: 1.6, top: [[-1.83, 0.86], [2.35, 0.73]] },
  atgm: { y: 1.07, from: -1.43, to: 1.27, top: [[-2.16, 0.86], [2.02, 0.73]] },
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
          const hit = firstFace(tyres, [w.x + r * Math.cos(a), w.up + r * Math.sin(a), side * (w.y - (w.deep ?? 0.35))], [0, 0, side]);
          if (!hit?.front || hit.t > 0.25) open.push(`${node} x ${w.x.toFixed(2)}, side ${side}, ${share} r, ${k}`);
        }
      }
    }
    assert.deepEqual(open.slice(0, 5), [], `${name}: ${open.length} places where you look into a tyre`);
  });
}

for (const [kind, t] of Object.entries(TRACKS)) {
  test(`${kind}'s hub model: no track link is open on its inner side`, () => {
    const name = modelName(UNITS, kind, 0), track = nodeTriangles(name, 'hull').filter((f) => f.part === 1), open = [];
    // a ray that meets a face's lit side within `near`, at x or 2 cm on (a seam between two links)
    const closed = (x, o, dir, near) => [0, 0.02].some((d) => {
      const hit = firstFace(track, o(x + d), dir);
      return hit?.front && hit.t < near;
    });
    const [[x0, z0], [x1, z1]] = t.top;
    for (const side of [1, -1]) {
      // the bottom run, seen from between the tracks: into the links' inner ends
      for (let x = t.from; x <= t.to; x += 0.09) if (!closed(x, (u) => [u, 0.045, side * (t.y - 0.27)], [0, 0, side], 0.1)) open.push(`bottom x ${x.toFixed(2)}, side ${side}`);
      // the top run, seen from under: the face the wheels run on (beside the guide horns)
      for (let x = t.from; x <= t.to; x += 0.09) {
        if (!closed(x, (u) => [u, z0 + (z1 - z0) * (u - x0) / (x1 - x0) - 0.04, side * (t.y + 0.1)], [0, 1, 0], 0.08)) open.push(`top x ${x.toFixed(2)}, side ${side}`);
      }
    }
    assert.deepEqual(open.slice(0, 5), [], `${name}: ${open.length} places where you look into the track`);
  });
}

// ---- every hub model (#479) ----
// Rays as a player's eye sends them, at the running gear (_PART 1: tyres, wheels, tracks): from between the wheels outwards, and from round the
// vehicle, low and higher. Where the first face of any part that a ray meets is the back of running gear, the game draws nothing: you look into it.

const UNIT_DIR = fileURLToPath(new URL('../assets/models/units/', import.meta.url));
const HUB_UNITS = readdirSync(UNIT_DIR).filter((id) => existsSync(`${UNIT_DIR}${id}/${id}_lod0.glb`));

// the share of the rays that may get through: a ray can slip through the few millimetres between two track links
const SEAMS = 0.001;
// id: [the share it may have, why]: what is left open at the edge of a tyre. Lower it or drop the line when mended; never add one for an open wheel or link.
const OPEN_TREAD = {
  radar: [0.0035, "the Owl's outer row of lugs is still open at its inner ends: thin shards at the tyre's edge from close by (#479; closing them takes 276 triangles, the model has 1 to spare)"],
  airdefence: [0.006, "the Mantis's tread blocks are open where they sit on the tyre: thin shards at its lower edge (found in #479, not yet mended)"],
  bomber: [0.012, "the Condor's tread blocks, the same"],
  buggy: [0.009, "the Hare's tread blocks, the same"],
};

const turn = (q, v) => {
  if (!q) return v;
  const u = q.slice(0, 3), t = cross(u, v).map((c) => 2 * c), w = cross(u, t);
  return v.map((c, i) => c + q[3] * t[i] + w[i]);
};

/** Every triangle of the model, in the vehicle's frame (glTF axes: x forward, y up, z to the side). */
function vehicle(name) {
  const { json } = readGlb(name), parent = new Map();
  json.nodes.forEach((n, i) => (n.children ?? []).forEach((c) => parent.set(c, i)));
  return json.nodes.flatMap((node, i) => {
    if (node.mesh === undefined) return [];
    const place = (point) => {
      let p = point;
      for (let k = i; k !== undefined; k = parent.get(k)) {
        const { scale, rotation, translation } = json.nodes[k];
        if (scale) p = p.map((c, j) => c * scale[j]);
        p = turn(rotation, p);
        if (translation) p = p.map((c, j) => c + translation[j]);
      }
      return p;
    };
    return nodeTriangles(name, node.name).map((t) => ({ p: t.p.map(place), part: t.part }));
  });
}

function bounds(tris) {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const { p } of tris) for (const q of p) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], q[k]); hi[k] = Math.max(hi[k], q[k]); }
  return { lo, hi };
}

/** A tree of boxes over the triangles, so that a ray meets only the few near it. */
function tree(tris) {
  const box = bounds(tris);
  if (tris.length <= 6) return { ...box, tris };
  const size = box.hi.map((v, k) => v - box.lo[k]), k = size.indexOf(Math.max(...size));
  const sorted = [...tris].sort((a, b) => a.p[0][k] + a.p[1][k] + a.p[2][k] - b.p[0][k] - b.p[1][k] - b.p[2][k]);
  return { ...box, kids: [tree(sorted.slice(0, sorted.length >> 1)), tree(sorted.slice(sorted.length >> 1))] };
}

function nearest(node, o, d, best) {
  let lo = 0, hi = best.t;
  for (let k = 0; k < 3; k++) {
    const a = (node.lo[k] - o[k]) / d[k], b = (node.hi[k] - o[k]) / d[k];
    lo = Math.max(lo, Math.min(a, b));
    hi = Math.min(hi, Math.max(a, b));
  }
  if (lo > hi + 1e-9) return best;
  if (node.kids) {
    for (const kid of node.kids) nearest(kid, o, d, best);
    return best;
  }
  for (const tri of node.tris) {
    const [a, b, c] = tri.p, e1 = sub(b, a), e2 = sub(c, a), h = cross(d, e2), det = dot(e1, h);
    if (Math.abs(det) < 1e-12) continue;
    const s = sub(o, a), u = dot(s, h) / det;
    if (u < -1e-7 || u > 1 + 1e-7) continue;
    const q = cross(s, e1), v = dot(d, q) / det;
    if (v < -1e-7 || u + v > 1 + 1e-7) continue;
    const t = dot(e2, q) / det;
    if (t > 1e-5 && t < best.t) Object.assign(best, { t, part: tri.part, front: det > 0 });
  }
  return best;
}

/** [origin, direction] of every ray, for running gear within `lo` to `hi`. */
function eyes({ lo, hi }) {
  const out = [], deg = Math.PI / 180;
  // from under the hull, between the wheels
  for (let x = lo[0]; x <= hi[0]; x += 0.23) {
    for (const h of [0.13, 0.31]) for (const side of [1, -1]) for (const yaw of [-55, -30, 0, 30, 55]) for (const pitch of [-4, 7, 22, 40]) {
      const flat = Math.cos(pitch * deg);
      out.push([[x, h, 0.011], [Math.sin(yaw * deg) * flat, Math.sin(pitch * deg), side * Math.cos(yaw * deg) * flat]]);
    }
  }
  // from round the vehicle
  for (let a = 0; a < 24; a++) for (const h of [0.2, 0.55, 1.4]) {
    const o = [8 * Math.cos((a + 0.21) * 15 * deg), h, 8 * Math.sin((a + 0.21) * 15 * deg)];
    for (let x = lo[0] + 0.05; x < hi[0]; x += 0.31) for (const y of [0.09, 0.27, 0.5, 0.75]) for (const z of [lo[2] + 0.2, 0.013, hi[2] - 0.2]) out.push([o, sub([x, y, z], o)]);
  }
  return out;
}

for (const id of HUB_UNITS) {
  test(`${id}'s hub model: nowhere do you look into its wheels or tracks`, () => {
    const tris = vehicle(modelName(UNITS, id, 0)), gear = tris.filter((t) => t.part === 1);
    assert.ok(gear.length, `${id}: no running gear (_PART 1) to check`);
    const root = tree(tris), rays = eyes(bounds(gear));
    const open = rays.filter(([o, d]) => {
      const hit = nearest(root, o, d, { t: Infinity });
      return hit.front === false && hit.part === 1;
    }).length;
    const [share, why] = OPEN_TREAD[id] ?? [SEAMS, 'the seams between links'];
    assert.ok(open <= share * rays.length, `${id}: ${open} of ${rays.length} rays look into the running gear, ${Math.floor(share * rays.length)} allowed (${why})`);
  });
}
