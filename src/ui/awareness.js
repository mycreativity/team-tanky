// Battle awareness (task 07): small markers on the screen's edge for what happens outside the
// view. Pure: no DOM, no Three.js; the page (src/ui/edge_markers.js) draws what this returns.
//
// Sources, in priority order (KINDS):
//   'hit'       one of your tanks hit in the last HIT_LINGER seconds (a 'hit' event on it); the
//               marker follows the tank and pulses once per hit (marker.pulse in that frame)
//   'hq'        your HQ or one of your placed buildings hit (a 'hit' event on it with damage > 0): at the hit, lingers HIT_LINGER
//               seconds and pulses once per hit; one spot, so a barrage is one marker
//   'lost'      one of your tanks destroyed (a 'destroyed' event of your side): where it died,
//               for LOSS_LINGER seconds
//   'truck'     each truck an armed [Condor] could launch from (issue #446, ui/condor.js pointsAt): `trucks(id)` says which; it looks as 'selected'
//   'selected'  each selected tank of yours (a quiet marker, so you can find what you order): `selected(id)` says which
// A tank gives one source only, the most urgent: under fire, then a truck, then selected. Enemy tanks give none: this is not
// a radar for hunting the enemy (there is fog of war: the markers never point at enemies, seen or not).
//
// Geometry: the caller hands the camera's view-projection matrix (column-major, Three.js's
// Matrix4.elements) instead of a rectangle on the ground: the ground in view is a trapezoid,
// and on a phone's widest view the camera plane cuts the island, so points behind the camera
// must still point the right way. A point is in view when its clip position is inside the
// frustum's sides; then nothing shows. Otherwise the marker sits where the ray from the screen
// centre (the focus) towards the point meets `ring`, the line the markers' centres run on
// (inside the safe area). The clip x and y are used undivided: for a point in front of the
// camera that is the same direction as on screen, and behind it (w < 0) the division would
// mirror it while the undivided pair keeps pointing the right way.
// Keep-outs (the HUD, the menu button, [Box], the side switch) block stretches of the ring; a
// marker that would sit on one slides along the ring to the nearest free spot.
// Then markers closer than MERGE_PX merge into one (any kinds: the most urgent kind shows, with
// the count of all the merged tanks), and at most MARKER_MAX show, the most urgent first.
//
// Per frame nothing is allocated: fixed pools for the sources, the tank records, the losses
// and the markers.

import { STRUCTURE_ID } from '../sim/structures.js';

export const KINDS = ['hit', 'hq', 'lost', 'truck', 'selected']; // priority: the first is the most urgent
export const HIT_LINGER = 4; // seconds a marker stays after the last hit on a tank
export const LOSS_LINGER = 5; // seconds a lost tank's marker stays
export const MERGE_PX = 44; // markers closer than this (centre to centre) are one
export const MARKER_MAX = 5;
export const MARKER_R = 22; // half the 44 px tap target: the ring is this far inside the safe area
export const GLIDE_S = 0.4; // a tap on a marker glides the camera there in this long

const MAX_SOURCES = 64;
const MAX_TANKS = 32; // tank records (hits)
const MAX_SPOTS = 16; // losses (and injected test sources)
const MAX_SPANS = 64; // blocked stretches of the ring

/** Clip coordinates {x, y, w} of world point (x, y, z) through column-major 4x4 `m`, into `out`. */
export function clipInto(m, x, y, z, out) {
  out.x = m[0] * x + m[4] * y + m[8] * z + m[12];
  out.y = m[1] * x + m[5] * y + m[9] * z + m[13];
  out.w = m[3] * x + m[7] * y + m[11] * z + m[15];
  return out;
}

/** True when clip position `c` is inside the view (on screen, in front of the camera). */
export function inView(c) {
  return c.w > 0 && c.x <= c.w && c.x >= -c.w && c.y <= c.w && c.y >= -c.w;
}

