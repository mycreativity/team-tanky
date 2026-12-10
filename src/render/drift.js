// The start screen's camera drift (polish task 13): while the start screen is up the camera
// glides slowly along a composed loop over the island, and stops the moment the player
// touches the map. Pure: no DOM, no Three.js; main.js moves the camera rig with the poses.
//
// The loop (driftPath) is made from the level itself, so a new level gets one without
// editing anything: the first base, the island's middle seen from the north, the second base,
// the middle seen from the south, and back. Each stop is a pose {x, z, w} (focus and view
// width in metres); a closed Catmull-Rom spline runs through them, at a steady pace by
// arc length, so the camera never hurries between close stops or lingers between far ones.
// The middle stops are wider than the bases (the whole battlefield), the bases closer (the
// buildings). Every width stays inside the device's zoom limits.
//
// createDrift(path) keeps the time. advance(dt) moves it by the frame's dt, clamped to
// MAX_DT, so a page that was hidden (no frames) comes back where it was instead of jumping,
// and a stalled frame moves the camera by one short step. start(pose) begins at the loop's
// point nearest the camera and eases from the camera's own pose to the loop over BLEND_S, so
// the camera never jumps when the drift begins (the first visit, or a return to the start
// screen after a match).

export const LOOP_S = 150; // seconds for one round: slow enough to read as a camera move, not a ride
export const BLEND_S = 3; // seconds from the camera's pose onto the loop
export const MAX_DT = 0.1; // seconds a frame may move the drift at most
const SAMPLES = 64; // arc-length table points per segment

/**
 * The loop's stops for `level` ({minX, minZ, width, depth, bases: [{x, z}]}), clamped to the
 * zoom limits {min, max} of this device (max may be Infinity).
 * @returns {{x: number, z: number, w: number}[]}
 */
export function driftStops(level, { min = 40, max = Infinity } = {}) {
  const cx = level.minX + level.width / 2, cz = level.minZ + level.depth / 2;
  const b = level.bases?.length >= 2 ? level.bases : [
    { x: level.minX + level.width * 0.25, z: cz }, { x: level.minX + level.width * 0.75, z: cz },
  ];
  const clampW = (w) => Math.max(min, Math.min(max, w));
  const toward = (p, k) => ({ x: p.x + (cx - p.x) * k, z: p.z + (cz - p.z) * k }); // a little inland of a base
  const off = level.depth * 0.12; // the middle stops north and south of the centre
  const base = clampW(level.width * 0.38), mid = clampW(level.width * 0.55);
  const a = toward(b[0], 0.2), c = toward(b[1], 0.2);
  return [
    { x: a.x, z: a.z, w: base },
    { x: cx, z: cz - off, w: mid },
    { x: c.x, z: c.z, w: base },
    { x: cx, z: cz + off, w: mid },
  ];
}

function catmull(p0, p1, p2, p3, t, k) {
  const t2 = t * t, t3 = t2 * t;
  return 0.5 * ((2 * p1[k]) + (-p0[k] + p2[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t2 + (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * t3);
}

/**
 * A closed loop through `stops`: {at(u, out): out} with u in [0, 1) by arc length (in x and z).
 * @param {{x: number, z: number, w: number}[]} stops
 */
export function driftPath(stops) {
  const n = stops.length;
  const pt = (seg, t, out) => {
    const p0 = stops[(seg - 1 + n) % n], p1 = stops[seg], p2 = stops[(seg + 1) % n], p3 = stops[(seg + 2) % n];
    out.x = catmull(p0, p1, p2, p3, t, 'x');
    out.z = catmull(p0, p1, p2, p3, t, 'z');
    out.w = catmull(p0, p1, p2, p3, t, 'w');
    return out;
  };
  // Arc-length table: cumulative length at every sample of every segment.
  const total = n * SAMPLES;
  const lens = new Float64Array(total + 1);
  const p = { x: 0, z: 0, w: 0 }, q = { x: 0, z: 0, w: 0 };
  pt(0, 0, p);
  for (let i = 1; i <= total; i++) {
    const seg = Math.floor((i - 1) / SAMPLES) % n, t = (i - seg * SAMPLES) / SAMPLES;
    pt(seg, t, q);
    lens[i] = lens[i - 1] + Math.hypot(q.x - p.x, q.z - p.z);
    p.x = q.x; p.z = q.z;
  }
  const length = lens[total];
  return {
    length,
    stops,
    /** The pose at the fraction `u` of the loop's length, into out {x, z, w}. */
    at(u, out = { x: 0, z: 0, w: 0 }) {
      const f = ((u % 1) + 1) % 1;
      const want = f * length;
      let lo = 0, hi = total; // the last table index whose length is <= want
      while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (lens[mid] <= want) lo = mid; else hi = mid; }
      const span = lens[lo + 1] - lens[lo];
      const g = (lo + (span > 0 ? (want - lens[lo]) / span : 0)) / SAMPLES; // in segments
      const seg = Math.min(n - 1, Math.floor(g));
      return pt(seg, g - seg, out);
    },
    /** The loop fraction of stop `i`. */
    stopAt(i) { return lens[(i % n) * SAMPLES] / length; },
  };
}

const smooth = (t) => t * t * (3 - 2 * t);

/**
 * The drift's clock. `path` from driftPath.
 * @returns {{readonly on: boolean, start(pose): void, stop(): void, advance(dt, out): object}}
 */
export function createDrift(path, { loop = LOOP_S, blend = BLEND_S } = {}) {
  let on = false, u = 0, since = 0;
  const from = { x: 0, z: 0, w: 0 }, onPath = { x: 0, z: 0, w: 0 };
  return {
    get on() { return on; },
    /** Begins at the loop's stop nearest `pose` {x, z, w}, easing from it onto the loop. */
    start(pose) {
      let best = 0, bestD = Infinity;
      path.stops.forEach((s, i) => { const d = Math.hypot(s.x - pose.x, s.z - pose.z); if (d < bestD) { bestD = d; best = i; } });
      u = path.stopAt(best);
      from.x = pose.x; from.z = pose.z; from.w = pose.w;
      since = 0;
      on = true;
    },
    stop() { on = false; },
    /** Moves the drift by `dt` seconds (clamped to MAX_DT) and writes the pose into out {x, z, w}. */
    advance(dt, out) {
      const step = Math.max(0, Math.min(MAX_DT, Number.isFinite(dt) ? dt : 0));
      u = (u + step / loop) % 1;
      since += step;
      path.at(u, onPath);
      const k = blend > 0 ? smooth(Math.min(1, since / blend)) : 1;
      out.x = from.x + (onPath.x - from.x) * k;
      out.z = from.z + (onPath.z - from.z) * k;
      out.w = from.w + (onPath.w - from.w) * k;
      return out;
    },
  };
}
