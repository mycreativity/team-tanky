// Which tanks the player has selected, and what a tap means (spec "Touch controls"). Knows
// nothing about the DOM or Three.js: the page passes the tap's position in CSS pixels, the
// units, where each unit is on screen (screenOf) and the ground point under the tap.
//
// Rules:
// - A tank is a disc on screen: screenOf(unit) gives its projected centre {x, y} and radius r
//   in px (half a hull length; 0 when left out). A tap hits a live tank when its distance to
//   that disc, max(0, d - r), is at most hitRadiusPx: a tap on a big tank's rear deck close in
//   hits it, and a tap close beside a small one at overview still does. Of several hit, the
//   one with the smallest distance to its disc wins, and at equal distance (inside two
//   overlapping discs) the one whose centre is nearer the tap. A tank beats the ground. With
//   nothing selected only own tanks count, so an enemy on top of an own tank cannot block
//   selecting it; with a selection enemies count too.
// - Own tank: the second tap on the same tank within doubleTapMs selects every live own tank
//   of its kind in visibleIds (the tanks on screen); while such a second tap is possible, the
//   tank of the first tap wins when it is hit at all (an enemy overlapping it cannot turn the
//   double-tap into an attack). Otherwise the tap selects only that tank, or clears the
//   selection when it is the only one selected.
// - Enemy tank, with a selection: attack it with the selected tanks that have a gun (hasGun), and make it the manual target
//   ({fire: {ids, target}}) of the selected Scorpions that are deploying or deployed (issue #160: `aimer`);
//   none left (only salvage tanks or packed Scorpions selected): nothing happens. An enemy HQ (a pseudo-unit
//   {id: -1 - side, kind: 'hq'}, a disc like a tank) is attacked the same way. The own HQ is
//   never a candidate: a tap on it falls through to the ground (move). HQs are never selected.
// - Wreck (wrecks + wreckScreenOf, discs like tanks), only when no unit is hit and the selection
//   holds an own salvage tank: {salvage: {ids: the selected salvage tanks, wreck}}. Otherwise a
//   wreck is just ground.
// - Ground, with a selection: the selected tanks drive there, except a deploying or deployed Scorpion: the point becomes its
//   manual target ({fire: {ids, x, z}}; issue #160). A packed or folding one drives, as every other unit. Without a selection, or without
//   a ground point (above the horizon), nothing happens.
// - Double tap on the ground (story 15): a second ground tap within doubleTapMs and GROUND_DOUBLE_PX of the first clears the
//   selection ({select: []}). The first tap stays a plain tap (with a selection it has sent the move: waiting for a second
//   tap would delay every move order). A tap on a unit or a wreck, or a box, starts over.
// - The selection keeps only live tanks of the side tapping (pruned at every tap).

import { hasGun } from '../sim/combat.js';
import { isManual } from '../sim/kinds.js';

const GROUND_DOUBLE_PX = 30; // how far apart the two taps of a ground double tap may be (a quick re-aim elsewhere is a new move, not a deselect)
const gun = (u) => !!u && u.kind !== 'hq' && hasGun(u.kind);
const aimer = (u) => !!u && isManual(u.kind) && (u.deploy === 1 || u.deploy === 2); // a Scorpion that takes a tap as its target

/**
 * @param {{hitRadiusPx?: number, doubleTapMs?: number}} [opts]
 */