const _clip = { x: 0, y: 0, w: 0 };
/** True when world point (x, y, z) is inside the view of column-major view-projection matrix `m` (#280: the alert for an attack only shows for what is out of view). */
export function pointInView(m, x, y, z) {
  return inView(clipInto(m, x, y, z, _clip));
}

/**
 * Where the marker for clip position `c` sits on `ring` {left, top, right, bottom} (CSS px) of a
 * `width` x `height` screen: the ray from the screen centre towards the point, written into
 * `out` {x, y}. Returns false (and writes nothing) when the point is in view.
 */
export function edgePoint(c, width, height, ring, out) {
  if (inView(c)) return false;
  const cx = Math.min(Math.max(width / 2, ring.left), ring.right);
  const cy = Math.min(Math.max(height / 2, ring.top), ring.bottom);
  let dx = c.x * width / 2, dy = -c.y * height / 2; // undivided: see the header
  if (dx === 0 && dy === 0) dy = 1; // straight behind the camera: the bottom edge
  let t = Infinity;
  if (dx > 0) t = Math.min(t, (ring.right - cx) / dx);
  else if (dx < 0) t = Math.min(t, (ring.left - cx) / dx);
  if (dy > 0) t = Math.min(t, (ring.bottom - cy) / dy);
  else if (dy < 0) t = Math.min(t, (ring.top - cy) / dy);
  out.x = Math.min(Math.max(cx + dx * t, ring.left), ring.right);
  out.y = Math.min(Math.max(cy + dy * t, ring.top), ring.bottom);
  return true;
}

// The ring as one line s = 0..P, clockwise from the top left corner: top, right, bottom, left.
function ringS(ring, x, y) {
  const w = ring.right - ring.left, h = ring.bottom - ring.top;
  const dTop = Math.abs(y - ring.top), dRight = Math.abs(x - ring.right), dBottom = Math.abs(y - ring.bottom), dLeft = Math.abs(x - ring.left);
  const m = Math.min(dTop, dRight, dBottom, dLeft);
  if (m === dTop) return x - ring.left;
  if (m === dRight) return w + (y - ring.top);
  if (m === dBottom) return w + h + (ring.right - x);
  return 2 * w + h + (ring.bottom - y);
}

function ringXY(ring, s, out) {
  const w = ring.right - ring.left, h = ring.bottom - ring.top, p = 2 * (w + h);
  s = ((s % p) + p) % p;
  if (s <= w) { out.x = ring.left + s; out.y = ring.top; }
  else if (s <= w + h) { out.x = ring.right; out.y = ring.top + s - w; }
  else if (s <= 2 * w + h) { out.x = ring.right - (s - w - h); out.y = ring.bottom; }
  else { out.x = ring.left; out.y = ring.bottom - (s - 2 * w - h); }
  return out;
}

const _spans = new Float64Array(MAX_SPANS * 2);

/** Fills _spans with the stretches of the ring that the keep-outs (grown by `margin`) cover; returns their number. */
function blockedSpans(ring, keepouts, count, margin) {
  const w = ring.right - ring.left, h = ring.bottom - ring.top;
  let n = 0;
  for (let i = 0; i < count; i++) {
    const k = keepouts[i];
    if (!k || !(k.right > k.left) || !(k.bottom > k.top)) continue;
    const l = k.left - margin, r = k.right + margin, t = k.top - margin, b = k.bottom + margin;
    const x0 = Math.max(l, ring.left), x1 = Math.min(r, ring.right), y0 = Math.max(t, ring.top), y1 = Math.min(b, ring.bottom);
    if (t <= ring.top && ring.top <= b) n = addSpan(n, x0 - ring.left, x1 - ring.left);
    if (l <= ring.right && ring.right <= r) n = addSpan(n, w + y0 - ring.top, w + y1 - ring.top);
    if (t <= ring.bottom && ring.bottom <= b) n = addSpan(n, w + h + ring.right - x1, w + h + ring.right - x0);
    if (l <= ring.left && ring.left <= r) n = addSpan(n, 2 * w + h + ring.bottom - y1, 2 * w + h + ring.bottom - y0);
  }
  return n;
}

