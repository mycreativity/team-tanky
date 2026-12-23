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
// - Enemy tank, with a selection: attack it with the selected tanks that have a gun (hasGun);
//   none left (only Scorpions selected: a Scorpion takes no attack order, it fires by itself): nothing happens. An enemy
//   building the side knows of (in `units` with its structure id and `building`, a disc like a tank: foesOf) is attacked the same way. Own buildings
//   are never in `units`. The enemy's base is one (issue #385): its HQ, with the HQ's halls as `parts`; a tap on any of them (partDisc) is a tap on it.
// - Only Kestrels selected (#397): an enemy counts up to 44 px beside its disc, since their drones go for exactly what is tapped; and a tap on an enemy that
//   went into the fog a moment ago (`lost`, ui/kestrel.js) is neither an attack nor a drive: {lost: that enemy}. A mixed selection keeps the usual reach.
// - Ground, with a selection: the selected tanks drive there, the Scorpion too (a deployed one folds first).
//   Without a selection, or without a ground point (above the horizon), nothing happens.
// - Double tap on the ground (story 15): a second ground tap within doubleTapMs and GROUND_DOUBLE_PX of the first clears the
//   selection ({select: []}). The first tap stays a plain tap (with a selection it has sent the move: waiting for a second
//   tap would delay every move order). A tap on a unit, or a box, starts over.
// - A radar contact (#390, `contact`: the target ui/owl.js finds under the finger), no unit there and a Viper selected: {contact: {ids: the Vipers, ...}}. The other selected units take the
//   tap as a plain drive; the Vipers never do, also one the target is out of reach for: it would leave its ambush. A lost one (`state` 'lost') orders nothing at all.
// - The selection keeps only live tanks of the side tapping (pruned at every tap).

import { hasGun } from '../sim/combat.js';
import { hasDrones, isAmbush } from '../sim/kinds.js';
import { isExtension } from '../sim/structures.js';

const GROUND_DOUBLE_PX = 30; // how far apart the two taps of a ground double tap may be (a quick re-aim elsewhere is a new move, not a deselect)
const DRONE_REACH_PX = 44; // ui/kestrel.js REACH_PX
const gun = (u) => !!u && hasGun(u.kind);

/**
 * The enemy buildings `side` may aim at among those it knows (`list`), each a copy with `building` and `parts`: the building itself and, of an HQ, its halls that
 * stand or rise (issue #385: one base, so a hall is not in it by itself).
 */
export function foesOf(list, side) {
  const out = [];
  for (const b of list) {
    if (b.side === side || b.ruin || isExtension(b.kind)) continue;
    const parts = [b];
    if (b.kind === 'hq') for (const h of list) if (h.side === b.side && !h.ruin && isExtension(h.kind)) parts.push(h);
    out.push({ ...b, building: true, parts });
  }
  return out;
}

/** The disc on screen of building `b` of foesOf for a tap at (x, y): that of the part it lies nearest to. `discOf(part)` -> {x, y, r} | null (behind the camera). */
export function partDisc(b, x, y, discOf) {
  let best = null, bestGap = Infinity;
  for (const p of b.parts) {
    const disc = discOf(p);
    if (!disc) continue;
    const gap = Math.hypot(disc.x - x, disc.y - y) - (disc.r ?? 0);
    if (gap < bestGap) { best = disc; bestGap = gap; }
  }
  return best;
}

/** The circle on the ground round building `b` of foesOf, of a base round all its parts: {x, z, r}, `margin` metres outside the outermost corner (the ring of an attack on it, tank_view.js). */
export function ringOf(b, margin = 1) {
  const c = Math.cos(b.heading), n = Math.sin(b.heading), us = [], vs = []; // the corners of all parts in the building's own frame, so the middle turns with it
  for (const p of b.parts) {
    const dx = p.x - b.x, dz = p.z - b.z, u = dx * c + dz * n, v = dz * c - dx * n, a = p.heading - b.heading, ac = Math.cos(a) / 2, an = Math.sin(a) / 2;
    for (const [l, w] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) { us.push(u + l * p.length * ac - w * p.width * an); vs.push(v + l * p.length * an + w * p.width * ac); }
  }
  const u = (Math.min(...us) + Math.max(...us)) / 2, v = (Math.min(...vs) + Math.max(...vs)) / 2;
  return { x: b.x + u * c - v * n, z: b.z + u * n + v * c, r: Math.max(...us.map((k, i) => Math.hypot(k - u, vs[i] - v))) + margin };
}

