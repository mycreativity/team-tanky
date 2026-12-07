// Fog of war, the picture side (t37): enemy tanks fade in and out over FADE_S instead of popping
// when they cross the edge of vision. Pure (no Three.js): main.js hands the result to tank_view.
//
// update(units, own, dt, visible?, events?) -> the units to draw, a reused array. A unit of the player's own
// side (or any when `own` is null: spectator, or after the result) is passed through at once. An
// enemy unit that is `visible(u)` (default: every one given: the server only sends what is seen)
// fades in; one that is not, or that is no longer in `units`, is kept as a ghost until it has
// faded out; a unit in a 'destroyed' event of `events` is dropped at once (it explodes in place). alphaOf(id) is its alpha 0..1 (1 for anything unknown). reset() on a new match.

export const FADE_S = 0.3;

export function createUnitFade() {
  const alpha = new Map(); // enemy id -> alpha
  const last = new Map(); // enemy id -> the last unit seen
  const seen = new Set();
  const out = [];
  return {
    update(units, own, dt, visible = null, events = null) {
      out.length = 0;
      if (events) for (const e of events) if (e.type === 'destroyed') { alpha.delete(e.id); last.delete(e.id); } // it dies where it stands: no fade-out
      seen.clear();
      const step = dt / FADE_S;
      for (const u of units) {
        if (own === null || u.side === own) { out.push(u); continue; }
        if (visible && !visible(u)) continue; // not shown; the ghost pass below fades it out
        seen.add(u.id);
        last.set(u.id, u);
        alpha.set(u.id, Math.min(1, (alpha.get(u.id) ?? (dt > 0 ? 0 : 1)) + step)); // new ones start at 0 (at 1 on a frame with no time: a still page shows them)
        out.push(u);
      }
      for (const [id, a] of alpha) {
        if (seen.has(id)) continue;
        const b = a - step;
        if (b <= 0) { alpha.delete(id); last.delete(id); continue; }
        alpha.set(id, b);
        out.push(last.get(id));
      }
      return out;
    },
    alphaOf(id) { return alpha.get(id) ?? 1; },
    /** True while any enemy is fading (the page must keep drawing). */
    get fading() { for (const a of alpha.values()) if (a > 0 && a < 1) return true; return false; },
    reset() { alpha.clear(); last.clear(); },
  };
}