function addSpan(n, a, b) {
  if (!(b > a) || n >= MAX_SPANS) return n;
  _spans[2 * n] = a; _spans[2 * n + 1] = b;
  return n + 1;
}

function insideSpan(s, n, p) {
  for (let i = 0; i < n; i++) {
    const a = _spans[2 * i], b = _spans[2 * i + 1];
    if ((s > a && s < b) || (s + p > a && s + p < b) || (s - p > a && s - p < b)) return true;
  }
  return false;
}

/** Blocked on both sides of s: inside a span, or where two meet (a corner, the ring's start); a span's end is free. */
function blockedAt(s, n, p) {
  return insideSpan(s - 1e-6, n, p) && insideSpan(s + 1e-6, n, p);
}

/**
 * Moves the point (x, y) on `ring` out of the keep-outs ({left, top, right, bottom}, the first
 * `count`, each grown by `margin`) to the nearest free spot along the ring, into `out`. Returns
 * false (out = the point) when the whole ring is blocked.
 */
export function slideClear(ring, x, y, keepouts, count, margin, out) {
  out.x = x; out.y = y;
  const n = blockedSpans(ring, keepouts, count, margin);
  const p = 2 * (ring.right - ring.left + ring.bottom - ring.top);
  const s = ringS(ring, x, y);
  if (!blockedAt(s, n, p)) return true;
  let best = NaN, bestD = Infinity;
  for (let i = 0; i < 2 * n; i++) {
    const c = _spans[i];
    if (blockedAt(c, n, p)) continue;
    const d0 = Math.abs(c - s) % p, d = Math.min(d0, p - d0);
    if (d < bestD) { bestD = d; best = c; }
  }
  if (Number.isNaN(best)) return false;
  ringXY(ring, best, out);
  return true;
}

/** Ease-out (cubic, no overshoot) from {x0, z0} to {x1, z1} over g.dur seconds from g.t0, into out {x, z}; true once done. */
export function glideAt(g, now, out) {
  const t = g.dur > 0 ? Math.min(1, Math.max(0, (now - g.t0) / g.dur)) : 1;
  const e = 1 - (1 - t) ** 3;
  out.x = g.x0 + (g.x1 - g.x0) * e;
  out.z = g.z0 + (g.z1 - g.z0) * e;
  return t >= 1;
}

/**
 * @param {{heightAt?: (x: number, z: number) => number}} [opts] the ground height for a world
 *   point (the markers' projection), 0 by default
 * @returns {{markers: Array, reset(): void, inject(kind, x, z, seconds?): void,
 *   update(input): number}}
 *   update({now, side, units, events, trucks, selected, matrix, width, height, ring,
 *   keepouts, keepCount}) returns how many of `markers` show this frame:
 *   now seconds; side 0 | 1 (anything else: none show); units the live tanks {id, side, x, z, hp};
 *   events this frame's match events;
 *   trucks(id), selected(id) -> boolean; matrix the view-projection matrix; width, height the screen in CSS
 *   px; ring the markers' line {left, top, right, bottom}; keepouts rects to stay off.
 *   A marker: {kind, x, y (screen), count, pulse, wx, wz (world: where a tap glides to), key}.
 */
