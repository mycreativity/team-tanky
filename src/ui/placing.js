// Placing a building (#235; the HQ extensions too since #400): the model and the touch of it, with no DOM and no Three.js (tests/placing.test.js).
//
// The outline exists from the moment a tile is tapped (start, at the place outlineStart gives), on whole 2 m squares (structures.js
// footprint), with canPlace's answer ({ok, reason, cells}). It moves by aim() (a ground point: a tap, a drag), turns by turn(), and is
// kept on the screen (keepInView). One flow for the sandbox and the online page: each holds one createPlacing and gives
// it `check(kind, x, z, dir, connect)` (canPlace on the match, or on the page's copy of the grid).
//
// A hall's outline starts against the HQ, where it was always built, and holds that place until the player has seen or moved it: with the
// map somewhere else [Build] at once still puts it there. Every other outline comes into view by itself.
//
// Cost: the cheap check (connect: false, 0.03 to 0.2 ms) runs when the squares under the outline change, never per
// frame; the full check (the 'cut' test, 2 to 5 ms) runs once when the outline has rested SETTLE_S, and for [Build]. A frame
// in which nothing moves does no work and makes no garbage (tick, keepInView).
//
// The grab: a finger carries the outline by the point it was grabbed at, as a mouse does, at every size, and it does not move
// until the finger does (#363: a small one used to jump up above the fingertip).
//
// The buttons do not stand here but in a bar at the bottom right (design J08b, ui/build_mode.js); beside the outline stands only the reason
// it is refused for (chipAt).

import { sampleHeight } from '../world/level.js';
import { SQUARE, STRUCTURES, extensionPlace, extensionSpot, footprint, frontDir, hqOf, isExtension } from '../sim/structures.js';
import { baseOf } from '../sim/match.js';
import { RULES } from '../sim/rules.js';

export const SETTLE_S = 0.15; // seconds an outline must rest before the full check
const GRAB_MIN_PX = 32; // radius of the grab area round the outline's centre, so a small one can be hit with a thumb
const AHEAD = 24; // metres in front of the HQ (or the start point) the outline of anything but a hall first appears

/** One short line for every refusal (canPlace's, and the order's). */
export const REASONS = {
  kind: 'Cannot be built here',
  edge: 'Too close to the map edge',
  start: 'Too close to the enemy start',
  far: 'Too far from your HQ', // RULES.build.hqRadius (issue #295), for a hall hallRadius (issue #400)
  water: 'Too wet to build on',
  steep: 'Too steep',
  blocked: 'Rocks or trees in the way',
  building: 'Another building is in the way',
  unreachable: 'Units cannot get here',
  unit: 'A unit is in the way',
  door: 'Too close to a door',
  cut: 'Would block the way for units',
  ended: 'The match is over',
  locked: 'Needs another building first',
  cap: 'No more of these allowed',
  money: 'Not enough money',
  offline: 'Not connected',
  power: 'No power: build a Plant',
};
/** The line for `reason` ('' for none); a reason this file does not know still says something. */
export const reasonText = (reason) => (reason ? REASONS[reason] ?? REASONS.kind : '');

/** Whether a quarter turn changes anything: a turret's base is square and its head turns by itself. */
export const TURNABLE = (kind) => !!STRUCTURES[kind] && STRUCTURES[kind].group !== 'turret';

/** A number for what an order's refusal depends on: bit 0 money enough, 1 room under the cap, 2 unlocked (`syncRefusal`). */
export const orderState = (moneyOk, roomOk, unlocked) => (moneyOk ? 1 : 0) | (roomOk ? 2 : 0) | (unlocked ? 4 : 0);

/** The bar at the bottom right (design J08b), CSS px: [Turn] and [Cancel] `side` square, [Build] `build` wide, `gap` between them, `pad` round them (its line included). ui/build_mode.js makes it. */
export const BAR = { side: 62, build: 96, gap: 4, pad: 6, h: 74 };
/** How wide the bar is for a `kind`: without [Turn] for one that does not turn. */
export const barWidth = (kind) => 2 * BAR.pad + (TURNABLE(kind) ? 2 : 1) * (BAR.side + BAR.gap) + BAR.build;

