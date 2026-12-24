// The Condor's orders on the screen (issue #375; design screens J08l to J08q; wiki Spec-2026-12-22-condor-design, "Orders on a phone"): the model behind
// [Condor] in the strike column (ui/strike_buttons.js), for the sandbox and the online page alike. No DOM and no Three.js (tests/condor_ui.test.js):
// the cross and the tick are ui/launch_dock.js, the rings and the line on the ground render/condor_marks.js.
//
//   the button ready while a loaded truck lives; else the price of a drone while none loads (a tap buys it for one empty truck, emptyTruck), else the bar of the first
//              to be ready. The rules are sim/bomber.js orderLoad's; the truck needs not be selected.
//   armed      every loaded truck shows its reach. A tap picks a place (an enemy: where it stands at that moment), the nearest loaded truck that reaches it goes.
//              A loaded truck outside the view has the marker at the screen's edge (pointsAt, design J08ai): a tap on it glides the camera there.
//   planning   only that truck keeps its ring, and its marker; its route with the blast at the end. Dragging the line pulls one bend (down, move, up: input/gestures.js claim);
//              a tap elsewhere moves the target. The truck that goes stays the same while it can; when it is lost or drives out of reach the next one takes over, else a
//              line says why and the plan goes (the button stays armed).
//   the tick   sends the place, the bend and that truck; the column is disarmed. The cross stops it.
//   the mark   the blast's circle on the target, from what the match says: a truck's waiting `launch`, then the own drone in the air. So it is there after a reconnect too.
//
// frame() runs every frame and allocates only while armed; `look.rev` counts the changes the ground must be drawn again for.

import { RULES } from '../sim/rules.js';
import { isBomber } from '../sim/kinds.js';
import { sampleHeight } from '../world/level.js';
import { checkLaunch, clampBend, launchPlace, routePoints } from '../sim/bomber.js';
import { launchRefusal, loadRefusal } from './help.js';
import { pickDroneTap, strikeIcon } from './strike_buttons.js';

export const TOUCH_PX = 22; // half of the 44 px a finger gets: round the handle, and beside the line
const SLOP_PX = 10, TAP_MS = 500; // as input/gestures.js: less is a tap, not a drag
export const SENT_S = 1.5, LINGER_S = 0.5; // seconds a mark stays without a word of the match: after the tick, and between the truck's launch and its drone in the air (online they come apart)
const MOVED = 0.05, TURNED = 0.005; // metres and radians the truck may differ before the route is worked out again

/** The Condor's drone from above: a slim body, a delta wing with fins on its tips, the propeller behind (design J08l). */
const CONDOR_ICON = strikeIcon('<path class="ink" d="M22 13L2.6 31.6v4.2L22 32.2l19.4 3.6v-4.2z" fill-opacity=".62" stroke="none"/><path d="M22 12.4L2.6 31.2M22 12.4L41.4 31.2" stroke-width="2.2"/>'
  + '<path class="edge" d="M6.5 32.6l10.5-2.2M37.5 32.6l-10.5-2.2M11.5 25.8v5.6M32.5 25.8v5.6" stroke-width="1.1"/><path d="M2.4 28.8v9M41.6 28.8v9" stroke-width="2.4"/><path d="M15.5 40.6h13" stroke-width="2" stroke-linecap="round"/>'
  + '<path class="ink edge" d="M22 1.8c2.4 1.6 3.9 5 3.9 9.2v16.6l-1.5 9.4-1 3.8h-2.8l-1-3.8-1.5-9.4V11c0-4.2 1.5-7.6 3.9-9.2z" stroke-width="1.3"/><path class="edge" d="M18.7 10.5h6.6" stroke-width="1.3"/><path class="gap" d="M20.3 28.5h3.4l-.6 6h-2.2z" fill-opacity=".6"/>');

/** The live Condor of `side` that a new drone is bought for: empty, none loading; the one nearest to `front` {x, z} (the enemy's base), without it the first; null: none. */
export function emptyTruck(units, side, front = null) {
  let best = null, bestD = Infinity;
  for (const t of units) {
    if (t.side !== side || t.aboard > 0 || t.load > 0 || !(t.hp > 0) || !isBomber(t.kind)) continue;
    const d = front ? Math.hypot(t.x - front.x, t.z - front.z) : 0;
    if (d < bestD) { best = t; bestD = d; }
  }
  return best;
}