export function createAwareness({ heightAt = () => 0 } = {}) {
  const tanks = Array.from({ length: MAX_TANKS }, () => ({ id: null, t: -Infinity, pulse: false }));
  const spots = Array.from({ length: MAX_SPOTS }, () => ({ kind: null, x: 0, z: 0, until: -Infinity, pulse: false, key: 0 }));
  const sources = Array.from({ length: MAX_SOURCES }, () => ({ kind: '', x: 0, y: 0, wx: 0, wz: 0, pulse: false, key: 0 }));
  const markers = Array.from({ length: MAX_SOURCES }, () => ({ kind: '', x: 0, y: 0, count: 0, pulse: false, wx: 0, wz: 0, key: 0, sx: 0, sz: 0, sn: 0 }));
  const clip = { x: 0, y: 0, w: 0 }, edge = { x: 0, y: 0 }, slid = { x: 0, y: 0 };
  let lastSide = null;
  let spotKey = 1e6; // keys of spots (tanks use their id)
  let ns = 0; // sources this frame
  const fr = { matrix: null, width: 0, height: 0, ring: null, keepouts: null, keepCount: 0 }; // this frame's view, for source()

  /** A source at world (wx, wz), when it is out of view: its spot on the ring, slid clear of the keep-outs. */
  function source(kind, wx, wz, pulse, key) {
    if (ns >= MAX_SOURCES) return;
    clipInto(fr.matrix, wx, heightAt(wx, wz), wz, clip);
    if (!edgePoint(clip, fr.width, fr.height, fr.ring, edge)) return; // in view: nothing
    slideClear(fr.ring, edge.x, edge.y, fr.keepouts, fr.keepCount, MARKER_R, slid);
    const s = sources[ns++];
    s.kind = kind; s.x = slid.x; s.y = slid.y; s.wx = wx; s.wz = wz; s.pulse = pulse; s.key = key;
  }

  function reset() {
    for (let i = 0; i < tanks.length; i++) { const t = tanks[i]; t.id = null; t.t = -Infinity; t.pulse = false; }
    for (let i = 0; i < spots.length; i++) { const s = spots[i]; s.kind = null; s.until = -Infinity; s.pulse = false; }
  }

  function tankRecord(id) {
    let free = null;
    for (let i = 0; i < tanks.length; i++) {
      const t = tanks[i];
      if (t.id === id) return t;
      if (!free || t.t < free.t) free = t; // the oldest record is reused
    }
    free.id = id; free.t = -Infinity; free.pulse = false;
    return free;
  }

  function addSpot(kind, x, z, until, pulse = false) {
    let free = spots[0];
    for (let i = 0; i < spots.length; i++) if (spots[i].until < free.until) free = spots[i];
    free.kind = kind; free.x = x; free.z = z; free.until = until; free.pulse = pulse; free.key = spotKey++;
  }

  function findUnit(units, id) {
    for (let i = 0; i < units.length; i++) if (units[i].id === id) return units[i];
    return null;
  }

  /** A source for each of your live units that `is` says, but not one under fire or one that `not` has had: one source per tank. */
  function quiet(kind, units, side, now, is, not) {
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (u.side !== side || !(u.hp > 0) || !is(u.id) || (not && not(u.id))) continue;
      let hit = false;
      for (let j = 0; j < tanks.length; j++) if (tanks[j].id === u.id && now - tanks[j].t <= HIT_LINGER) { hit = true; break; }
      if (!hit) source(kind, u.x, u.z, false, u.id);
    }
  }

  return {
    markers,
    reset,
    /** Test hook (?debug): a source of `kind` at (x, z) from `now` for `seconds` ('hit' pulses once). */
    inject(kind, x, z, now, seconds = LOSS_LINGER) { addSpot(kind, x, z, now + seconds, kind === 'hit'); },

    update({ now, side, units = [], events = [], trucks = null, selected = null, matrix, width, height, ring, keepouts = [], keepCount = keepouts.length }) {
      if (side !== lastSide) { reset(); lastSide = side; }
      if ((side !== 0 && side !== 1) || !matrix || !ring) return 0;
      // This frame's events: hits on your live tanks, losses of yours.
      for (let i = 0; i < events.length; i++) {
        const e = events[i];
        if (e.type === 'hit' && e.id >= STRUCTURE_ID) { // a building's: only your own, only while it still takes damage
          if (!(e.damage > 0) || e.side !== side) continue;
          let s = null;
          for (let j = 0; j < spots.length; j++) if (spots[j].kind === 'hq') { s = spots[j]; break; }
          if (!s) { addSpot('hq', e.x, e.z, now + HIT_LINGER, true); continue; }
          s.x = e.x; s.z = e.z; s.until = now + HIT_LINGER; s.pulse = true;
        } else if (e.type === 'hit') {
          const u = findUnit(units, e.id);
          if (!u || u.side !== side || !(u.hp > 0)) continue; // not yours, or dead
          const r = tankRecord(e.id);
          r.t = now; r.pulse = true;
        } else if (e.type === 'destroyed' && e.kind !== 'hq' && e.side === side) {
          for (let j = 0; j < tanks.length; j++) if (tanks[j].id === e.id) { tanks[j].id = null; tanks[j].t = -Infinity; } // the loss marker replaces it
          addSpot('lost', e.x, e.z, now + LOSS_LINGER);
        }
      }

      ns = 0; fr.matrix = matrix; fr.width = width; fr.height = height; fr.ring = ring; fr.keepouts = keepouts; fr.keepCount = keepCount;
      // Sources in priority order, so a merged marker's first member is its most urgent.
      for (let i = 0; i < units.length; i++) {
        const u = units[i];
        if (u.side !== side || !(u.hp > 0)) continue;
        for (let j = 0; j < tanks.length; j++) { const t = tanks[j]; if (t.id === u.id && now - t.t <= HIT_LINGER) { source('hit', u.x, u.z, t.pulse, u.id); break; } }
      }
      for (let i = 0; i < spots.length; i++) { const s = spots[i]; if (s.kind === 'hit' && now <= s.until) source('hit', s.x, s.z, s.pulse, s.key); }
      for (let i = 0; i < spots.length; i++) { const s = spots[i]; if (s.kind === 'hq' && now <= s.until) source('hq', s.x, s.z, s.pulse, s.key); }
      for (let i = 0; i < spots.length; i++) { const s = spots[i]; if (s.kind === 'lost' && now <= s.until) source('lost', s.x, s.z, false, s.key); }
      if (trucks) quiet('truck', units, side, now, trucks, null);
      if (selected) quiet('selected', units, side, now, selected, trucks);
      for (let i = 0; i < spots.length; i++) { const s = spots[i]; if (s.kind === 'selected' && now <= s.until) source('selected', s.x, s.z, false, s.key); }
      for (let i = 0; i < tanks.length; i++) tanks[i].pulse = false; // once per hit
      for (let i = 0; i < spots.length; i++) spots[i].pulse = false;

      // Merge: each source joins the first marker within MERGE_PX, else starts one.
      let nm = 0;
      for (let i = 0; i < ns; i++) {
        const s = sources[i];
        let m = null;
        for (let j = 0; j < nm; j++) {
          const c = markers[j];
          if (Math.hypot(c.x - s.x, c.y - s.y) < MERGE_PX) { m = c; break; }
        }
        if (!m) {
          m = markers[nm++];
          m.kind = s.kind; m.x = s.x; m.y = s.y; m.count = 0; m.sn = 0; m.pulse = false; m.key = s.key; m.sx = 0; m.sz = 0;
        }
        m.count++; // every tank that merged counts, whatever its kind: the lower kind's count is not hidden
        if (s.kind === m.kind) { m.sn++; m.sx += s.wx; m.sz += s.wz; } // a tap glides to the middle of the shown kind
        if (s.pulse) m.pulse = true;
      }
      for (let j = 0; j < nm; j++) { const m = markers[j]; m.wx = m.sx / m.sn; m.wz = m.sz / m.sn; }
      return Math.min(nm, MARKER_MAX); // in priority order already: the first markers are the most urgent
    },
  };
}
