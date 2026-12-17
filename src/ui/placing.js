// Placing a building (#235): the model and the touch of it, with no DOM and no Three.js (tests/placing.test.js).
//
// The outline exists from the moment a card is picked (start), on whole 2 m squares (structures.js footprint), with
// canPlace's answer ({ok, reason, cells}). It moves by aim() (a ground point: a tap, a drag), turns by turn(), and is
// kept on the screen (keepInView). One flow for the sandbox and the online page: each holds one createPlacing and gives
// it `check(kind, x, z, dir, connect)` (canPlace on the match, or on the page's copy of the grid).
//
// Cost: the cheap check (connect: false, 0.03 to 0.2 ms) runs when the squares under the outline change, never per
// frame; the full check (the 'cut' test, 2 to 5 ms) runs once when the outline has rested SETTLE_S, and for [OK]. A frame
// in which nothing moves does no work and makes no garbage (tick, keepInView).
//
// The thumb: a mouse carries the outline by the point it was grabbed at. A finger does too, except that an outline
// smaller than SMALL_PX on the screen is carried LIFT_GAP px above the fingertip (eased in over LIFT_S), so the thumb
// never covers what it moves; a big outline is only covered a little, so it stays under the finger.

import { sampleHeight } from '../world/level.js';
import { SQUARE, STRUCTURES, footprint } from '../sim/structures.js';
import { RULES } from '../sim/rules.js';
import { formatPrice } from './money_format.js';

export const SETTLE_S = 0.15; // seconds an outline must rest before the full check
const GRAB_MIN_PX = 32; // radius of the grab area round the outline's centre, so a small one can be hit with a thumb
const SMALL_PX = 130; // an outline on the screen lower than this is carried above the finger
const LIFT_GAP = 28; // px between the top of the carried outline and the fingertip
const LIFT_S = 0.12; // seconds the lift takes to come in
const NEAR_PX = 330; // the dock keeps its place while the outline is within this reach of it

/** One short line for every refusal (canPlace's, and the order's). */
export const REASONS = {
  kind: 'Cannot be built here',
  edge: 'Too close to the map edge',
  start: 'Too close to the enemy start',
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
  mule: 'Needs a Mule',
  cap: 'No more of these allowed',
  money: 'Not enough money',
  offline: 'Not connected',
  power: 'No power: build a Plant',
  cable: 'No way for a cable to here',
};
/** The line for `reason` ('' for none); a reason this file does not know still says something. */
export const reasonText = (reason) => (reason ? REASONS[reason] ?? REASONS.kind : '');

/** Whether a quarter turn changes anything: a turret's base is square and its head turns by itself. */
export const TURNABLE = (kind) => !!STRUCTURES[kind] && STRUCTURES[kind].group !== 'turret';

/** A number for what an order's refusal depends on: bit 0 money enough, 1 room under the cap, 2 unlocked, 3 a Mule alive (`syncRefusal`). */
export const orderState = (moneyOk, roomOk, unlocked, mule) => (moneyOk ? 1 : 0) | (roomOk ? 2 : 0) | (unlocked ? 4 : 0) | (mule ? 8 : 0);

/** A key of what the cable of an outline depends on (issue #234): when it changes the outline is checked again (recheck). `cables` any value that changes with a cable,
 * `ordered` the places ordered (jobs.js orderedOf): one whose Mule sets off takes its power from another building than it would now. */
export function powerKey(cables, structures, side, ordered) {
  let up = 0, rising = 0, ruins = 0;
  for (const s of structures) if (s.side === side) { if (s.ruin) ruins++; else if (s.built >= 1) up++; else rising++; }
  return `${cables}|${up}|${rising}|${ruins}|${ordered.map((j) => j.from ?? '')}`;
}

/** The dock beside the outline: a chip with the reason on top, [turn] [cancel] [OK] under it. CSS px (style.css #build-dock). */
export const DOCK = { button: 48, gap: 8, w: 208, h: 92 };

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

/** The overlap area of the dock at (x, y) and `box`. */
const overlap = (x, y, b) => Math.max(0, Math.min(x + DOCK.w, b.x1) - Math.max(x, b.x0)) * Math.max(0, Math.min(y + DOCK.h, b.y1) - Math.max(y, b.y0));

/**
 * Where the dock goes (the top left, CSS px, into `out`): on the screen, in `view.safe`, and clear of `box` (the outline's
 * box on the screen) when there is room: beside it first (right, left, below, above), else a corner. It stays where it is
 * (`prev`) for as long as that is clear and within reach, so it does not chase a dragged outline.
 */
