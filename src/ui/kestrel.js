// The Kestrel's orders on the screen (issues #263, #378, #396, #397; design screens J08o and J08r): the model behind [Drone] in the strike column
// (ui/strike_buttons.js), for the sandbox and the online page alike. No DOM and no Three.js (tests/kestrel_ui.test.js); the marks are drawn by
// render/tank_view.js showAims.
//
//   the button ready with the number of drones that can go now; with none, over all trucks: the price of the empty places of the truck a tap would buy for (the one
//              nearest the enemy's base), or the bar of the first rack to be aboard; grey without a word under it when all drones are in the air. The rules are sim/loading.js's.
//   a tap      with [Drone] armed: the enemy nearest to it within REACH_PX is the target, a tap clear of every enemy is a place to watch (strike_buttons.js pickDroneTap).
//              An enemy that went into the fog less than LOST_S ago is neither: the finger meant the enemy, which cannot be a target now. Nothing is sent, a red ring and a
//              line say so, and the button stays armed. After that the ghost is only a memory and its spot a place as any other.
//   the marks  what the own drones were sent at and what the orders that wait name: a ring on the enemy, dashed at the place the drone goes for it once it is out of sight, or a
//              circle at the place. From what the match says, so they are there after a reconnect too; gone when the drone struck, was lost or turns back.
//
// frame() runs every frame and allocates nothing while nothing changes.

import { RULES } from '../sim/rules.js';
import { hasDrones } from '../sim/kinds.js';
import { droneRefusal, loadRefusal } from './help.js';
import { pickDroneTap, strikeIcon } from './strike_buttons.js';

export const REACH_PX = 44; // a finger: a tap this far beside an enemy still means it (#397)
export const LOST_S = 2; // seconds an enemy gone into the fog still catches a tap
const SAME = 0.5; // metres: two drones sent this close together share one mark

const ROTORS = [[10, 10, 35], [34, 10, -35], [10, 34, -35], [34, 34, 35]]; // x, y, the turn of its blade
/** The Kestrel's drone from above: a slim body, four arms, four rotors with a blade. */
const DRONE_ICON = strikeIcon(`<path d="M10 10L34 34M34 10L10 34" stroke-width="3"/>${ROTORS.map(([x, y, turn]) => `<circle class="gap" cx="${x}" cy="${y}" r="8.6"/><circle class="ink" cx="${x}" cy="${y}" r="8.6" fill-opacity=".22" stroke-width="1.5"/>`
  + `<path d="M${x - 7.4} ${y}h14.8" transform="rotate(${turn} ${x} ${y})" stroke-width="2.2" stroke-linecap="round"/><circle class="ink" cx="${x}" cy="${y}" r="2.1" stroke="none"/>`).join('')}`
  + '<path class="ink edge" d="M19.4 8.5h5.2l3.4 6v15l-2.4 6h-7.2l-2.4-6v-15z" stroke-width="1.4"/><circle class="gap" cx="22" cy="13.6" r="2"/><path class="edge" d="M18.6 19h6.8M18.6 28.5h6.8" stroke-width="1.3"/><path class="gap" d="M20 21.8h4v4h-4z" fill-opacity=".55"/>');

const NONE = Object.freeze([]);

/**
 * @param {{send(o): void, load(id): {ok, reason?}, ready?(t): number, empty?(t): number, front?(side): {x, z}|null, cue?(name): void, notice?(text): void, refusedAt?(p): void, now?(): number}} o
 *   send: a drone order, {target} or {x, z}; load: the order for new drones; ready, empty: how many drones truck `t` can send now and how many places a tap would buy for (sim/uav.js
 *   readyOf, sim/loading.js emptyOf; online its route's `drones` and `empty`); front: the enemy's base; notice: a line for when the button is not on the screen; refusedAt: the red ring; now: seconds
 */