/**
 * @param {{hitRadiusPx?: number, doubleTapMs?: number}} [opts]
 */
export function createSelection({ hitRadiusPx = 28, doubleTapMs = 350 } = {}) {
  let selected = [];
  let lastTap = null; // {id, now} of the last tap on an own tank, for the double-tap
  let lastGround = null; // {x, y, now} of the last tap on the ground, for the double tap that deselects

  /** Keeps the selected ids that are live tanks of `side`, in their order. */
  function prune(units, side) {
    const live = new Set(units.filter((u) => u.side === side && u.hp > 0).map((u) => u.id));
    selected = selected.filter((id) => live.has(id));
  }

  /** How far a tap at (x, y) is from unit `u`'s disc on screen: {gap, d}, or null when not hit. */
  function reach(x, y, u, screenOf, px = hitRadiusPx) {
    const p = screenOf(u);
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return null; // behind the camera
    const d = Math.hypot(p.x - x, p.y - y);
    const gap = Math.max(0, d - (p.r > 0 ? p.r : 0));
    return gap <= px ? { gap, d } : null;
  }

  /** The unit among `candidates` the tap at (x, y) hits (see the header), or null. */
  function hit(x, y, candidates, screenOf, side = null, foePx = hitRadiusPx) {
    let best = null, bestGap = Infinity, bestD = Infinity;
    for (const u of candidates) {
      const r = reach(x, y, u, screenOf, u.side === side ? hitRadiusPx : foePx);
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
     * `lost`: enemies just gone into the fog; `contact`: a radar contact under the tap {x, z, state} or null. Returns {lost: enemy} | {contact: {ids, x, z, state}, move?} | {select: ids} | {move: {ids, x, z}} | {attack: {ids, target}} and / or {strike: {ids, target}} (selected Kestrels, issue #263) | null.
     */
    tap({ x, y, units, side, screenOf, visibleIds, ground, now, lost = [], contact = null }) {
      prune(units, side);
      const live = units.filter((u) => u.hp > 0);
      const drones = selected.length > 0 && selected.every((id) => hasDrones(live.find((u) => u.id === id)?.kind));
      let target = hit(x, y, selected.length ? live : live.filter((u) => u.side === side), screenOf, side, drones ? DRONE_REACH_PX : hitRadiusPx);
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
        const ids = selected.filter((id) => gun(live.find((u) => u.id === id)));
        const trucks = selected.filter((id) => hasDrones(live.find((u) => u.id === id)?.kind)); // issue #263: a selected Kestrel strikes it with a drone
        if (!ids.length && !trucks.length) return null;
        return { ...(ids.length && { attack: { ids, target: target.id } }), ...(trucks.length && { strike: { ids: trucks, target: target.id } }) };
      }
      const fled = drones && lost.length ? hit(x, y, lost, screenOf, side, DRONE_REACH_PX) : null;
      if (fled) { lastGround = null; return { lost: fled }; }
      const vipers = contact ? selected.filter((id) => isAmbush(live.find((u) => u.id === id)?.kind)) : [];
      if (vipers.length) {
        lastGround = null;
        const rest = ground && contact.state !== 'lost' ? selected.filter((id) => !vipers.includes(id)) : [];
        return { contact: { ids: vipers, x: contact.x, z: contact.z, state: contact.state }, ...(rest.length && { move: { ids: rest, x: ground.x, z: ground.z } }) };
      }
      const double = lastGround && now - lastGround.now <= doubleTapMs && Math.hypot(x - lastGround.x, y - lastGround.y) <= GROUND_DOUBLE_PX;
      lastGround = double ? null : { x, y, now };
      if (double) { selected = []; return { select: [] }; }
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