export function dockAt(view, box, prev, out = { x: 0, y: 0 }) {
  const s = view.safe, cx = (box.x0 + box.x1) / 2, cy = (box.y0 + box.y1) / 2;
  const clampX = (x) => Math.max(s.x0, Math.min(s.x1 - DOCK.w, x)), clampY = (y) => Math.max(s.y0, Math.min(s.y1 - DOCK.h, y));
  if (prev && overlap(prev.x, prev.y, box) === 0 && Math.hypot(prev.x + DOCK.w / 2 - cx, prev.y + DOCK.h / 2 - cy) < NEAR_PX) { out.x = prev.x; out.y = prev.y; return out; }
  let best = Infinity;
  for (let i = 0; i < 8; i++) {
    let x, y;
    if (i === 0) { x = box.x1 + 8; y = cy - DOCK.h / 2; } else if (i === 1) { x = box.x0 - 8 - DOCK.w; y = cy - DOCK.h / 2; } else if (i === 2) { x = cx - DOCK.w / 2; y = box.y1 + 8; } else if (i === 3) { x = cx - DOCK.w / 2; y = box.y0 - 8 - DOCK.h; } else if (i === 4) { x = s.x1; y = s.y1; } else if (i === 5) { x = s.x0; y = s.y1; } else if (i === 6) { x = s.x1; y = s.y0; } else { x = s.x0; y = s.y0; }
    x = clampX(x); y = clampY(y);
    const o = overlap(x, y, box);
    if (o < best) { best = o; out.x = x; out.y = y; if (o === 0) break; }
  }
  return out;
}

/**
 * @param {{level, check(kind, x, z, dir, connect) -> {ok, reason, cells}, cable?(kind, fp, whole), cost?(kind) -> number}} o
 *   `cable`: power.js cablePreview for the outline (issue #234), asked with every check: the straight line while it moves (`whole` false), its real
 *   way once it rests on a place that is free. Without power, or a way, the place is refused: a note, no square turns rust.
 */