/**
 * Where the outline of a `kind` first appears for `side`: {x, z, dir, hold}, its front to the enemy. `match` is the match or the page's picture of it (what canPlace reads).
 * A hall: against the HQ, or the nearest place where it fits when something stands there (structures.js extensionPlace); against the HQ after all when it fits nowhere, to show
 * why. `hold`: it stays there until the player has seen or moved it (start). Anything else: AHEAD metres in front of the HQ, or of the start point without one.
 */
export function outlineStart(match, side, kind) {
  const hq = hqOf(match, side);
  if (hq && isExtension(kind)) return { ...(extensionPlace(match, side, kind) ?? extensionSpot(hq, kind)), hold: true };
  const at = hq ?? baseOf(match.level, side), dir = frontDir(match.level, side), h = dir * Math.PI / 2;
  return { x: at.x + Math.cos(h) * AHEAD, z: at.z + Math.sin(h) * AHEAD, dir, hold: false };
}

/**
 * The centres a building of `kind` may have for canPlace's 'edge' rule (the same arithmetic as structures.js: the centre must lie
 * `hypot(length, width) / 2 + minGap` inside the grid's edges): {x0, x1, z0, z1}. A square whose centre is outside it is one
 * that is really too close, in whatever direction the building is turned.
 */
export function edgeLimits(level, kind) {
  const { length, width } = STRUCTURES[kind], round = Math.hypot(length, width) / 2 + RULES.build.minGap;
  const maxX = level.minX + Math.floor(level.width / SQUARE + 1e-9) * SQUARE, maxZ = level.minZ + Math.floor(level.depth / SQUARE + 1e-9) * SQUARE;
  return { x0: level.minX + round, x1: maxX - round, z0: level.minZ + round, z1: maxZ - round };
}

const NONE = Object.freeze({ ok: true, reason: null, cells: Object.freeze([]) });
const _a = { x: 0, y: 0 };

const CHIP_GAP = 8; // px between the outline's box and the reason
/** The area that a chip of w x h px at (x, y) has in common with the rectangle `b`. */
const overlap = (x, y, w, h, b) => Math.max(0, Math.min(x + w, b.x1) - Math.max(x, b.x0)) * Math.max(0, Math.min(y + h, b.y1) - Math.max(y, b.y0));

/**
 * Where the reason goes, a chip of `size` {w, h} px: into `out` {x, y, side} (its top left, CSS px). Against `box` (the outline's box on the screen), on the side it had
 * (`out.side`; -1: none yet) for as long as that is free, else the first free one of right, left, above and below; inside `view`, and clear of what is on the screen
 * (`avoid`: [{x0, y0, x1, y1}]). With no side free: the same sides again, moved up or down past what is in the way there; else where it covers the least.
 */
export function chipAt(view, box, size, avoid, out) {
  const { w, h } = size, cx = (box.x0 + box.x1) / 2, cy = (box.y0 + box.y1) / 2, had = out.side;
  let best = Infinity;
  for (let i = 0; i < 10 && best > 0; i++) {
    const past = i > 4, side = i % 5 ? (i % 5) - 1 : had;
    if (side < 0 || (i % 5 && side === had)) continue;
    const x = Math.max(view.x0, Math.min(view.x1 - w, side === 0 ? box.x1 + CHIP_GAP : side === 1 ? box.x0 - CHIP_GAP - w : cx - w / 2));
    let y = Math.max(view.y0, Math.min(view.y1 - h, side === 2 ? box.y0 - CHIP_GAP - h : side === 3 ? box.y1 + CHIP_GAP : cy - h / 2));
    if (past) for (let k = 0; k < avoid.length; k++) { const r = avoid[k]; if (overlap(x, y, w, h, r) > 0) y = r.y0 - view.y0 > view.y1 - r.y1 ? r.y0 - h : r.y1; } // to the roomier side
    let covers = overlap(x, y, w, h, box);
    for (let k = 0; k < avoid.length; k++) covers += overlap(x, y, w, h, avoid[k]);
    if (covers < best) { best = covers; out.x = x; out.y = y; out.side = side; }
  }
  return out;
}

