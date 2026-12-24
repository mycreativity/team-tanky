// The online page's interpolation buffer: the server sends a snapshot of every live tank about
// 30 times a second (src/net/protocol.js 'snap'), and the page draws the tanks as they were a
// little in the past (`delay`, 100 ms), between the two snapshots around that moment, so they
// move smoothly whatever the network does. Pure: no DOM, no Three.js, times in seconds.
//
// The render clock: each snapshot carries its match time `t`; its arrival time minus `t` is how
// far the page's clock runs ahead of the match. The smallest such offset over the last
// `window` snapshots is the one with the least network delay, and render time is
// now - offset - delay. Using the smallest one means a late snapshot never holds the picture
// back, and a burst of snapshots that queued up while the tab was in the background puts the
// render time at the newest of them at once (no replay of what was missed). Render time never
// goes backwards (it waits instead) until the next reset.
//
// The delay follows the line with `adapt` (issue #398, the game's; without it `delay` stays as given). What a line needs is the time
// between two snapshots plus how late the late ones are: so at every arrival it moves towards the interval + the lateness that LATE_SHARE of
// the last `window` snapshots stay under + a margin, within DELAY_MIN..DELAY_MAX. Longer quickly, shorter slowly, both too little at a time to
// see (the picture runs at most 15% slower or 3% faster meanwhile). A longer DELAY_MAX makes a bad line smoother and its taps slower: with
// 0.25 a tap took 446 ms instead of 307 on a simulated line with 60 ms of jitter and 2% loss. It hangs on the arrivals only, so two buffers fed the same agree.
//
// Sampling at render time `rt`:
//   - between two snapshots a and b (a.t <= rt < b.t): positions, hp, mud and a Scorpion's unfold linearly, heading
//     and turret along the shortest angle (across +-pi). A tank only in b is drawn as in b; a
//     tank only in a (destroyed) is held as in a until b's time, then gone.
//   - two snapshots more than `gap` apart in match time (the server or the tab stalled) are not
//     interpolated between: the picture jumps to the newer one.
//   - past the newest snapshot: extrapolated along the last two snapshots' motion for at most
//     `maxExtrapolate` (0.25 s), then held where that leaves it.
//   - before the oldest snapshot: the oldest is held.
// deploy (the Scorpion's and the Mantis's 0..3 state) comes from the newer snapshot; unfold (0..1) is interpolated like hp.
// Every unit also gets `speed` (m/s along its heading, signed, from the bracketing snapshots;
// 0 once held) and prev* equal to its current pose, so tank_view.js update(units, 1) draws it.

import { tubesOf } from '../sim/rules.js';
import { hasTubes } from '../sim/kinds.js';

export const INTERP_DELAY = 0.1; // seconds the picture runs behind the newest snapshot
export const DELAY_MIN = 0.05, DELAY_MAX = INTERP_DELAY; // seconds, with `adapt`: never slower to answer than without
const LATE_SHARE = 0.9, MARGIN = 0.01, SLOWER = 0.15, FASTER = 0.03; // the last two: seconds of delay per second
export const MAX_EXTRAPOLATE = 0.25; // seconds beyond the newest snapshot at most
export const SNAP_GAP = 0.5; // seconds of match time between two snapshots that count as a gap

const TWO_PI = Math.PI * 2;

/** `a` wrapped into (-pi, pi]. */
export function wrapAngle(a) {
  let r = a % TWO_PI;
  if (r <= -Math.PI) r += TWO_PI;
  else if (r > Math.PI) r -= TWO_PI;
  return r;
}

/** From angle a towards b along the shorter way round, by fraction f (may be > 1). */
export function lerpAngle(a, b, f) {
  return wrapAngle(a + wrapAngle(b - a) * f);
}

const lerp = (a, b, f) => a + (b - a) * f;

/**
 * @param {{delay?: number, maxExtrapolate?: number, gap?: number, keep?: number, window?: number}} [opts]
 * @returns {{push(snap, arrival): boolean, sample(now): object[], renderTime(now): number|null,
 *   reset(): void, readonly size: number, readonly newest: object|null}}
 *   `snap` {t, tanks: [{id, side, kind, x, z, heading, turret, hp, mud}]} (decodeSnap's tanks)
 */
