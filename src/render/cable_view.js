// The power cables on the ground (#240, part of #224): every cable of both sides in one mesh and one draw call.
//
// A cable is a polyline on the map; it is drawn as a thick dark cable with a pale clamp every CLAMP_GAP metres, draped over the
// drawn ground. It is made of pieces of PIECE metres along its length (the last one shorter), and each piece is
//   'live'  its clamps are pale with a small warm light, and a soft warm light runs along the cable in the polyline's direction
//           (PULSE: every `gap` metres one light `length` long at `speed` metres a second)
//   'dead'  no light, grey clamps: a dark line
//   'cut'   only the ends are left (STUB metres, bright torn copper at the tips); the middle is gone
//
// Cross-section (metres, CABLE): three points, a low roof over the ground: `half` to each side at `foot` under the ground, the top at `top` over it,
// with round normals, so it looks like a tube 0.52 m wide and 0.34 m high for 4 triangles a step of STEP metres. A clamp (CLAMP) is a chamfered
// block across it: 8 triangles. 100 m of cable: 400 + 320 triangles. It casts no shadow (it lies on the ground: its own dark foot is in the
// vertex colour) and receives the sun's. It is never a thing to drive round: the sim knows no thickness.
//
// Not wired into a match yet (the power task does that). How to:
//   const cables = createCableView(level); scene.add(cables.group);
//   cables.set([{ id: 7, points: [{ x, z }, ...], states: ['live', 'cut', 'dead'] }]);   // when a cable is laid, longer or gone
//   cables.setState(7, 1, 'live');                  // one piece changed: writes that piece's numbers, builds nothing
//   cables.setStates(7, 'dead');                    // or all of them (a name, or a list)
//   cables.update(dt);                              // every drawn frame: the light moves
//   if (cables.animating) requestRender();          // true while any piece is live
// `level` is the Level (sampleHeight), or a function (x, z) => the ground's height.

import * as THREE from 'three';
import { sampleHeight } from '../world/level.js';
import { applyHaze } from './stage.js';

export const PIECE = 10; // metres of cable in one piece (the spec: 120 hp each)
export const STATES = ['cut', 'dead', 'live']; // the attribute's value is the index
export const STEP = 1; // metres between two cross-sections (the ground's grid is 0.5 m)
export const CABLE = { half: 0.26, top: 0.34, foot: 0.12 };
export const CLAMP_GAP = 2.5; // metres; the first half a gap from the cable's start
export const CLAMP = { half: 0.46, length: 0.44, top: 0.46, chamfer: 0.16 };
export const STUB = 1.6; // metres of a cut piece that stay at each end
export const PULSE = { gap: 14, length: 4.5, speed: 9 };
/** sRGB: rubber, a live and a dead clamp, the torn copper, the light. */
export const COLOURS = { rubber: '#232322', clamp: '#cfc8b0', clampDead: '#6f6c63', copper: '#b5713c', light: '#ffd488' };

/** A cable's points resampled every `step` metres (the corners kept): [{x, z, s}], `s` metres from its start. Points on top of each other are one. */
export function resample(points, step = STEP) {
  const out = [];
  let s = 0;
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    if (!out.length) { out.push({ x: p.x, z: p.z, s: 0 }); continue; }
    const a = points[i - 1], d = Math.hypot(p.x - a.x, p.z - a.z);
    if (d < 1e-6) continue;
    const n = Math.max(1, Math.ceil(d / step - 1e-6));
    for (let k = 1; k <= n; k++) out.push({ x: a.x + ((p.x - a.x) * k) / n, z: a.z + ((p.z - a.z) * k) / n, s: s + (d * k) / n });
    s += d;
  }
  return out;
}

/** A polyline's length on the map, metres. */
export const cableLength = (points) => points.reduce((sum, p, i) => sum + (i ? Math.hypot(p.x - points[i - 1].x, p.z - points[i - 1].z) : 0), 0);
/** How many pieces a cable of `length` metres has. */
export const pieceCount = (length) => Math.max(1, Math.ceil(length / PIECE - 1e-6));

const stateIndex = (s) => { const i = STATES.indexOf(s); return i < 0 ? 1 : i; };

/**
 * The arrays of every cable's mesh. Each cable {id, points: [{x, z}], states?} (a missing state is 'dead').
 * @returns {{position, normal, cable, index, ranges: Map}} `cable` per vertex: metres from the cable's start, metres into the piece, the piece's length,
 *   state + 4 on a clamp; `ranges` id -> [[first vertex, count] per run, ...] per piece
 */
