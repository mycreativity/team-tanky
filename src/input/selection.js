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
// - Enemy tank, with a selection: attack it with the selected tanks.
// - Ground, with a selection: the selected tanks drive there. Without a selection, or without
//   a ground point (above the horizon), nothing happens.
// - The selection keeps only live tanks of the side tapping (pruned at every tap and by all()).

/**
 * @param {{hitRadiusPx?: number, doubleTapMs?: number}} [opts]
 */
export function createSelection({ hitRadiusPx = 28, doubleTapMs = 350 } = {}) {
  let selected = [];
  let lastTap = null; // {id, now} of the last tap on an own tank, for the double-tap

  /** Keeps the selected ids that are live tanks of `side`, in their order. */
  function prune(units, side) {
    const live = new Set(units.filter((u) => u.side === side && u.hp > 0).map((u) => u.id));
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
     * screen (array or Set), `ground` {x, z} under the tap or null, `now` in ms.
     * Returns {select: ids} | {move: {ids, x, z}} | {attack: {ids, target}} | null.
     */
    tap({ x, y, units, side, screenOf, visibleIds, ground, now }) {
      prune(units, side);
      const live = units.filter((u) => u.hp > 0);
      let target = hit(x, y, selected.length ? live : live.filter((u) => u.side === side), screenOf);
      if (lastTap && now - lastTap.now <= doubleTapMs && target?.id !== lastTap.id) {
        const first = live.find((u) => u.id === lastTap.id && u.side === side);
        if (first && reach(x, y, first, screenOf)) target = first; // the second tap of a double-tap
      }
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
      if (target) return { attack: { ids: selected.slice(), target: target.id } };
      if (!selected.length || !ground) return null;
      return { move: { ids: selected.slice(), x: ground.x, z: ground.z } };
    },

    /**
     * Box select: every live tank of `side` whose screen centre lies in the rectangle between
     * (x0, y0) and (x1, y1), corners in any order. Returns {select: ids}, or null (and the
     * selection stays) when the box holds none.
     */
    box({ x0, y0, x1, y1, units, side, screenOf }) {
      const [l, r, t, b] = [Math.min(x0, x1), Math.max(x0, x1), Math.min(y0, y1), Math.max(y0, y1)];
      const ids = units.filter((u) => {
        if (u.side !== side || !(u.hp > 0)) return false;
        const p = screenOf(u);
        return p && p.x >= l && p.x <= r && p.y >= t && p.y <= b;
      }).map((u) => u.id);
      if (!ids.length) return null;
      selected = ids;
      lastTap = null;
      return { select: ids.slice() };
    },

    /** Selects every live tank of `side` ([All]); returns their ids. */
    all(units, side) {
      selected = units.filter((u) => u.side === side && u.hp > 0).map((u) => u.id);
      lastTap = null;
      return selected.slice();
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
      lastTap = null;
    },

    /** Drops selected ids that are no longer live tanks of `side`. */
    prune,
  };
}
