// The online page's interpolation buffer: the server sends a snapshot of every live tank about
// 15 times a second (src/net/protocol.js 'snap'), and the page draws the tanks as they were a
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
// Sampling at render time `rt`:
//   - between two snapshots a and b (a.t <= rt < b.t): positions, hp, mud and a Scorpion's unfold linearly, heading
//     and turret along the shortest angle (across +-pi). A tank only in b is drawn as in b; a
//     tank only in a (destroyed) is held as in a until b's time, then gone.
//   - two snapshots more than `gap` apart in match time (the server or the tab stalled) are not
//     interpolated between: the picture jumps to the newer one.
//   - past the newest snapshot: extrapolated along the last two snapshots' motion for at most
//     `maxExtrapolate` (0.25 s), then held where that leaves it.
//   - before the oldest snapshot: the oldest is held.
// deploy (the Scorpion's 0..3 state) comes from the newer snapshot; unfold (0..1) is interpolated like hp.
// Every unit also gets `speed` (m/s along its heading, signed, from the bracketing snapshots;
// 0 once held) and prev* equal to its current pose, so tank_view.js update(units, 1) draws it.

export const INTERP_DELAY = 0.1; // seconds the picture runs behind the newest snapshot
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
  delay = INTERP_DELAY, maxExtrapolate = MAX_EXTRAPOLATE, gap = SNAP_GAP, keep = 40, window = 45,
} = {}) {
  let snaps = []; // {t, arrival, tanks: Map(id -> tank)}, oldest first
  let offsets = []; // arrival - t of the last `window` snapshots
  let lastRender = -Infinity;

  function reset() {
    snaps = [];
    offsets = [];
    lastRender = -Infinity;
  }

  function renderTime(now) {
    if (!snaps.length) return null;
    let offset = Infinity;
    for (const o of offsets) if (o < offset) offset = o;
    const rt = Math.max(now - offset - delay, lastRender);
    lastRender = rt;
    return rt;
  }

  /** A unit between tank a (or null) and tank b at fraction f of dt seconds. */
  function between(a, b, f, dt) {
    if (!a) return unit(b, b.x, b.z, b.heading, b.turret, b.hp, b.mud, 0);
    const tow = b.tow && a.tow && a.tow.id === b.tow.id ? b.tow : null; // the same load in both: interpolate its pose
    const x = lerp(a.x, b.x, f), z = lerp(a.z, b.z, f), heading = lerpAngle(a.heading, b.heading, f);
    const speed = dt > 0 ? ((b.x - a.x) * Math.cos(heading) + (b.z - a.z) * Math.sin(heading)) / dt : 0;
    const u = unit(b, x, z, heading, lerpAngle(a.turret, b.turret, f), lerp(a.hp, b.hp, Math.min(f, 1)), lerp(a.mud, b.mud, Math.min(f, 1)), speed,
      Math.min(1, Math.max(0, lerp(a.unfold ?? 0, b.unfold ?? 0, Math.min(f, 1))))); // the Scorpion's legs and pod (story 01)
    if (tow) {
      const tx = lerp(a.tow.x, tow.x, f), tz = lerp(a.tow.z, tow.z, f), th = lerpAngle(a.tow.heading, tow.heading, f);
      u.tow = { ...tow, x: tx, z: tz, heading: th, turret: lerpAngle(a.tow.turret ?? a.tow.heading, tow.turret ?? tow.heading, f), lift: lerp(a.tow.lift ?? 1, tow.lift ?? 1, f), prevX: tx, prevZ: tz, prevHeading: th };
    }
    return u;
  }

  function sample(now) {
    const rt = renderTime(now);
    if (rt === null) return [];
    const n = snaps.length;
    const newest = snaps[n - 1];
    if (rt >= newest.t) { // past the newest: extrapolate a little, then hold
      const prev = n > 1 ? snaps[n - 2] : null;
      const dt = prev ? newest.t - prev.t : 0;
      const ahead = rt - newest.t;
      if (!prev || dt <= 0 || dt > gap) return list(newest, null, 0, 0);
      const held = ahead > maxExtrapolate;
      return list(newest, prev, 1 + Math.min(ahead, maxExtrapolate) / dt, dt, held);
    }
    if (rt <= snaps[0].t) return list(snaps[0], null, 0, 0);
    let i = n - 2;
    while (i > 0 && snaps[i].t > rt) i--;
    const a = snaps[i], b = snaps[i + 1];
    const dt = b.t - a.t;
    if (dt > gap) return list(b, null, 0, 0); // a stall: jump to the newer one
    // Interpolating from a towards b: express it as b's tanks with `a` as the start.
    const f = (rt - a.t) / dt;
    const out = [];
    for (const tb of b.tanks.values()) out.push(between(a.tanks.get(tb.id) ?? null, tb, f, dt));
    for (const ta of a.tanks.values()) if (!b.tanks.has(ta.id)) out.push(between(null, ta, 0, 0)); // until b's time
    return out;
  }

  /**
   * The units of snapshot `s`; with `from` (an earlier snapshot), from `from` through `s` by
   * fraction f (> 1 extrapolates). `held`: the motion has stopped, speed 0.
   */
  function list(s, from, f, dt, held = false) {
    const out = [];
    for (const t of s.tanks.values()) {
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
      snaps.push({ t: snap.t, arrival, tanks: new Map(snap.tanks.map((t) => [t.id, t])) });
      if (snaps.length > keep) snaps.shift();
      offsets.push(arrival - snap.t);
      if (offsets.length > window) offsets.shift();
      return true;
    },
    sample,
    renderTime,
    reset,
    get size() { return snaps.length; },
    get newest() { return snaps.length ? snaps[snaps.length - 1] : null; },
  };
}

function unit(t, x, z, heading, turret, hp, mud, speed, unfold = t.unfold ?? 0) {
  return {
    id: t.id, side: t.side, kind: t.kind, serial: t.serial ?? 0, deploy: t.deploy ?? 0, unfold, x, z, heading, turret, hp, mud, speed,
    tow: t.tow ? { ...t.tow, prevX: t.tow.x, prevZ: t.tow.z, prevHeading: t.tow.heading } : null, auto: t.auto ?? false, repair: t.repair ?? null, exit: t.exit ?? null, // from the newer snapshot, not interpolated
    prevX: x, prevZ: z, prevHeading: heading, prevTurret: turret,
  };
}
