// Fog of war, the picture side (t37): an enemy tank fades in over FADE_S when it is first seen instead of
// popping in. Pure (no Three.js): main.js and online_game.js hand the result to tank_view.
//
// update(units, own, dt, visible?, events?) -> the units to draw, a reused array. A unit of the player's own
// side (or any when `own` is null: spectator, or after the result) is passed through at once. An
// enemy unit that is `visible(u)` (default: every one given: the server only sends what is seen)
// fades in; one that is not is left out at once: the fog memory draws it frozen where it was last seen
// (story 14, sim/fog_memory.js; it replaced the old fade-out). Once known an enemy keeps alpha 1, so it pops
// back from its remembered copy; a unit in a 'destroyed' event of `events` is forgotten. alphaOf(id) is its
// alpha 0..1 (1 for anything unknown). reset() on a new match.

export const FADE_S = 0.3;

export function createUnitFade() {
  const alpha = new Map(); // enemy id -> alpha
  const seen = new Set();
  const out = [];
  return {
    update(units, own, dt, visible = null, events = null) {
      out.length = 0;
      if (events) for (const e of events) if (e.type === 'destroyed') alpha.delete(e.id);
      seen.clear();
      const step = dt / FADE_S;
      for (const u of units) {
        if (own === null || u.side === own) { out.push(u); continue; }
        if (visible && !visible(u)) continue; // in the fog: the fog memory has it
        seen.add(u.id);
        alpha.set(u.id, Math.min(1, (alpha.get(u.id) ?? (dt > 0 ? 0 : 1)) + step)); // new ones start at 0 (at 1 on a frame with no time: a still page shows them)
        out.push(u);
      }
      for (const [id, a] of alpha) if (a < 1 && !seen.has(id)) alpha.set(id, 1); // gone into the fog mid-fade: its remembered copy shows whole
      return out;
    },
    alphaOf(id) { return alpha.get(id) ?? 1; },
    /** True while any enemy is fading in (the page must keep drawing). */
    get fading() { for (const a of alpha.values()) if (a > 0 && a < 1) return true; return false; },
    reset() { alpha.clear(); },
  };
}
