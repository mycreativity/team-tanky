// Which tanks the player has selected, and what a tap means (spec "Touch controls"). Knows
// nothing about the DOM or Three.js: the page passes the tap's position in CSS pixels, the
// units, where each unit is on screen (screenOf) and the ground point under the tap.
//
// Rules:
// - A tap hits the live tank whose projected centre is nearest to it, within hitRadiusPx
//   (a tap close beside a small tank still hits it; of two overlapping tanks the nearer wins).
//   A tank beats the ground. With nothing selected only own tanks count, so an enemy on top
//   of an own tank cannot block selecting it; with a selection enemies count too.
// - Own tank: the second tap on the same tank within doubleTapMs selects every live own tank
//   of its kind in visibleIds (the tanks on screen). Otherwise the tap selects only that tank,
//   or clears the selection when it is the only one selected.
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

  /** The live unit among `candidates` nearest to (x, y) on screen within the hit radius, or null. */
  function hit(x, y, candidates, screenOf) {
    let best = null, bestD = hitRadiusPx;
    for (const u of candidates) {
      const p = screenOf(u);
      if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) continue; // behind the camera
      const d = Math.hypot(p.x - x, p.y - y);
      if (d <= bestD) { best = u; bestD = d; }
    }
    return best;
  }

  return {
    /**
     * A tap at (x, y) CSS px. `units` [{id, side, kind, hp, ...}], `side` the player's side,
     * `screenOf(unit) -> {x, y}` (or null when not on screen), `visibleIds` the ids on
     * screen (array or Set), `ground` {x, z} under the tap or null, `now` in ms.
     * Returns {select: ids} | {move: {ids, x, z}} | {attack: {ids, target}} | null.
     */
    tap({ x, y, units, side, screenOf, visibleIds, ground, now }) {
      prune(units, side);
      const live = units.filter((u) => u.hp > 0);
      const target = hit(x, y, selected.length ? live : live.filter((u) => u.side === side), screenOf);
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

    /** Clears the selection (the sandbox's side switch). */
    clear() {
      selected = [];
      lastTap = null;
    },

    /** Drops selected ids that are no longer live tanks of `side`. */
    prune,
  };
}