export function createSelection({ hitRadiusPx = 28, doubleTapMs = 350 } = {}) {
  let selected = [];
  let lastTap = null; // {id, now} of the last tap on an own tank, for the double-tap
  let lastGround = null; // {x, y, now} of the last tap on the ground, for the double tap that deselects

  /** Keeps the selected ids that are live tanks of `side`, in their order. */
  function prune(units, side) {
    const live = new Set(units.filter((u) => u.side === side && u.kind !== 'hq' && u.hp > 0).map((u) => u.id));
    selected = selected.filter((id) => live.has(id));
  }

  /** How far a tap at (x, y) is from unit `u`'s disc on screen: {gap, d}, or null when not hit. */
  function reach(x, y, u, screenOf) {
    const p = screenOf(u);
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return null; // behind the camera
    const d = Math.hypot(p.x - x, p.y - y);
    const gap = Math.max(0, d - (p.r > 0 ? p.r : 0));
    return gap <= hitRadiusPx ? { gap, d } : null;
  }

  /** The unit among `candidates` the tap at (x, y) hits (see the header), or null. */
  function hit(x, y, candidates, screenOf) {
    let best = null, bestGap = Infinity, bestD = Infinity;
    for (const u of candidates) {
      const r = reach(x, y, u, screenOf);
      if (r && (r.gap < bestGap || (r.gap === bestGap && r.d < bestD))) { best = u; bestGap = r.gap; bestD = r.d; }
    }
    return best;
  }

  return {
    /**
     * A tap at (x, y) CSS px. `units` [{id, side, kind, hp, ...}], `side` the player's side,
     * `screenOf(unit) -> {x, y, r?}` (r: the tank's radius on screen in px; null when behind
     * the camera), `visibleIds` the ids on
     * screen (array or Set), `ground` {x, z} under the tap or null, `now` in ms, `wrecks` the
     * wrecks [{id, ...}] with `wreckScreenOf(wreck)` as screenOf.
     * Returns {select: ids} | {move?: {ids, x, z}, fire?: {ids, x, z}} | {attack?: {ids, target}, fire?: {ids, target}} |
     * {salvage: {ids, wreck}} | null (fire: the Scorpions that take the tap as their target, issue #160).
     */
    tap({ x, y, units, side, screenOf, visibleIds, ground, now, wrecks = [], wreckScreenOf = null }) {
      prune(units, side);
      const live = units.filter((u) => u.hp > 0 && !(u.kind === 'hq' && u.side === side));
      let target = hit(x, y, selected.length ? live : live.filter((u) => u.side === side), screenOf);
      if (lastTap && now - lastTap.now <= doubleTapMs && target?.id !== lastTap.id) {
        const first = live.find((u) => u.id === lastTap.id && u.side === side);
        if (first && reach(x, y, first, screenOf)) target = first; // the second tap of a double-tap
      }
      if (target) lastGround = null;
      if (target && target.side === side) {
        const double = lastTap && lastTap.id === target.id && now - lastTap.now <= doubleTapMs;
        if (double) {
          const onScreen = visibleIds instanceof Set ? visibleIds : new Set(visibleIds ?? []);
          selected = live.filter((u) => u.side === side && u.kind === target.kind && (onScreen.has(u.id) || u.id === target.id)).map((u) => u.id);
          lastTap = null; // a third tap is a single tap again
        } else {
          selected = selected.length === 1 && selected[0] === target.id ? [] : [target.id];
          lastTap = { id: target.id, now };
        }
        return { select: selected.slice() };
      }
      lastTap = null;
      if (target) {
        const ids = selected.filter((id) => gun(live.find((u) => u.id === id))), aim = selected.filter((id) => aimer(live.find((u) => u.id === id)));
        return ids.length || aim.length ? { ...(ids.length && { attack: { ids, target: target.id } }), ...(aim.length && { fire: { ids: aim, target: target.id } }) } : null;
      }
      if (selected.length && wreckScreenOf && wrecks.length) {
        const w = hit(x, y, wrecks, wreckScreenOf);
        const ids = w ? selected.filter((id) => live.find((u) => u.id === id)?.kind === 'salvage') : [];
        if (ids.length) { lastGround = null; return { salvage: { ids, wreck: w.id } }; }
      }
      const double = lastGround && now - lastGround.now <= doubleTapMs && Math.hypot(x - lastGround.x, y - lastGround.y) <= GROUND_DOUBLE_PX;
      lastGround = double ? null : { x, y, now };
      if (double) { selected = []; return { select: [] }; }
      if (!selected.length || !ground) return null;
      const aim = selected.filter((id) => aimer(live.find((u) => u.id === id))), drive = selected.filter((id) => !aim.includes(id));
      return { ...(drive.length && { move: { ids: drive, x: ground.x, z: ground.z } }), ...(aim.length && { fire: { ids: aim, x: ground.x, z: ground.z } }) };
    },

    /**
     * Box select: every live tank of `side` whose screen centre lies in the rectangle between
     * (x0, y0) and (x1, y1), corners in any order. Returns {select: ids}, or null (and the
     * selection stays) when the box holds none.
     */
    box({ x0, y0, x1, y1, units, side, screenOf }) {
      const [l, r, t, b] = [Math.min(x0, x1), Math.max(x0, x1), Math.min(y0, y1), Math.max(y0, y1)];
      const ids = units.filter((u) => {
        if (u.side !== side || u.kind === 'hq' || !(u.hp > 0)) return false;
        const p = screenOf(u);
        return p && p.x >= l && p.x <= r && p.y >= t && p.y <= b;
      }).map((u) => u.id);
      if (!ids.length) return null;
      selected = ids;
      lastTap = null; lastGround = null;
      return { select: ids.slice() };
    },


    /** The selected ids. */
    ids() {
      return selected.slice();
    },

    /** How many are selected, and the id at index `i` (nothing allocated: asked every frame). */
    count() { return selected.length; },
    idAt(i) { return selected[i]; },

    /** Whether tank `id` is selected (nothing allocated: asked per tank every frame). */
    has(id) {
      return selected.includes(id);
    },

    /** Clears the selection (the sandbox's side switch). */
    clear() {
      selected = [];
      lastTap = null; lastGround = null;
    },

    /** Sets the selection to `ids` (the sandbox's debug hook, for screenshots). */
    set(ids) {
      selected = [...ids];
      lastTap = null; lastGround = null;
    },

    /** Drops selected ids that are no longer live tanks of `side`. */
    prune,
  };
}