export function createSnapshotBuffer({
  delay = INTERP_DELAY, maxExtrapolate = MAX_EXTRAPOLATE, gap = SNAP_GAP, keep = 80, window = 90, pooled = true, adapt = false,
} = {}) {
  let snaps = []; // {t, arrival, tanks: Map(id -> tank), list: the same tanks as an array}, oldest first
  let offsets = []; // arrival - t of the last `window` snapshots
  const late = new Float64Array(window); // adapt()'s own, reused
  const last = new Float64Array(1).fill(-Infinity); // the last render time; in an array so that writing it boxes no number (a closure variable would)
  // Issue #118: sample() allocates nothing in steady state. Its result array and the unit objects in it are reused from
  // frame to frame (a unit by tank id, dropped from the pool when the tank is gone): read them within the frame, copy
  // what is needed later (online_view.js keeps a wreck's turret as a number for this reason). `pooled: false` makes a new
  // array and new objects every call, the old behaviour (the tests compare the two).
  const pool = new Map(); // id -> {u, gen}
  const out = [];
  let gen = 0;
  /** The unit object to fill for tank `id` this sample: its pooled one, or null (a new object) when not pooled. */
  function slot(id) {
    if (!pooled) return null;
    let e = pool.get(id);
    if (!e) { e = { u: blankUnit(), gen }; pool.set(id, e); }
    e.gen = gen;
    return e.u;
  }
  function begin() {
    gen++;
    if (pooled) out.length = 0;
    return pooled ? out : [];
  }
  function finish(list) {
    if (pooled && pool.size > list.length) for (const [id, e] of pool) if (e.gen !== gen) pool.delete(id);
    return list;
  }

  function reset() {
    pool.clear();
    snaps = [];
    offsets = [];
    last[0] = -Infinity;
  }

  /** Moves the delay after the arrival of a snapshot `dt` seconds of match time after the one before. */
  function follow(dt) {
    const n = offsets.length;
    if (dt <= 0 || dt > gap || n < 15) return; // too little known of this line yet
    let min = Infinity;
    for (const o of offsets) if (o < min) min = o;
    for (let i = 0; i < n; i++) late[i] = offsets[i] - min;
    const sorted = late.subarray(0, n).sort();
    const want = Math.min(DELAY_MAX, Math.max(DELAY_MIN, dt + sorted[Math.floor((n - 1) * LATE_SHARE)] + MARGIN));
    delay = want > delay ? Math.min(want, delay + SLOWER * dt) : Math.max(want, delay - FASTER * dt);
  }

  function renderTime(now) {
    if (!snaps.length) return null;
    let offset = Infinity;
    for (const o of offsets) if (o < offset) offset = o;
    const rt = Math.max(now - offset - delay, last[0]);
    last[0] = rt;
    return rt;
  }

  /** A unit between tank a (or null) and tank b at fraction f of dt seconds. */
  function between(a, b, f, dt) {
    const u = slot(b.id) ?? blankUnit();
    if (!a) return setUnit(u, b, b.x, b.z, b.heading, b.turret, b.hp, b.mud, 0, b.unfold ?? 0);
    // Written straight into the unit (no call with a dozen numbers: those get boxed, a heap number each, when the call is not inlined).
    const g = Math.min(f, 1);
    const heading = lerpAngle(a.heading, b.heading, f);
    u.x = a.x + (b.x - a.x) * f; u.z = a.z + (b.z - a.z) * f; u.heading = heading;
    u.turret = lerpAngle(a.turret, b.turret, f);
    u.roofTurret = b.roofTurret === undefined ? u.turret : lerpAngle(a.roofTurret ?? a.turret, b.roofTurret, f); // a Bear's second gun (#433)
    u.hp = a.hp + (b.hp - a.hp) * g; u.mud = a.mud + (b.mud - a.mud) * g;
    u.speed = dt > 0 ? ((b.x - a.x) * Math.cos(heading) + (b.z - a.z) * Math.sin(heading)) / dt : 0;
    const au = a.unfold ?? 0;
    u.unfold = Math.min(1, Math.max(0, au + ((b.unfold ?? 0) - au) * g)); // the Scorpion's legs and pod (story 01)
    u.prevX = u.x; u.prevZ = u.z; u.prevHeading = heading; u.prevTurret = u.turret;
    setStatic(u, b);
    return u;
  }

  function sample(now) {
    return finish(sampleInto(begin(), now));
  }

  function sampleInto(out, now) {
    const rt = renderTime(now);
    if (rt === null) return out;
    const n = snaps.length;
    const newest = snaps[n - 1];
    if (rt >= newest.t) { // past the newest: extrapolate a little, then hold
      const prev = n > 1 ? snaps[n - 2] : null;
      const dt = prev ? newest.t - prev.t : 0;
      const ahead = rt - newest.t;
      if (!prev || dt <= 0 || dt > gap) return list(out, newest, null, 0, 0);
      const held = ahead > maxExtrapolate;
      return list(out, newest, prev, 1 + Math.min(ahead, maxExtrapolate) / dt, dt, held);
    }
    if (rt <= snaps[0].t) return list(out, snaps[0], null, 0, 0);
    let i = n - 2;
    while (i > 0 && snaps[i].t > rt) i--;
    const a = snaps[i], b = snaps[i + 1];
    const dt = b.t - a.t;
    if (dt > gap) return list(out, b, null, 0, 0); // a stall: jump to the newer one
    // Interpolating from a towards b: express it as b's tanks with `a` as the start.
    const f = (rt - a.t) / dt;
    for (let i = 0; i < b.list.length; i++) { const tb = b.list[i]; out.push(between(a.tanks.get(tb.id) ?? null, tb, f, dt)); }
    for (let i = 0; i < a.list.length; i++) { const ta = a.list[i]; if (!b.tanks.has(ta.id)) out.push(between(null, ta, 0, 0)); } // until b's time
    return out;
  }

  /**
   * The units of snapshot `s`; with `from` (an earlier snapshot), from `from` through `s` by
   * fraction f (> 1 extrapolates). `held`: the motion has stopped, speed 0.
   */
  function list(out, s, from, f, dt, held = false) {
    for (let i = 0; i < s.list.length; i++) {
      const t = s.list[i];
      if (!from) { out.push(between(null, t, 0, 0)); continue; }
      const u = between(from.tanks.get(t.id) ?? null, t, f, dt);
      if (held) u.speed = 0;
      out.push(u);
    }
    return out;
  }

  return {
    /**
     * Adds snapshot `snap` that arrived at `arrival` seconds. One that is not newer than the
     * newest is dropped (false), except one far older (more than `gap`), which is a new match:
     * the buffer starts again from it.
     */
    push(snap, arrival) {
      if (!snap || !Number.isFinite(snap.t) || !Number.isFinite(arrival)) return false;
      const newest = snaps[snaps.length - 1];
      if (newest && snap.t <= newest.t) {
        if (snap.t >= newest.t - gap) return false;
        reset();
      }
      const byId = new Map(snap.tanks.map((t) => [t.id, t]));
      snaps.push({ t: snap.t, arrival, tanks: byId, list: Array.from(byId.values()) }); // `list`: the same tanks in the same order, for a loop that allocates no iterator
      if (snaps.length > keep) snaps.shift();
      offsets.push(arrival - snap.t);
      if (offsets.length > window) offsets.shift();
      if (adapt && newest) follow(snap.t - newest.t);
      return true;
    },
    sample,
    renderTime,
    reset,
    get delay() { return delay; },
    get size() { return snaps.length; },
    get newest() { return snaps.length ? snaps[snaps.length - 1] : null; },
  };
}