/** The bend for a target that moved to `to`: `bend` as long as it still lies between the truck and the target, else null (straight). */
export function keepBend(from, to, bend) {
  if (!bend) return null;
  const dx = to.x - from.x, dz = to.z - from.z, k = ((bend.x - from.x) * dx + (bend.z - from.z) * dz) / (dx * dx + dz * dz || 1);
  return k > 0 && k < 1 ? bend : null;
}

/**
 * @param {{level: object|null, visible(x, z): boolean, launch(o): {ok, reason?}, load?(id): {ok, reason?}, front?(side): {x, z}, cue?(name): void, notice?(text): void, refusedAt?(p): void, now?(): number}} o
 *   visible: whether the side may aim there; launch, load: send the order; front: the enemy's base; notice: a line for when the button is not on the screen; refusedAt: the red ring at a refused tap; now: seconds
 */
export function createCondor({ level, visible, launch, load = () => ({ ok: false }), front = () => null, cue = () => {}, notice = () => {}, refusedAt = () => {}, now = () => performance.now() / 1000 }) {
  let units = [], side = null, armed = false, strikes = null, env = null;
  let plan = null; // {x, z, truck, bend (as pulled), from, shown (the bend in the limits), route}
  let grab = null; // {x, y, t, ox, oy, handle, moved}
  const ordered = new Map(); // truck id -> {x, z, until}: its launch, asked or waiting
  const state = { count: undefined, price: undefined, short: false, seconds: undefined, total: undefined, more: false, loads: 0 };
  const look = { rev: 0, dim: false, rings: [], route: null, handle: null, target: null, marks: [] };
  const _p = { x: 0, y: 0 }, _q = { x: 0, y: 0 };

  const say = (text) => { if (!units.some((t) => t.side === side && t.hp > 0 && isBomber(t.kind)) || !strikes?.say('condor', text)) notice(text); }; // without a truck the button is about to go, and its line with it
  function refuse(reason, x, z) { cue('refused'); say(launchRefusal(reason)); if (Number.isFinite(x)) refusedAt({ x, z, ok: false }); }
  const clear = () => { plan = null; grab = null; };

  /** Points the plan at `r` (checkLaunch's answer) when that is another truck. */
  function goWith(r) { if (plan.truck !== r.truck.id) { plan.truck = r.truck.id; plan.from = null; plan.bend = keepBend(r.from, plan, plan.bend); } }

  /** The plan in step with the trucks: the same one while it can, else the next, else none. */
  function settle() {
    let r = checkLaunch(units, side, { x: plan.x, z: plan.z, ids: [plan.truck] });
    if (!r.ok) {
      r = checkLaunch(units, side, { x: plan.x, z: plan.z });
      if (!r.ok) { clear(); refuse(r.reason); return; }
    }
    goWith(r);
    const a = plan.from, b = r.from;
    if (a && plan.done === plan.bend && plan.tx === plan.x && plan.tz === plan.z && Math.hypot(a.x - b.x, a.z - b.z) < MOVED && Math.abs(a.heading - b.heading) < TURNED) return;
    plan.from = b; plan.done = plan.bend; plan.tx = plan.x; plan.tz = plan.z;
    plan.shown = clampBend(b, plan, plan.bend);
    plan.route = routePoints(b, plan, plan.shown);
  }

  const same = (a, b) => a === b || (!!a && !!b && Math.abs(a.x - b.x) < MOVED && Math.abs(a.z - b.z) < MOVED);
  /** Writes list `out` from `n` of `src`; true when it differs. */
  function copy(out, src, n) {
    let changed = out.length !== n;
    for (let i = 0; i < n && !changed; i++) changed = !same(out[i], src[i]);
    if (changed) { out.length = n; for (let i = 0; i < n; i++) out[i] = { x: src[i].x, z: src[i].z }; }
    return changed;
  }
  const _rings = [], _marks = [];

  function draw(drones) {
    let rings = 0, marks = 0;
    if (armed) for (const t of units) if (t.side === side && t.aboard > 0 && t.hp > 0 && isBomber(t.kind) && (!plan || plan.truck === t.id)) _rings[rings++] = launchPlace(t);
    if (side === 0 || side === 1) {
      const at = now();
      for (let i = 0; i < units.length; i++) {
        const t = units[i];
        if (t.side !== side || !t.launch) continue;
        const o = ordered.get(t.id);
        if (o && o.until > at + LINGER_S && !same(o, t.launch)) continue; // a new tick the match does not know of yet
        if (o) { o.x = t.launch.x; o.z = t.launch.z; o.until = at + LINGER_S; } else ordered.set(t.id, { x: t.launch.x, z: t.launch.z, until: at + LINGER_S });
      }
      if (drones) for (let i = 0; i < drones.length; i++) {
        const d = drones[i];
        if (d.side === side && d.kind === 'bomber') { const to = d.path ? d.path[d.path.length - 1] : d.aim; if (to) _marks[marks++] = to; } // where it was sent, also while it falls
      }
      const flying = marks;
      if (ordered.size) for (const [id, o] of ordered) {
        let gone = at > o.until;
        for (let i = 0; i < flying && !gone; i++) gone = same(_marks[i], o) && !units.some((t) => t.id === id && t.launch); // its drone has it now
        if (gone) ordered.delete(id); else _marks[marks++] = o;
      }
    }
    let changed = copy(look.rings, _rings, rings);
    if (copy(look.marks, _marks, marks)) changed = true;
    const route = plan?.route ?? null, dim = !!plan;
    if (route !== look.route || dim !== look.dim) { look.route = route; look.dim = dim; changed = true; }
    look.target = plan;
    look.handle = route ? plan.shown ?? route[route.length >> 1] : null;
    if (changed) look.rev++;
  }

  const onScreen = (p, out) => env.project(p.x, level ? sampleHeight(level, p.x, p.z) : 0, p.z, out);

  const api = {
    /** The button of the column (strike_buttons.js createStrikeButtons `buttons`). */
    strike: {
      id: 'condor', name: 'Condor', icon: CONDOR_ICON, place: 1, title: 'Launch a Condor', waits: 'Drone aboard', buys: 'Buy a new drone for the Condor', armedTitle: 'Tap a place you see, or an enemy: the drone flies to where it stands now',
      onArm(on) { armed = on; clear(); },
      tap({ x, y, units: all, side: own, screenOf, ground }) {
        const pick = pickDroneTap(x, y, all, own, screenOf, ground);
        const at = pick?.target !== undefined ? all.find((u) => u.id === pick.target) : pick;
        if (at) api.aim(at.x, at.z);
        return true; // it stays armed
      },
      buy() {
        const t = emptyTruck(units, side, front(side)), r = t && load(t.id);
        if (r && !r.ok) say(loadRefusal(r.reason));
        return !!r?.ok;
      },
    },
    /** The column, set by main.js; and the screen (main.js placeEnv: project, ground). */
    set strikes(s) { strikes = s; },
    set env(e) { env = e; },
    get armed() { return armed; },
    /** The launch being planned ({x, z, truck, shown, route}) or null: the cross and the tick show. */
    get plan() { return plan; },
    get dragging() { return !!grab?.moved; },
    /** Whether own unit `id` has the marker at the screen's edge while it is outside the view (main.js markIn, J08ai): each loaded truck while armed, once a target is chosen only the one that goes. */
    pointsAt(id) {
      if (!armed || (plan && plan.truck !== id)) return false;
      for (let i = 0; i < units.length; i++) { const t = units[i]; if (t.id === id) return t.side === side && t.aboard > 0 && t.hp > 0 && isBomber(t.kind); }
      return false;
    },
    look,
    /** What the button shows with `money` in hand (strike_buttons.js update): null without a truck. The same object each time. */
    button(money) {
      let trucks = 0, loaded = 0, loads = 0, left = Infinity;
      if (side === 0 || side === 1) for (let i = 0; i < units.length; i++) {
        const t = units[i];
        if (t.side !== side || !(t.hp > 0) || !isBomber(t.kind)) continue;
        trucks++;
        if (t.aboard > 0) loaded++; else if (t.load > 0) { loads++; left = Math.min(left, t.load); }
      }
      if (!trucks) return null;
      const rule = RULES.bomber, buys = !loaded && trucks > loads;
      state.count = loaded && trucks > 1 ? loaded : undefined;
      state.loads = loads;
      state.price = buys ? rule.droneCost : undefined;
      state.short = buys && !(money >= rule.droneCost);
      state.seconds = !loaded && loads ? left : undefined; state.total = rule.loadTime;
      state.more = buys && loads > 0;
      return state;
    },
    /** One frame: the units the page knows, the side it plays (null: none, or the match is over) and the drones in the air. Before the column's update. */
    frame(list, own, drones = null) {
      if (own !== side) { side = own; clear(); ordered.clear(); }
      units = list;
      if (plan) settle();
      draw(drones);
    },
    /** The target at (x, z); a refusal says why, and an earlier target stays. */
    aim(x, z) {
      const r = checkLaunch(units, side, { x, z }, visible(x, z));
      if (!r.ok) { refuse(r.reason, x, z); return false; }
      const bend = plan && plan.truck === r.truck.id ? keepBend(r.from, { x, z }, plan.shown) : null;
      plan = { x, z, truck: r.truck.id, bend, from: null, shown: null, route: null };
      strikes?.say('condor', ''); // what an earlier tap was refused for
      settle();
      cue('button');
      return true;
    },
    /** A pointer went down at (x, y): true when it is on the handle or the line (the page does not pan with it). */
    down(x, y, t = 0) {
      if (!plan?.route || !env || grab) return false;
      const h = plan.shown ?? plan.route[plan.route.length >> 1];
      if (onScreen(h, _p) && Math.hypot(_p.x - x, _p.y - y) <= TOUCH_PX) { grab = { x, y, t, ox: _p.x - x, oy: _p.y - y, handle: true, moved: false, was: plan.bend }; return true; }
      let best = TOUCH_PX, bx = 0, by = 0, had = false;
      for (const p of plan.route) {
        if (!onScreen(p, _p)) { had = false; continue; }
        if (had) {
          const dx = _p.x - _q.x, dy = _p.y - _q.y, k = Math.max(0, Math.min(1, ((x - _q.x) * dx + (y - _q.y) * dy) / (dx * dx + dy * dy || 1)));
          const cx = _q.x + dx * k, cy = _q.y + dy * k, d = Math.hypot(cx - x, cy - y);
          if (d <= best) { best = d; bx = cx; by = cy; grab = { x, y, t, ox: 0, oy: 0, handle: false, moved: false, was: plan.bend }; }
        }
        _q.x = _p.x; _q.y = _p.y; had = true;
      }
      if (!grab) return false;
      grab.ox = bx - x; grab.oy = by - y; // the line does not jump to the finger
      return true;
    },
    /** That pointer moved: the bend follows it (the route is worked out once, in the next frame). */
    move(x, y) {
      if (!grab || !plan) return;
      if (!grab.moved && Math.hypot(x - grab.x, y - grab.y) < SLOP_PX) return;
      grab.moved = true;
      const g = env.ground(x + grab.ox, y + grab.oy);
      if (g) plan.bend = { x: g.x, z: g.z };
    },
    /** It was lifted at `t` ms: the bend stays where the line is. True when it was only a tap on the line: the page's tap then moves the target. `lost`: the pointer was taken away, or a second finger makes it a pinch: the line is as before. */
    up(t = 0, lost = false) {
      const g = grab;
      grab = null;
      if (!g) return false;
      if (lost) { if (plan && g.moved) { plan.bend = g.was; settle(); } return false; } // a second finger, or the pointer was taken: as it was
      if (g.moved) { if (plan) { settle(); if (plan) plan.bend = plan.done = plan.shown; } return false; }
      return !lost && !g.handle && t - g.t < TAP_MS;
    },
    get holding() { return grab !== null; },
    /** The tick. */
    confirm() {
      if (!plan) return false;
      settle();
      if (!plan) return false;
      if (!visible(plan.x, plan.z)) { refuse('seen', plan.x, plan.z); return false; }
      const { x, z, shown, truck } = plan, r = launch({ x, z, bend: shown, ids: [truck] });
      if (!r?.ok) { say(launchRefusal(r?.reason)); return false; }
      ordered.set(truck, { x, z, until: now() + SENT_S });
      if (strikes) strikes.disarm(); else api.strike.onArm(false);
      return true;
    },
    /** The cross and Escape: nothing is launched. */
    cancel() { if (armed) { if (strikes) strikes.disarm(); else api.strike.onArm(false); } },
    /** The match refused the launch (online, after the tick). */
    refused(reason) { ordered.clear(); say(launchRefusal(reason)); },
    /** The match refused the drone (online). */
    notLoaded(reason) { strikes?.bought('condor', false); say(loadRefusal(reason)); },
    /** An ordered launch was dropped: the truck was pushed out of reach of its place. */
    dropped() { say('Launch stopped: out of reach'); },
  };
  return api;
}