/**
 * @param {{level, check(kind, x, z, dir, whole) -> {ok, reason, cells}}} o
 */
export function createPlacing({ level, check }) {
  let kind = null, rawX = 0, rawZ = 0, dir = 0, fp = null, result = NONE, settled = true;
  let asked = null, askedState = 0; // the answer before an order's refusal was put over it, and the state (money, cap...) that refusal came from
  let revision = 0, changedAt = 0, now = 0, drag = null;
  const pts = new Float64Array(16), _p = { x: 0, y: 0 }, view = { x0: 0, y0: 0, x1: 0, y1: 0, squarePx: 0 };
  const model = { fp: null, kind: null, cells: NONE.cells, limits: null }; // what placement_view.js draws; the same object, rewritten on a change
  let held = false; // it stays at the place it started at, in view or not, until the player has seen it there or has moved it
  /** The place's answer. */
  function ask(whole) {
    asked = null;
    result = check(kind, fp.x, fp.z, fp.dir, whole);
  }
  const bump = () => { revision++; model.fp = fp; model.kind = kind; model.cells = result.cells; model.limits = kind && !result.ok && result.reason === 'edge' ? edgeLimits(level, kind) : null; };

  function refresh() {
    const next = footprint(level, kind, rawX, rawZ, dir);
    if (fp && next.x === fp.x && next.z === fp.z && next.dir === fp.dir) return false;
    fp = next;
    ask(false);
    settled = false; changedAt = now; bump();
    return true;
  }
  function settle() {
    if (!kind || settled) return;
    ask(true);
    settled = true; bump();
  }

  /** The eight corners of the outline's box on the screen into `pts`, and its screen box into `view`; false when one cannot be projected. */
  function project(env) {
    const y0 = sampleHeight(level, fp.x, fp.z), c = Math.cos(fp.heading), s = Math.sin(fp.heading), hu = fp.length / 2, hv = fp.width / 2;
    let k = 0;
    view.x0 = view.y0 = Infinity; view.x1 = view.y1 = -Infinity;
    for (let top = 0; top < 2; top++) {
      for (let i = 0; i < 4; i++) {
        const u = i < 2 ? hu : -hu, v = i === 0 || i === 3 ? hv : -hv;
        if (!env.project(fp.x + u * c - v * s, y0 + top * fp.height, fp.z + u * s + v * c, _p)) return false;
        pts[k++] = _p.x; pts[k++] = _p.y;
        if (_p.x < view.x0) view.x0 = _p.x;
        if (_p.x > view.x1) view.x1 = _p.x;
        if (_p.y < view.y0) view.y0 = _p.y;
        if (_p.y > view.y1) view.y1 = _p.y;
      }
    }
    // one square's size on the screen: the longer of the two bottom edges, per metre, times a square
    const e01 = Math.hypot(pts[0] - pts[2], pts[1] - pts[3]) / fp.width, e12 = Math.hypot(pts[2] - pts[4], pts[3] - pts[5]) / fp.length;
    view.squarePx = Math.max(e01, e12) * SQUARE;
    return true;
  }
  const inQuad = (a, b, c, d, x, y) => {
    let pos = false, neg = false;
    for (let i = 0; i < 4; i++) {
      const p = i === 0 ? a : i === 1 ? b : i === 2 ? c : d, q = i === 0 ? b : i === 1 ? c : i === 2 ? d : a;
      const cr = (pts[q * 2] - pts[p * 2]) * (y - pts[p * 2 + 1]) - (pts[q * 2 + 1] - pts[p * 2 + 1]) * (x - pts[p * 2]);
      if (cr > 0) pos = true; else if (cr < 0) neg = true;
    }
    return !(pos && neg);
  };
  const groundCentre = (env, out) => env.project(fp.x, sampleHeight(level, fp.x, fp.z), fp.z, out);
  /** The point into the safe area, and out of what is really on the screen there (`env.avoid`: [{x0, y0, x1, y1, soft}], the buttons, the HUD; not what is `soft`, words a tap goes through): pushed out by the nearest side. */
  const clampTo = (env, o) => {
    const s = env.safe, av = env.avoid;
    for (let pass = 0; pass < 3; pass++) {
      o.x = Math.max(s.x0, Math.min(s.x1, o.x)); o.y = Math.max(s.y0, Math.min(s.y1, o.y));
      let moved = false;
      if (av) for (let i = 0; i < av.length; i++) {
        const r = av[i];
        if (r.soft || o.x <= r.x0 || o.x >= r.x1 || o.y <= r.y0 || o.y >= r.y1) continue;
        // the nearest side that is still inside the safe area (a button on the edge is passed on its inner side)
        const l = r.x0 >= s.x0 ? o.x - r.x0 : Infinity, rt = r.x1 <= s.x1 ? r.x1 - o.x : Infinity, u = r.y0 >= s.y0 ? o.y - r.y0 : Infinity, d = r.y1 <= s.y1 ? r.y1 - o.y : Infinity, m = Math.min(l, rt, u, d);
        if (m === Infinity) continue;
        // past the edge by the snapping to whole squares and the height of the ground (the centre is drawn on the terrain)
        const pad = Math.min(40, view.squarePx * 0.5 + 14);
        if (m === l) o.x = r.x0 - pad; else if (m === rt) o.x = r.x1 + pad; else if (m === u) o.y = r.y0 - pad; else o.y = r.y1 + pad;
        moved = true;
      }
      if (!moved) break;
    }
    return o;
  };
  const under = (env, o) => { const av = env.avoid; if (av) for (let i = 0; i < av.length; i++) { const r = av[i]; if (!r.soft && o.x > r.x0 && o.x < r.x1 && o.y > r.y0 && o.y < r.y1) return true; } return false; };

  const api = {
    get level() { return level; },
    get active() { return kind !== null; },
    get kind() { return kind; },
    get fp() { return fp; },
    get dir() { return dir; },
    get result() { return result; },
    get settled() { return settled; },
    /** Counts every change of the outline or its answer: the picture and the buttons redraw on a change only. */
    get revision() { return revision; },
    /** The short line for what is in the way ('' when nothing is). */
    get text() { return result.ok ? '' : reasonText(result.reason); },
    /** How that line looks: 'refused', or 'calm' (no power: nothing is wrong with the place). */
    get tone() { return result.reason === 'power' ? 'calm' : 'refused'; },
    get dragging() { return drag !== null; },
    /** {fp, kind, cells, limits}: what the ground view draws (one object, rewritten when `revision` changes). */
    get model() { return model; },
    /** The outline's box on the screen as of the last measure() or down(). */
    get box() { return view; },

    /** A tile was tapped: the outline at (x, z) with its front to `d` (outlineStart); `t` the clock in seconds; `hold`: it stays there, also out of view, until the player has seen or moved it. */
    start(k, x, z, d = 0, t = 0, hold = false) {
      kind = k; rawX = x; rawZ = z; dir = d; fp = null; drag = null; now = t; held = hold;
      refresh();
      settle(); // the first answer is a full one
    },
    stop() { kind = null; fp = null; result = NONE; settled = true; drag = null; bump(); },

    /** The outline goes to the ground point (x, z) (snapped to squares); true when it changed squares. */
    aim(x, z) { if (!kind) return false; rawX = x; rawZ = z; return refresh(); },
    /** The same for a tap of the player's. */
    tapAim(x, z) { held = false; return api.aim(x, z); },
    /** A quarter turn (the squares follow, about the same centre); false for a kind that does not turn. */
    turn() {
      if (!kind || !TURNABLE(kind)) return false;
      dir = (dir + 1) % 4;
      fp = null; // the squares are different even when the centre is the same
      refresh();
      return true;
    },
    /** The outline faces `d` (0..3) at ground point (x, z): a test hook for screenshots (main.js placeAt). */
    set(x, z, d) { if (!kind) return false; rawX = x; rawZ = z; dir = ((d % 4) + 4) % 4; fp = null; refresh(); settle(); return true; },
    /** Once per frame: the full check when the outline has rested. `t` the clock in seconds. */
    tick(t) { now = t; if (kind && !settled && !drag && t - changedAt >= SETTLE_S) settle(); },
    /** [Build]: a fresh full check, then whether the outline may be sent. */
    confirmable() {
      if (!kind) return false;
      ask(true);
      settled = true; bump();
      return result.ok;
    },
    /** The order or the server refused with `reason`: shown as the outline's line, the squares stay as they were. */
    refused(reason, state = 0) { if (kind) { asked ??= result; askedState = state; result = { ok: false, reason, cells: result.cells }; bump(); } },
    /**
     * Once per frame with a number that stands for what an order's refusal depends on (orderState: money enough, room under the cap,
     * unlocked): when one of those is solved, the refusal goes and the squares' own answer is back. One that only now is missing is what the server knew before the page did.
     */
    syncRefusal(state) {
      if (!asked) return;
      if (state & ~askedState) { result = asked; asked = null; bump(); } else askedState = state;
    },
    /** The squares or the units under the outline may have changed (the page's grid is new): the check again. */
    recheck() { if (kind && fp) { ask(false); settled = false; changedAt = now; bump(); } },

    /** The outline's box on the screen into `box`; false when it cannot be projected. */
    measure(env) { return fp ? project(env) : false; },

    /** The outline is kept on the screen: when its centre has left the safe area it is pulled back to its edge, unless it holds the place it started at. True when it moved. */
    keepInView(env) {
      if (!kind || drag || !groundCentre(env, _a)) return false;
      const s = env.safe;
      if (_a.x >= s.x0 && _a.x <= s.x1 && _a.y >= s.y0 && _a.y <= s.y1 && !under(env, _a)) { held = false; return false; }
      if (held) return false;
      clampTo(env, _a);
      const g = env.ground(_a.x, _a.y);
      return g ? api.aim(g.x, g.z) : false;
    },

    /** A pointer went down at (x, y): true when it grabbed the outline (then the page does not pan with it). */
    down(x, y, env) {
      if (!kind || drag || !project(env) || !groundCentre(env, _a)) return false;
      const hit = Math.hypot(x - _a.x, y - _a.y) < GRAB_MIN_PX
        || inQuad(0, 1, 2, 3, x, y) || inQuad(4, 5, 6, 7, x, y)
        || inQuad(0, 1, 5, 4, x, y) || inQuad(1, 2, 6, 5, x, y) || inQuad(2, 3, 7, 6, x, y) || inQuad(3, 0, 4, 7, x, y);
      if (!hit) return false;
      held = false;
      drag = { gx: _a.x - x, gy: _a.y - y };
      return true;
    },
    /** The grabbing pointer moved to (x, y): the outline follows. */
    move(x, y, env) {
      if (!drag) return false;
      _a.x = x + drag.gx; _a.y = y + drag.gy;
      clampTo(env, _a);
      const g = env.ground(_a.x, _a.y);
      return g ? api.aim(g.x, g.z) : false; // no ground under it (the sky): it stays
    },
    up() { const was = drag !== null; drag = null; if (was) changedAt = now; return was; },
  };
  return api;
}