export function createPlacing({ level, check, cable = () => null, cost = () => 0 }) {
  let kind = null, rawX = 0, rawZ = 0, dir = 0, fp = null, result = NONE, settled = true;
  let asked = null, askedState = 0; // the answer before an order's refusal was put over it, and the state (money, cap...) that refusal came from
  let revision = 0, changedAt = 0, now = 0, drag = null;
  const pts = new Float64Array(16), _p = { x: 0, y: 0 }, view = { x0: 0, y0: 0, x1: 0, y1: 0, squarePx: 0 };
  const model = { fp: null, kind: null, cells: NONE.cells, limits: null, cable: null }; // what placement_view.js draws; the same object, rewritten on a change
  let touched = false; // the player has dragged or tapped in this placing: the hint line has done its job
  let note = ''; // the price, and that of its cable
  /** The place's own answer, then the cable's. */
  function ask(whole) {
    const place = check(kind, fp.x, fp.z, fp.dir, whole), wire = cable(kind, fp, whole && place.ok);
    asked = null; model.cable = wire;
    result = place.ok && wire && !wire.ok ? { ok: false, reason: wire.reason === 'power' ? 'power' : 'cable', cells: NONE.cells } : place;
    const price = cost(kind);
    note = `${price > 0 ? formatPrice(price) : 'Free'}${wire?.whole && wire.cost > 0 ? ` + ${formatPrice(wire.cost)} cable` : ''}`;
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
  /** The point into the safe area, and out of what is really on the screen there (`env.avoid`: [{x0, y0, x1, y1}], the buttons, the HUD): pushed out by the nearest side. */
  const clampTo = (env, o) => {
    const s = env.safe, av = env.avoid;
    for (let pass = 0; pass < 3; pass++) {
      o.x = Math.max(s.x0, Math.min(s.x1, o.x)); o.y = Math.max(s.y0, Math.min(s.y1, o.y));
      let moved = false;
      if (av) for (let i = 0; i < av.length; i++) {
        const r = av[i];
        if (o.x <= r.x0 || o.x >= r.x1 || o.y <= r.y0 || o.y >= r.y1) continue;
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
  const under = (env, o) => { const av = env.avoid; if (av) for (let i = 0; i < av.length; i++) { const r = av[i]; if (o.x > r.x0 && o.x < r.x1 && o.y > r.y0 && o.y < r.y1) return true; } return false; };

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
    /** What it costs: the building, and once the outline rests its cable: '100K + 12.5K cable'. */
    get note() { return note; },
    /** How the dock's line looks: 'refused', 'calm' (no power: nothing is wrong with the place) or 'price'. */
    get tone() { return result.ok ? 'price' : result.reason === 'power' ? 'calm' : 'refused'; },
    get dragging() { return drag !== null; },
    /** True once the player has dragged or tapped in this placing (the hint line goes then). */
    get touched() { return touched; },
    /** {fp, kind, cells, cable}: what the ground view draws (one object, rewritten when `revision` changes). */
    get model() { return model; },
    /** The outline's box on the screen as of the last measure() or down(). */
    get box() { return view; },

    /** A card was picked: the outline at (x, z) with its front to `d`; `t` the clock in seconds. */
    start(k, x, z, d = 0, t = 0) {
      kind = k; rawX = x; rawZ = z; dir = d; fp = null; drag = null; now = t; touched = false;
      refresh();
      settle(); // the first answer is a full one
    },
    stop() { kind = null; fp = null; result = NONE; settled = true; drag = null; model.cable = null; bump(); },

    /** The outline goes to the ground point (x, z) (snapped to squares); true when it changed squares. */
    aim(x, z) { if (!kind) return false; rawX = x; rawZ = z; return refresh(); },
    /** The same for a tap of the player's. */
    tapAim(x, z) { touched = true; return api.aim(x, z); },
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
    /** [OK]: a fresh full check, then whether the outline may be sent. */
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
     * unlocked, a Mule): when it differs from the state the refusal came in, the refusal goes and the squares' own answer is back.
     */
    syncRefusal(state) { if (asked && state !== askedState) { result = asked; asked = null; bump(); } },
    /** The squares or the units under the outline may have changed (the page's grid is new): the check again. */
    recheck() { if (kind && fp) { ask(false); settled = false; changedAt = now; bump(); } },

    /** The outline's box on the screen into `box`; false when it cannot be projected. */
    measure(env) { return fp ? project(env) : false; },

    /** The outline is kept on the screen: when its centre has left the safe area it is pulled back to its edge. True when it moved. */
    keepInView(env) {
      if (!kind || drag || !groundCentre(env, _a)) return false;
      const s = env.safe;
      if (_a.x >= s.x0 && _a.x <= s.x1 && _a.y >= s.y0 && _a.y <= s.y1 && !under(env, _a)) return false;
      clampTo(env, _a);
      const g = env.ground(_a.x, _a.y);
      return g ? api.aim(g.x, g.z) : false;
    },

    /** A pointer went down at (x, y): true when it grabbed the outline (then the page does not pan with it). `type` 'touch' | 'mouse' | 'pen'. */
    down(x, y, type, env, t) {
      if (!kind || drag || !project(env) || !groundCentre(env, _a)) return false;
      const hit = Math.hypot(x - _a.x, y - _a.y) < GRAB_MIN_PX
        || inQuad(0, 1, 2, 3, x, y) || inQuad(4, 5, 6, 7, x, y)
        || inQuad(0, 1, 5, 4, x, y) || inQuad(1, 2, 6, 5, x, y) || inQuad(2, 3, 7, 6, x, y) || inQuad(3, 0, 4, 7, x, y);
      if (!hit) return false;
      const touch = type === 'touch', h = view.y1 - view.y0;
      touched = true;
      drag = { gx: _a.x - x, gy: _a.y - y, lift: touch && h < SMALL_PX ? _a.y - view.y0 + LIFT_GAP : 0, t0: t };
      return true;
    },
    /** The grabbing pointer moved to (x, y) at clock `t`: the outline follows. */
    move(x, y, env, t) {
      if (!drag) return false;
      _a.x = x + drag.gx; _a.y = y + drag.gy;
      if (drag.lift > 0) {
        const up = y - drag.lift, k = Math.min(1, Math.max(0, (t - drag.t0) / LIFT_S));
        if (up < _a.y) _a.y += (up - _a.y) * k;
      }
      clampTo(env, _a);
      const g = env.ground(_a.x, _a.y);
      return g ? api.aim(g.x, g.z) : false; // no ground under it (the sky): it stays
    },
    up() { const was = drag !== null; drag = null; if (was) changedAt = now; return was; },
  };
  return api;
}