export function createKestrel({ send, load, ready = (t) => t.drones ?? 0, empty = (t) => t.empty ?? 0, front = () => null, cue = () => {}, notice = () => {}, refusedAt = () => {}, now = () => performance.now() / 1000 }) {
  let units = NONE, side = null, waiting = 0, strikes = null;
  const gone = new Map(); // ghost id -> when it was first one
  let ghosts = NONE;
  const lostOut = [], aims = [], pool = [];
  const state = { count: undefined, price: undefined, short: false, seconds: undefined, total: undefined, more: false, reason: '', loads: 0 };

  const say = (text) => { if (!strikes?.say('drone', text)) notice(text); };
  const own = (t) => t.side === side && t.hp > 0 && hasDrones(t.kind);
  /** The truck new drones are bought for: of those with places to fill the nearest to the enemy's base; null: none. */
  function buyable() {
    const at = front(side);
    let best = null, bestD = Infinity;
    for (let i = 0; i < units.length; i++) {
      const t = units[i];
      if (!own(t) || !(empty(t) > 0)) continue;
      const d = at ? Math.hypot(t.x - at.x, t.z - at.z) : 0;
      if (d < bestD) { best = t; bestD = d; }
    }
    return best;
  }

  /** One more mark: once per enemy, once per place. `known(id)`: the enemy unit or building the side sees now, else undefined. */
  function mark(a, known) {
    if (!a) return;
    const strike = a.target !== null && a.target !== undefined;
    for (let i = 0; i < aims.length; i++) {
      const b = aims[i];
      if (strike ? b.target === a.target : b.target === null && Math.hypot(b.x - a.x, b.z - a.z) < SAME) return;
    }
    const o = pool[aims.length] ??= { target: null, seen: false, building: false, x: 0.5, z: 0.5, r: 0.5 };
    const e = strike ? known(a.target) : undefined;
    o.target = strike ? a.target : null; o.seen = !!e; o.building = !!e?.building;
    o.x = o.building ? e.x : a.x; o.z = o.building ? e.z : a.z; o.r = o.building ? Math.max(e.length, e.width) / 2 : 0;
    aims.push(o);
  }

  const api = {
    /** The button of the column (strike_buttons.js createStrikeButtons `buttons`). */
    strike: {
      id: 'drone', name: 'Drone', icon: DRONE_ICON, place: 0, title: 'Send a drone', waits: 'Drones aboard', buys: 'Buy drones for the Kestrel', armedTitle: 'Tap the ground to watch it, or an enemy to strike it',
      tap({ x, y, units: all, side: mine, screenOf, ground, lost = NONE }) {
        const pick = pickDroneTap(x, y, all, mine, screenOf, ground, REACH_PX);
        if (pick?.target === undefined) {
          const g = pickDroneTap(x, y, lost, mine, screenOf, null, REACH_PX);
          if (g) { api.lostTap(lost.find((u) => u.id === g.target)); return true; } // it stays armed
        }
        if (pick) send(pick);
        return false;
      },
      buy() {
        const t = buyable(), r = t && load(t.id);
        if (r && !r.ok) say(loadRefusal(r.reason));
        return !!r?.ok;
      },
    },
    /** The column, set by main.js. */
    set strikes(s) { strikes = s; },
    /** What the drones and the waiting orders are at: [{target: id|null, seen, building, x, z, r}] for tank_view.js showAims. The same list each time. */
    aims,
    /** One frame: the units the page knows, the side it plays (null: none, or the match is over), its waiting drone orders, the drones in the air (with their `aim`), the ghosts, and known(id). */
    frame(list, mine, orders = NONE, drones = NONE, ghostList = NONE, known = () => undefined) {
      const fresh = mine !== side; // the ghosts of a first look are old ones
      if (fresh) { side = mine; gone.clear(); }
      units = list; waiting = orders.length; ghosts = ghostList;
      aims.length = 0;
      if (side === null || side === undefined) { waiting = 0; ghosts = NONE; if (gone.size) gone.clear(); return; }
      for (let i = 0; i < drones.length; i++) if (drones[i].side === side && drones[i].kind !== 'bomber') mark(drones[i].aim, known);
      for (let i = 0; i < orders.length; i++) mark(orders[i], known);
      if (!ghosts.length && !gone.size) return;
      const at = now();
      for (let i = 0; i < ghosts.length; i++) if (!gone.has(ghosts[i].id)) gone.set(ghosts[i].id, fresh ? -Infinity : at);
      if (gone.size > ghosts.length) for (const id of gone.keys()) { let there = false; for (let i = 0; i < ghosts.length && !there; i++) there = ghosts[i].id === id; if (!there) gone.delete(id); }
    },
    /** The enemies that went into the fog less than LOST_S ago, for a tap (`lost` of the strike's tap and of input/selection.js). The same list each time. */
    lost() {
      lostOut.length = 0;
      const at = now();
      for (const g of ghosts) if (at - (gone.get(g.id) ?? -Infinity) < LOST_S) lostOut.push(g);
      return lostOut;
    },
    /** A tap that meant the enemy `g`, just gone: nothing is sent. */
    lostTap(g) { cue('refused'); refusedAt({ x: g.x, z: g.z, ok: false }); say(droneRefusal('invalid')); },
    /** What the button shows with `money` in hand (strike_buttons.js update): null without a truck. The same object each time. */
    button(money) {
      let trucks = 0, n = 0, loads = 0, left = Infinity, taken = 0;
      if (side === 0 || side === 1) for (let i = 0; i < units.length; i++) {
        const t = units[i];
        if (!own(t)) continue;
        trucks++; n += ready(t);
        if (t.load > 0) { loads++; left = Math.min(left, t.load); }
        if (t.aboard > 0) taken++;
      }
      if (!trucks) return null;
      const rule = RULES.uav, count = Math.max(0, n - waiting), t = count ? null : buyable(), cost = t ? empty(t) * rule.droneCost : 0;
      state.count = count || undefined;
      state.loads = loads;
      state.price = t ? cost : undefined;
      state.short = !!t && !(money >= cost);
      state.seconds = !count && loads ? left : undefined; state.total = rule.loadTime;
      state.more = !!t && loads > 0;
      state.reason = count || t || loads ? '' : taken ? droneRefusal('drones') : loadRefusal('flying'); // `taken`: the last one aboard waits for its rack to open
      return state;
    },
    /** The match refused a drone order (online), or dropped one that waited. */
    refused(reason) { say(droneRefusal(reason)); },
    /** The match refused the drones (online). */
    notLoaded(reason) { strikes?.bought('drone', false); say(loadRefusal(reason)); },
  };
  return api;
}