export function buildCables(list, heightAt) {
  const position = [], normal = [], cable = [], index = [], ranges = new Map();
  for (const c of list) {
    const total = cableLength(c.points);
    if (!(total > 1e-6)) { ranges.set(c.id, []); continue; }
    const n = pieceCount(total), states = Array.from({ length: n }, (_, k) => stateIndex(c.states?.[k]));
    const runs = Array.from({ length: n }, () => []);
    const path = resample(c.points);
    const at = (s) => { // the point and the direction `s` metres along
      let i = 1;
      while (i < path.length - 1 && path[i].s < s) i++;
      const a = path[i - 1], b = path[i], d = Math.max(b.s - a.s, 1e-6), t = Math.min(1, Math.max(0, (s - a.s) / d));
      return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, dx: (b.x - a.x) / d, dz: (b.z - a.z) / d };
    };
    const vert = (x, y, z, nx, ny, nz, s, k, clamp) => {
      const l = Math.hypot(nx, ny, nz) || 1, from = k * PIECE;
      position.push(x, y, z); normal.push(nx / l, ny / l, nz / l);
      cable.push(s, s - from, Math.min(PIECE, total - from), states[k] + (clamp ? 4 : 0));
      return position.length / 3 - 1;
    };
    for (let k = 0; k < n; k++) {
      const from = k * PIECE, to = Math.min(total, from + PIECE), first = position.length / 3;
      const stops = [from, ...path.map((p) => p.s).filter((s) => s > from + 1e-4 && s < to - 1e-4), to];
      let last = null;
      for (const s of stops) {
        const p = at(s), q = at(Math.min(total, s + 1e-3)); // at a corner the mean of both directions
        let dx = p.dx + q.dx, dz = p.dz + q.dz;
        const l = Math.hypot(dx, dz) || 1;
        dx /= l; dz /= l;
        const rx = -dz, rz = dx, h = CABLE.half; // to the right of the way
        const yl = heightAt(p.x - rx * h, p.z - rz * h), yr = heightAt(p.x + rx * h, p.z + rz * h), y = Math.max(heightAt(p.x, p.z), (yl + yr) / 2);
        const ring = [vert(p.x - rx * h, yl - CABLE.foot, p.z - rz * h, -rx, 0.35, -rz, s, k), vert(p.x, y + CABLE.top, p.z, 0, 1, 0, s, k), vert(p.x + rx * h, yr - CABLE.foot, p.z + rz * h, rx, 0.35, rz, s, k)];
        if (last) for (const j of [0, 1]) index.push(last[j], last[j + 1], ring[j], last[j + 1], ring[j + 1], ring[j]);
        last = ring;
      }
      for (let s = (Math.ceil(from / CLAMP_GAP - 0.5 - 1e-6) + 0.5) * CLAMP_GAP; s < to - 1e-6; s += CLAMP_GAP) {
        const p = at(s), rx = -p.dz, rz = p.dx, hl = CLAMP.length / 2, w = CLAMP.half, c0 = w - CLAMP.chamfer;
        const rows = [-1, 1].map((e) => { // its back and its front edge, each on the ground under it
          const ex = p.x + p.dx * hl * e, ez = p.z + p.dz * hl * e, top = heightAt(ex, ez) + CLAMP.top;
          const foot = (r) => heightAt(ex + rx * r, ez + rz * r) - CABLE.foot;
          return [[-w, foot(-w), -1, 0.3], [-c0, top, -0.3, 1], [c0, top, 0.3, 1], [w, foot(w), 1, 0.3]]
            .map(([r, y, nr, ny]) => vert(ex + rx * r, y, ez + rz * r, rx * nr + p.dx * e * 0.5, ny, rz * nr + p.dz * e * 0.5, s, k, true));
        });
        const [a, b] = rows;
        for (const j of [0, 1, 2]) index.push(a[j], a[j + 1], b[j], a[j + 1], b[j + 1], b[j]);
        index.push(a[0], a[2], a[1], a[0], a[3], a[2], b[0], b[1], b[2], b[0], b[2], b[3]); // the two ends
      }
      runs[k].push([first, position.length / 3 - first]);
    }
    ranges.set(c.id, runs);
  }
  return { position: new Float32Array(position), normal: new Float32Array(normal), cable: new Float32Array(cable), index: new Uint32Array(index), ranges };
}

const f = (x) => x.toFixed(3);
const colour = (hex) => { const c = new THREE.Color(hex); return `vec3(${f(c.r)}, ${f(c.g)}, ${f(c.b)})`; }; // linear, as the shader works