/** A unit with every field in place, the numbers as fractions so V8 gives them double slots it rewrites in place (a Smi slot would box a new number at the first fraction). */
function blankUnit() {
  return {
    id: 0, side: 0, kind: '', serial: 0, rank: 0, deploy: 0, aboard: 0, beam: null, heat: 0.5, hot: false, unfold: 0.5, x: 0.5, z: 0.5, heading: 0.5, turret: 0.5, roofTurret: 0.5, hp: 0.5, mud: 0.5, speed: 0.5,
    exit: null, prevX: 0.5, prevZ: 0.5, prevHeading: 0.5, prevTurret: 0.5,
  };
}

/** The fields that come from the newer snapshot, not interpolated. */
function setStatic(u, t) {
  u.id = t.id; u.side = t.side; u.kind = t.kind; u.serial = t.serial ?? 0; u.rank = t.rank ?? 0; u.deploy = t.deploy ?? 0; u.aboard = t.aboard ?? (hasTubes(t.kind) ? tubesOf(t) : 0); // a Kestrel's drones in its rack (#263), a Fox's rockets (#429: loaded when not known)
  u.beam = t.beam ?? null; u.heat = t.heat ?? 0; u.hot = t.hot === true; // a Gecko's beam and heat (#349)
  u.exit = t.exit ?? null;
}

/** Every field of `u` from tank `t` held as it is (a tank only in one snapshot). */
function setUnit(u, t, x, z, heading, turret, hp, mud, speed, unfold) {
  u.unfold = unfold; u.x = x; u.z = z; u.heading = heading; u.turret = turret; u.hp = hp; u.mud = mud; u.speed = speed;
  u.prevX = x; u.prevZ = z; u.prevHeading = heading; u.prevTurret = turret;
  u.roofTurret = t.roofTurret ?? turret;
  setStatic(u, t);
  return u;
}