/** The cables' material: Lambert with the stage's sun, shadow, haze and fog of war; `time` {value: seconds} moves the light. */
export function cableMaterial(time) {
  const m = new THREE.MeshLambertMaterial({ color: '#ffffff' });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uCableTime = time;
    shader.vertexShader = `attribute vec4 aCable;\nvarying vec4 vCable;\nvarying float vCableTop;\n${shader.vertexShader}`
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n  vCable = aCable;\n  vCableTop = normal.y;');
    shader.fragmentShader = `uniform float uCableTime;\nvarying vec4 vCable;\nvarying float vCableTop;\n${shader.fragmentShader}`
      .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
        float cableClamp = step(3.5, vCable.w);
        float cableState = floor(vCable.w - 4.0 * cableClamp + 0.5); // 0 cut, 1 dead, 2 live
        float cableLive = step(1.5, cableState);
        float cableTip = 1e3; // metres to the torn end of a cut piece
        if (cableState < 0.5) {
          float jag = 0.12 * sin(vCable.x * 41.0 + vCableTop * 9.0);
          cableTip = min(${f(STUB)}, vCable.z * 0.3) + jag - min(vCable.y, vCable.z - vCable.y);
          if (cableTip < 0.0) discard;
        }
        vec3 cableRubber = ${colour(COLOURS.rubber)} * (0.55 + 0.75 * smoothstep(0.35, 1.0, vCableTop));
        vec3 cableBody = mix(cableRubber, mix(${colour(COLOURS.clampDead)}, ${colour(COLOURS.clamp)}, cableLive), cableClamp);
        cableBody = mix(cableBody, ${colour(COLOURS.copper)}, (1.0 - smoothstep(0.1, 0.45, cableTip)) * (1.0 - cableClamp));
        diffuseColor.rgb *= cableBody;`)
      .replace('#include <emissivemap_fragment>', /* glsl */ `#include <emissivemap_fragment>
        {
          float ahead = mod(uCableTime * ${f(PULSE.speed)} - vCable.x, ${f(PULSE.gap)}); // metres behind the light's head
          float pulse = cableLive * smoothstep(0.0, 0.6, ahead) * (1.0 - smoothstep(0.6, ${f(PULSE.length)}, ahead));
          float crest = smoothstep(0.45, 0.95, vCableTop);
          totalEmissiveRadiance += ${colour(COLOURS.light)} * cableLive * (crest * (0.07 + 0.75 * pulse) * (1.0 - cableClamp) + cableClamp * (0.1 + 0.5 * pulse));
        }`);
  };
  m.customProgramCacheKey = () => 'cable';
  return applyHaze(m);
}

/** See the head of this file. */
export function createCableView(level) {
  const heightAt = typeof level === 'function' ? level : (x, z) => sampleHeight(level, x, z);
  const group = new THREE.Group();
  group.name = 'cables';
  const time = { value: 0 }, material = cableMaterial(time);
  let mesh = null, ranges = new Map(), live = 0;
  const attr = () => mesh?.geometry.getAttribute('aCable') ?? null;
  const countLive = () => { // pieces, not vertices
    live = 0;
    const a = attr();
    for (const runs of ranges.values()) for (const [[first] = []] of runs) if (first !== undefined && a.getW(first) % 4 === 2) live++;
  };
  function write(runs, k, state) {
    const a = attr(), v = stateIndex(state);
    for (const [first, count] of runs[k] ?? []) {
      if (a.getW(first) % 4 === v) continue;
      for (let i = first; i < first + count; i++) a.setW(i, v + (a.getW(i) >= 4 ? 4 : 0));
      a.addUpdateRange(first * 4, count * 4);
      a.needsUpdate = true;
    }
  }
  return {
    group,
    /** True while any piece is live: its light moves, so the page keeps drawing. */
    get animating() { return live > 0; },
    get triangles() { return mesh ? mesh.geometry.index.count / 3 : 0; },
    /** Every cable there is now, [{id, points: [{x, z}], states}]; builds the one mesh again (a few hundred metres: well under a millisecond a cable). */
    set(list) {
      if (mesh) { group.remove(mesh); mesh.geometry.dispose(); mesh = null; }
      const b = buildCables(list, heightAt);
      ranges = b.ranges; live = 0;
      if (!b.index.length) return;
      const g = new THREE.BufferGeometry()
        .setAttribute('position', new THREE.BufferAttribute(b.position, 3)).setAttribute('normal', new THREE.BufferAttribute(b.normal, 3))
        .setAttribute('aCable', new THREE.BufferAttribute(b.cable, 4)).setIndex(new THREE.BufferAttribute(b.index, 1));
      g.computeBoundingSphere();
      mesh = new THREE.Mesh(g, material);
      mesh.name = 'cables';
      mesh.receiveShadow = true;
      group.add(mesh);
      countLive();
    },
    /** Piece `k` of cable `id` is now `state` ('live', 'dead' or 'cut'); an unknown cable or piece is left alone. */
    setState(id, k, state) { const runs = ranges.get(id); if (runs) { write(runs, k, state); countLive(); } },
    /** Every piece of cable `id`: one state, or a list of them. */
    setStates(id, states) {
      const runs = ranges.get(id);
      if (!runs) return;
      runs.forEach((_, k) => { const s = Array.isArray(states) ? states[k] : states; if (s) write(runs, k, s); });
      countLive();
    },
    /** `dt` seconds on: the light travels. Costs one number. */
    update(dt) { if (live) time.value = (time.value + dt) % (PULSE.gap / PULSE.speed * 1000); },
    dispose() { if (mesh) { group.remove(mesh); mesh.geometry.dispose(); mesh = null; } material.dispose(); ranges = new Map(); live = 0; },
  };
}
